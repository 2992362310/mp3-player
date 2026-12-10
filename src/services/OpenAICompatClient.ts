/**
 * OpenAI 兼容接口客户端
 * 只要服务端实现 /chat/completions 与 function calling，填好地址和密钥即可使用。
 */

import type {
  AgentChatClient,
  AgentMessage,
  AgentToolCall,
  AgentToolDefinition,
  ChatCompletionResult,
} from '../core/ai/types';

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

/** 把用户填的地址规范到 chat/completions 端点 */
export function normalizeEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) throw new Error('请先配置模型服务地址');
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  return `${trimmed}/chat/completions`;
}

export class OpenAICompatClient implements AgentChatClient {
  constructor(private readonly config: OpenAICompatConfig) {}

  async chat(
    messages: AgentMessage[],
    tools: AgentToolDefinition[],
    signal?: AbortSignal,
  ): Promise<ChatCompletionResult> {
    const payload: Record<string, unknown> = {
      model: this.config.model.trim(),
      messages,
      temperature: this.config.temperature ?? 0.7,
    };
    if (tools.length) payload.tools = tools;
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
      throw new Error(`连接模型服务失败：${(e as Error).message || '未知错误'}`);
    }

    let data: RawCompletion;
    try {
      data = (await response.json()) as RawCompletion;
    } catch {
      throw new Error(`模型服务返回了无法解析的内容（HTTP ${response.status}）`);
    }

    if (!response.ok) {
      throw new Error(data.error?.message || `模型服务返回 HTTP ${response.status}`);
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
}
