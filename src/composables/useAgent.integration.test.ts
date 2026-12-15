import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { AgentMessage, ChatCompletionResult } from '../core/ai/types';
import type { Song } from '../core/sources/types';

const { chatMock } = vi.hoisted(() => ({ chatMock: vi.fn() }));

vi.mock('../services/OpenAICompatClient', () => ({
  OpenAICompatClient: class {
    chat(...args: unknown[]) {
      return chatMock(...args);
    }
  },
}));

import { useAgent } from './useAgent';
import { useAgentStore } from '../stores/agent';
import { useSearchStore } from '../stores/search';

function song(id: string, title: string): Song {
  return { id, title, artist: '歌手', sourceId: 'netease' };
}

function toolReply(calls: Array<{ id: string; name: string; arguments: string }>, content: string | null = null): ChatCompletionResult {
  return {
    message: {
      role: 'assistant',
      content,
      tool_calls: calls.map((call) => ({
        id: call.id,
        type: 'function' as const,
        function: { name: call.name, arguments: call.arguments },
      })),
    },
    finishReason: 'tool_calls',
  };
}

describe('Agent 与搜索结果共用同一份数据', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    chatMock.mockReset();
    // Node 测试环境没有 DOM：补 UI store 初始化所需的最小 stub
    const root = { setAttribute: vi.fn(), style: { setProperty: vi.fn() } };
    vi.stubGlobal('document', { documentElement: root });
    vi.stubGlobal('window', { dispatchEvent: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() });
  });

  it('在线搜索返回后，工具结果写入的是最新搜索数据而非旧快照', async () => {
    const agentStore = useAgentStore();
    agentStore.patchConfig({
      baseUrl: 'https://example.com/v1',
      apiKey: 'sk-test',
      model: 'test-model',
    });
    const searchStore = useSearchStore();

    // 建立上下文时搜索列表是空的
    expect(searchStore.results).toEqual([]);

    // 搜索在工具执行时把结果更新为新歌；store 的 results.value 会被整体替换
    vi.spyOn(searchStore, 'searchSongs').mockImplementation(async () => {
      searchStore.results = [song('new-1', '新搜索结果')];
    });
    vi.spyOn(agentStore, 'requestSearchConfirm').mockImplementation(async () => true);

    // 第 1 轮：模型要求 search_songs；第 2 轮：拿到工具结果后给出最终回答
    chatMock
      .mockResolvedValueOnce(toolReply([{ id: 'call-1', name: 'search_songs', arguments: '{"keyword":"新歌"}' }]))
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: '这是最终回答' },
        finishReason: 'stop',
      } satisfies ChatCompletionResult);

    await useAgent().sendMessage('找一下新歌');

    const toolMessages = agentStore.messages.filter((m) => m.role === 'tool');
    expect(toolMessages).toHaveLength(1);
    expect(toolMessages[0].content).toContain('新搜索结果');
    expect(toolMessages[0].content).not.toContain('undefined');
    // 工具结果与发现页展示的是同一份数据
    expect(toolMessages[0].content).toContain(searchStore.results[0].title);
  });

  it('多轮工具调用时，每轮流式内容写入各自的助手气泡', async () => {
    const agentStore = useAgentStore();
    agentStore.patchConfig({
      baseUrl: 'https://example.com/v1',
      apiKey: 'sk-test',
      model: 'test-model',
    });

    let resolveSecond!: (value: ChatCompletionResult) => void;
    const secondReply = new Promise<ChatCompletionResult>((resolve) => {
      resolveSecond = resolve;
    });
    chatMock
      .mockImplementationOnce((_messages, _tools, _signal, onPartial) => {
        onPartial?.({ role: 'assistant', content: '正在查询' });
        return Promise.resolve(toolReply([{ id: 'c1', name: 'get_stats', arguments: '{}' }]));
      })
      .mockImplementationOnce((_messages, _tools, _signal, onPartial) => {
        onPartial?.({ role: 'assistant', content: '统计中' });
        return secondReply;
      });

    const pending = useAgent().sendMessage('看看统计');
    await vi.waitFor(() => {
      expect(agentStore.messages.some((m) => m.content === '统计中')).toBe(true);
    });

    const midAssistants = agentStore.messages.filter((m) => m.role === 'assistant');
    expect(midAssistants).toHaveLength(2);
    expect(midAssistants[0].tool_calls).toHaveLength(1);
    expect(midAssistants[1]).toMatchObject({ content: '统计中', streaming: true });
    expect(midAssistants[0].id).not.toBe(midAssistants[1].id);

    resolveSecond({ message: { role: 'assistant', content: '统计完成' }, finishReason: 'stop' });
    await pending;

    const assistants = agentStore.messages.filter((m) => m.role === 'assistant');
    expect(assistants).toHaveLength(2);
    expect(assistants[0].tool_calls).toHaveLength(1);
    expect(assistants[1].content).toBe('统计完成');
    expect(assistants[1].streaming).toBeUndefined();
  });

  it('abort 后丢弃半截工具消息，并忽略迟到的最终回答', async () => {
    const agentStore = useAgentStore();
    agentStore.patchConfig({
      baseUrl: 'https://example.com/v1',
      apiKey: 'sk-test',
      model: 'test-model',
    });

    let resolveSecond!: (value: ChatCompletionResult) => void;
    const secondReply = new Promise<ChatCompletionResult>((resolve) => {
      resolveSecond = resolve;
    });
    chatMock
      .mockResolvedValueOnce(toolReply([{ id: 'c1', name: 'get_stats', arguments: '{}' }]))
      .mockImplementationOnce((_messages, _tools, _signal, onPartial) => {
        onPartial?.({ role: 'assistant', content: '半句回答' });
        return secondReply;
      });

    const api = useAgent();
    const pending = api.sendMessage('看看统计');
    await vi.waitFor(() => {
      expect(agentStore.messages.some((m) => m.content === '半句回答')).toBe(true);
    });
    expect(agentStore.messages.some((m) => Boolean(m.tool_calls))).toBe(true);
    agentStore.error = '旧错误';

    api.abort();
    resolveSecond({ message: { role: 'assistant', content: '迟到的回答' }, finishReason: 'stop' });
    await pending;

    expect(agentStore.messages.some((m) => m.content === '迟到的回答')).toBe(false);
    expect(agentStore.messages.some((m) => Boolean(m.tool_calls))).toBe(false);
    expect(agentStore.messages.map((m) => m.content)).toEqual(['看看统计', '已停止生成']);
    expect(agentStore.error).toBe('');
    expect(agentStore.busy).toBe(false);
  });

  it('清空对话后，迟到的流式回调不会写回消息', async () => {
    const agentStore = useAgentStore();
    agentStore.patchConfig({
      baseUrl: 'https://example.com/v1',
      apiKey: 'sk-test',
      model: 'test-model',
    });

    let resolveSecond!: (value: ChatCompletionResult) => void;
    let emitLatePartial!: (message: AgentMessage) => void;
    const secondReply = new Promise<ChatCompletionResult>((resolve) => {
      resolveSecond = resolve;
    });
    chatMock
      .mockResolvedValueOnce(toolReply([{ id: 'c1', name: 'get_stats', arguments: '{}' }]))
      .mockImplementationOnce((_messages, _tools, _signal, onPartial) => {
        emitLatePartial = (message) => onPartial?.(message);
        return secondReply;
      });

    const api = useAgent();
    const pending = api.sendMessage('看看统计');
    await vi.waitFor(() => {
      expect(typeof emitLatePartial).toBe('function');
    });

    api.clear();
    emitLatePartial({ role: 'assistant', content: '迟到的流式内容' });
    resolveSecond({ message: { role: 'assistant', content: '迟到的回答' }, finishReason: 'stop' });
    await pending;

    expect(agentStore.messages).toEqual([]);
    expect(agentStore.busy).toBe(false);
  });

  it('每次运行最多发起一次在线搜索，且不会为超预算请求确认', async () => {
    const agentStore = useAgentStore();
    agentStore.patchConfig({
      baseUrl: 'https://example.com/v1',
      apiKey: 'sk-test',
      model: 'test-model',
    });
    const searchStore = useSearchStore();
    const searchSpy = vi.spyOn(searchStore, 'searchSongs').mockImplementation(async () => {
      searchStore.results = [song('s1', '结果一')];
    });
    const confirmSpy = vi.spyOn(agentStore, 'requestSearchConfirm').mockImplementation(async () => true);

    chatMock
      .mockResolvedValueOnce(toolReply([
        { id: 'c1', name: 'search_songs', arguments: '{"keyword":"歌一"}' },
        { id: 'c2', name: 'search_songs', arguments: '{"keyword":"歌二"}' },
      ]))
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: '完成' },
        finishReason: 'stop',
      } satisfies ChatCompletionResult);

    await useAgent().sendMessage('分别找两首歌');

    expect(searchSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(agentStore.messages.some((m) => m.role === 'tool' && m.content?.includes('次数已用完'))).toBe(true);
  });
});
