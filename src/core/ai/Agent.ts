/**
 * Agent 主流程：把用户消息交给模型，执行模型请求的 skill，再把结果回传，
 * 直到模型给出最终回答或达到调用上限。
 */

import type {
  AgentChatClient,
  AgentMessage,
  AgentPartialCallback,
  AgentSkillContext,
} from './types';
import type { SkillRegistry } from './SkillRegistry';

const MAX_TOOL_ROUNDS = 6;

const DEFAULT_SYSTEM_PROMPT = [
  '你是一个音乐播放器的助手，用简洁友好的中文回答。',
  '你可以调用提供的工具来搜索歌曲、播放歌曲、控制播放或调整主题外观。',
  '用户要求播放某首歌时，优先调用工具完成操作，再简要说明结果。',
  '用户要求换主题、调颜色深度或调整背景透明度时，调用 set_theme 工具完成设置。',
  '不要编造工具未返回的歌曲信息。',
].join('\n');

export interface AgentRunOptions {
  history?: AgentMessage[];
  systemPrompt?: string;
  signal?: AbortSignal;
  onPartial?: AgentPartialCallback;
  onStep?: (messages: AgentMessage[]) => void;
}

export interface AgentRunResult {
  messages: AgentMessage[];
  answer: string;
}

export class Agent {
  constructor(
    private readonly client: AgentChatClient,
    private readonly registry: SkillRegistry,
    private readonly context: AgentSkillContext,
  ) {}

  async run(userInput: string, options: AgentRunOptions = {}): Promise<AgentRunResult> {
    const messages: AgentMessage[] = [
      { role: 'system', content: options.systemPrompt?.trim() || DEFAULT_SYSTEM_PROMPT },
      ...(options.history || []).filter((m) => m.role !== 'system'),
      { role: 'user', content: userInput },
    ];
    const tools = this.registry.toToolDefinitions();

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      if (options.signal?.aborted) {
        const err = new Error('已取消');
        err.name = 'AbortError';
        throw err;
      }

      const reply = await this.client.chat(messages, tools, options.signal, options.onPartial);
      messages.push(reply.message);
      options.onStep?.(messages.slice());

      const calls = reply.message.tool_calls || [];
      if (calls.length === 0) {
        return { messages, answer: reply.message.content || '' };
      }

      for (const call of calls) {
        let content: string;
        const skill = this.registry.get(call.function.name);
        if (!skill) {
          content = `错误：未找到名为 ${call.function.name} 的工具`;
        } else {
          let args: Record<string, unknown> = {};
          try {
            const parsed = JSON.parse(call.function.arguments || '{}') as unknown;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              args = parsed as Record<string, unknown>;
            }
          } catch {
            args = {};
          }
          try {
            const output = await skill.execute(args, this.context);
            content = typeof output === 'string' ? output : JSON.stringify(output);
          } catch (e) {
            content = `工具执行失败：${(e as Error).message || '未知错误'}`;
          }
        }
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          name: skill?.name ?? call.function.name,
          content,
        });
        options.onStep?.(messages.slice());
      }
    }

    return { messages, answer: '工具调用次数已达上限，请换个说法再试。' };
  }
}
