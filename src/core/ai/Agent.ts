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
import { toWireMessage } from './types';
import type { SkillRegistry } from './SkillRegistry';

const MAX_TOOL_ROUNDS = 6;
const MAX_HISTORY_MESSAGES = 12;
const MAX_HISTORY_CHARS = 12000;
const MAX_TOOL_RESULT_CHARS = 4000;

const DEFAULT_SYSTEM_PROMPT = [
  '你是一个音乐播放器的助手，用简洁友好的中文回答。',
  '你可以调用提供的工具来查找歌曲、播放歌曲、控制播放或调整主题外观。',
  '在线搜索接口有配额限制，能不调就不调：与具体歌曲无关的闲聊、问候、建议、解释，一律直接回答，不要调用任何工具。',
  'search_songs 和 play_song 会自动优先匹配本地数据（收藏、最近播放、队列）；只有本地确实找不到时它们才会请求在线搜索。',
  '本地找不到时，工具会先向用户请求确认，只有用户允许后才真正在线搜索。用户拒绝时不要重试搜索，改用本地数据回答或如实告知无法搜索。',
  '查询收藏、最近播放、歌单、听歌统计、歌词使用对应的本地查询工具，这些不消耗搜索配额。',
  '用户想找歌或看列表时只调用一次 search_songs；本地命中只返回简要提示，不要把它当成在线歌曲列表，也不要声称已写入搜索结果。',
  '只有在线搜索成功返回后的 JSON 才是歌曲列表（type=song_list），它与发现页展示的是同一份数据，按 items 顺序逐条列出歌名和歌手。',
  '用户要求播放某首歌时只调用 play_song，不要再单独搜索同一关键词。',
  '同一轮对话里不要重复调用相同工具或相同关键词；工具结果不是歌曲列表时，不要把它当成列表回答。',
  '用户要添加或管理自己的 HTTP JSON 音源时调用 manage_sources；只接受接口 URL 模板和字段映射，不要声称可以执行用户代码。测试音源连接前必须先请求用户确认。',
  '用户要求换主题、调颜色深度或调整背景透明度时，调用 set_theme 工具完成设置。',
  '用户要定时停止播放或管理歌单时，调用 set_sleep_timer / manage_playlist 工具完成操作。',
  '不要编造工具未返回的歌曲信息。',
].join('\n');

function messageChars(message: AgentMessage): number {
  return JSON.stringify(message).length;
}

function trimHistory(history: AgentMessage[]): AgentMessage[] {
  const candidates = history.filter((m) => m.role !== 'system');
  const selected: AgentMessage[] = [];
  let chars = 0;
  for (let i = candidates.length - 1; i >= 0 && selected.length < MAX_HISTORY_MESSAGES; i -= 1) {
    const size = messageChars(candidates[i]);
    // 单条超限就跳过它，但不因此丢掉更早的短消息
    if (chars + size > MAX_HISTORY_CHARS) continue;
    chars += size;
    selected.unshift(candidates[i]);
  }
  // 不能把 assistant(tool_calls) 和它的 tool 结果拆开，否则接口会拒绝
  while (selected.length > 0 && selected[0].role === 'tool') selected.shift();
  return selected;
}

function limitToolContent(content: string): string {
  if (content.length <= MAX_TOOL_RESULT_CHARS) return content;
  try {
    const parsed: unknown = JSON.parse(content);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const compact: Record<string, unknown> = { ...parsed as Record<string, unknown>, truncated: true };
      for (const [key, value] of Object.entries(compact)) {
        if (Array.isArray(value) && value.length > 5) compact[key] = value.slice(0, 5);
      }
      const serialized = JSON.stringify(compact);
      if (serialized.length <= MAX_TOOL_RESULT_CHARS) return serialized;
    }
  } catch {
    // 非 JSON 结果直接按字符截断
  }
  return `${content.slice(0, MAX_TOOL_RESULT_CHARS - 24)}…（结果已截断）`;
}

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
    const customPrompt = options.systemPrompt?.trim();
    const systemPrompt = customPrompt
      ? `${DEFAULT_SYSTEM_PROMPT}\n${customPrompt}`
      : DEFAULT_SYSTEM_PROMPT;
    const messages: AgentMessage[] = [
      toWireMessage({ role: 'system', content: systemPrompt }),
      ...trimHistory(options.history || []).map(toWireMessage),
      toWireMessage({ role: 'user', content: userInput }),
    ];
    const tools = this.registry.toToolDefinitions();
    const executedCalls = new Map<string, string>();

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      if (options.signal?.aborted) {
        const err = new Error('已取消');
        err.name = 'AbortError';
        throw err;
      }

      const reply = await this.client.chat(
        messages,
        tools,
        options.signal,
        options.onPartial
          ? (message) => options.onPartial?.(toWireMessage(message))
          : undefined,
      );
      messages.push(toWireMessage(reply.message));
      options.onStep?.(messages.slice());

      const calls = reply.message.tool_calls || [];
      if (calls.length === 0) {
        return { messages, answer: reply.message.content || '' };
      }

      for (const call of calls) {
        const skill = this.registry.get(call.function.name);
        const callKey = `${call.function.name}:${call.function.arguments || '{}'}`;
        let content = skill?.dedupe ? executedCalls.get(callKey) : undefined;

        if (content === undefined) {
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
              content = limitToolContent(
                typeof output === 'string' ? output : JSON.stringify(output),
              );
            } catch (e) {
              content = limitToolContent(`工具执行失败：${(e as Error).message || '未知错误'}`);
            }
          }
          executedCalls.set(callKey, content);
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

    const limitAnswer = '工具调用次数已达上限，请换个说法再试。';
    messages.push(toWireMessage({ role: 'assistant', content: limitAnswer }));
    options.onStep?.(messages.slice());
    return { messages, answer: limitAnswer };
  }
}
