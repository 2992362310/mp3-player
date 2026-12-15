/**
 * OpenAI 兼容接口客户端
 * 只要服务端实现 /chat/completions 与 function calling，填好地址和密钥即可使用。
 */

import type {
  AgentChatClient,
  AgentMessage,
  AgentPartialCallback,
  AgentToolCall,
  AgentToolDefinition,
  ChatCompletionResult,
} from '../core/ai/types';
import { formatUserError } from '../utils/errors';

export interface OpenAICompatConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature?: number;
  maxTokens?: number;
}

interface RawToolCall {
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string };
}

interface RawChoice {
  message?: {
    role?: string;
    content?: string | null;
    tool_calls?: RawToolCall[];
  };
  finish_reason?: string | null;
}

interface RawCompletion {
  choices?: RawChoice[];
  error?: { message?: string };
}

interface RawStreamToolCall {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string };
}

interface RawStreamDelta {
  content?: string | null;
  tool_calls?: RawStreamToolCall[];
}

interface RawStreamChoice {
  delta?: RawStreamDelta;
  finish_reason?: string | null;
}

interface RawStreamCompletion {
  choices?: RawStreamChoice[];
  error?: { message?: string };
}

interface PendingToolCall {
  id: string;
  name: string;
  arguments: string;
}

/** 把用户填的地址规范到 chat/completions 端点 */
export function normalizeEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) throw new Error('请先配置模型服务地址');

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('模型服务地址格式不正确，请输入完整的 http(s) 地址');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('模型服务地址只支持 http 或 https');
  }
  if (url.search || url.hash) {
    throw new Error('模型服务地址不要包含查询参数或 #，请填写到 /v1 为止');
  }

  const path = url.pathname.replace(/\/+$/, '');
  if (path.endsWith('/chat/completions')) return trimmed;
  // OpenAI 官方地址常见写法是裸域名，自动补到标准端点
  if (url.hostname === 'api.openai.com' && (path === '' || path === '/')) {
    return 'https://api.openai.com/v1/chat/completions';
  }
  if (path === '' || path === '/') {
    throw new Error('模型服务地址缺少 API 路径，请填写到 /v1，例如 https://api.openai.com/v1');
  }
  return `${trimmed}/chat/completions`;
}

export class OpenAICompatClient implements AgentChatClient {
  constructor(private readonly config: OpenAICompatConfig) {}

  async chat(
    messages: AgentMessage[],
    tools: AgentToolDefinition[],
    signal?: AbortSignal,
    onPartial?: AgentPartialCallback,
  ): Promise<ChatCompletionResult> {
    const model = this.config.model.trim();
    if (!model) throw new Error('请先配置模型名称');
    const payload: Record<string, unknown> = {
      model,
      messages,
      temperature: this.config.temperature ?? 0.7,
    };
    if (tools.length) payload.tools = tools;
    if (onPartial) payload.stream = true;
    if (this.config.maxTokens && this.config.maxTokens > 0) {
      payload.max_tokens = this.config.maxTokens;
    }

    let response: Response;
    try {
      response = await fetch(normalizeEndpoint(this.config.baseUrl), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.apiKey.trim()}`,
        },
        body: JSON.stringify(payload),
        signal,
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      throw new Error(formatUserError(e, '连接模型服务失败，请检查地址或稍后再试'));
    }

    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const errorData = (await response.json()) as RawCompletion;
        const serverMessage = errorData.error?.message?.trim();
        if (serverMessage) detail = `${serverMessage}（HTTP ${response.status}）`;
      } catch {
        // 保留默认错误信息
      }
      throw new Error(formatUserError(detail, `模型服务返回 HTTP ${response.status}`));
    }

    const contentType = response.headers?.get?.('content-type') || '';
    if (onPartial && contentType.includes('text/event-stream') && response.body) {
      return this.readStream(response.body, onPartial, signal);
    }

    let data: RawCompletion;
    try {
      data = (await response.json()) as RawCompletion;
    } catch {
      throw new Error(`模型服务返回了无法解析的内容（HTTP ${response.status}）`);
    }

    const choice = data.choices?.[0];
    if (!choice?.message) throw new Error('模型服务未返回有效消息');

    const toolCalls: AgentToolCall[] = (choice.message.tool_calls || [])
      .filter((call) => Boolean(call.id && call.function?.name))
      .map((call) => ({
        id: call.id as string,
        type: 'function',
        function: {
          name: call.function?.name as string,
          arguments: call.function?.arguments || '{}',
        },
      }));

    return {
      message: {
        role: 'assistant',
        content: choice.message.content ?? null,
        ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
      },
      finishReason: choice.finish_reason ?? null,
    };
  }

  private buildStreamMessage(
    content: string,
    calls: Map<number, PendingToolCall>,
  ): AgentMessage {
    const toolCalls: AgentToolCall[] = [...calls.entries()]
      .sort(([a], [b]) => a - b)
      .map(([index, call]) => ({
        id: call.id || `call_${index}`,
        type: 'function' as const,
        function: {
          name: call.name,
          arguments: call.arguments || '{}',
        },
      }))
      .filter((call) => Boolean(call.function.name));

    return {
      role: 'assistant',
      content: content || null,
      ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
    };
  }

  private async readStream(
    body: ReadableStream<Uint8Array>,
    onPartial: AgentPartialCallback,
    signal?: AbortSignal,
  ): Promise<ChatCompletionResult> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';
    let finishReason: string | null = null;
    const calls = new Map<number, PendingToolCall>();

    try {
      while (true) {
        if (signal?.aborted) {
          const err = new Error('已取消');
          err.name = 'AbortError';
          throw err;
        }

        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (!raw || raw === '[DONE]') continue;

          let chunk: RawStreamCompletion;
          try {
            chunk = JSON.parse(raw) as RawStreamCompletion;
          } catch {
            continue;
          }
          if (chunk.error?.message) {
            throw new Error(formatUserError(chunk.error.message, '模型流式返回错误'));
          }

          const choice = chunk.choices?.[0];
          if (!choice) continue;
          if (choice.finish_reason) finishReason = choice.finish_reason;

          const delta = choice.delta;
          if (!delta) continue;
          if (typeof delta.content === 'string') content += delta.content;

          for (const item of delta.tool_calls || []) {
            const index = typeof item.index === 'number' ? item.index : 0;
            const pending = calls.get(index) ?? { id: '', name: '', arguments: '' };
            if (item.id) pending.id = item.id;
            if (item.function?.name) pending.name += item.function.name;
            if (item.function?.arguments) pending.arguments += item.function.arguments;
            calls.set(index, pending);
          }

          onPartial(this.buildStreamMessage(content, calls));
        }
      }
    } finally {
      reader.releaseLock();
    }

    return { message: this.buildStreamMessage(content, calls), finishReason };
  }
}
