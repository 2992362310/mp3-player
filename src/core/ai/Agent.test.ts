import { describe, expect, it, vi } from 'vitest';
import { Agent } from './Agent';
import { SkillRegistry } from './SkillRegistry';
import { DEFAULT_CUSTOMIZE } from '../theme';
import type {
  AgentChatClient,
  AgentMessage,
  AgentSkillContext,
  AgentToolCall,
  ChatCompletionResult,
} from './types';

function makeContext(): AgentSkillContext {
  return {
    signal: undefined,
    player: {
      currentSong: null,
      isPlaying: false,
      queue: [],
      favorites: [],
      recentPlays: [],
      setPlaying: vi.fn(),
      toggleFavorite: vi.fn(),
    },
    search: {
      keyword: '',
      sourceId: 'netease',
      results: [],
      filteredResults: [],
      markQueueFromSearch: vi.fn(),
    },
    actions: {
      searchSongs: vi.fn(async () => {}),
      confirmOnlineSearch: vi.fn(async () => true),
      playFromList: vi.fn(),
      playNext: vi.fn(),
      playPrevious: vi.fn(),
      togglePlay: vi.fn(),
      revealResults: vi.fn(),
    },
    playlists: {
      items: [],
      create: vi.fn(() => 'pl_test'),
      addCurrentSong: vi.fn(() => true),
      play: vi.fn(() => true),
    },
    sleepTimer: {
      active: false,
      formattedRemaining: '0 分钟',
      start: vi.fn(),
      stop: vi.fn(),
    },
    stats: {
      totalPlays: 0,
      totalHours: 0,
      uniqueSongs: 0,
      uniqueArtists: 0,
      topSongs: [],
      topArtists: [],
    },
    lyrics: {
      currentIndex: 0,
      lines: [],
    },
    ui: {
      theme: 'paper',
      customize: { ...DEFAULT_CUSTOMIZE },
      backgroundOpacity: 0.28,
      setTheme: vi.fn(),
      patchCustomize: vi.fn(),
      setBackgroundOpacity: vi.fn(),
    },
  };
}

function toolCall(id: string, name: string, args: Record<string, unknown>): AgentToolCall {
  return {
    id,
    type: 'function',
    function: { name, arguments: JSON.stringify(args) },
  };
}

function answer(content: string): ChatCompletionResult {
  return {
    message: { role: 'assistant', content },
    finishReason: 'stop',
  };
}

function requestTool(call: AgentToolCall): ChatCompletionResult {
  return {
    message: { role: 'assistant', content: null, tool_calls: [call] },
    finishReason: 'tool_calls',
  };
}

describe('Agent', () => {
  it('模型直接回答时只调用一次', async () => {
    const client: AgentChatClient = { chat: vi.fn(async () => answer('你好')) };
    const agent = new Agent(client, new SkillRegistry(), makeContext());

    const result = await agent.run('嗨');

    expect(result.answer).toBe('你好');
    expect(result.messages[0].role).toBe('system');
    expect(result.messages.slice(-2)).toEqual([
      { role: 'user', content: '嗨' },
      { role: 'assistant', content: '你好' },
    ]);
    expect(client.chat).toHaveBeenCalledTimes(1);
  });

  it('执行 skill 并把结果回传给模型', async () => {
    const execute = vi.fn(() => '找到 2 首歌');
    const registry = new SkillRegistry();
    registry.register({
      name: 'search_songs',
      description: '搜索歌曲',
      parameters: { type: 'object' },
      execute,
    });

    let index = 0;
    const responses = [
      requestTool(toolCall('c1', 'search_songs', { keyword: '稻香' })),
      answer('找到了稻香'),
    ];
    const client: AgentChatClient = { chat: vi.fn(async () => responses[index++]) };
    const context = makeContext();
    const agent = new Agent(client, registry, context);

    const result = await agent.run('搜一下稻香');

    expect(execute).toHaveBeenCalledWith({ keyword: '稻香' }, context);
    expect(result.answer).toBe('找到了稻香');
    expect(result.messages.find((m) => m.role === 'tool')).toMatchObject({
      tool_call_id: 'c1',
      content: '找到 2 首歌',
    });
    expect(client.chat).toHaveBeenCalledTimes(2);
  });

  it('同步流式片段和每一步工具结果', async () => {
    const registry = new SkillRegistry();
    registry.register({
      name: 'ping',
      description: '测试工具',
      parameters: { type: 'object' },
      execute: () => 'pong',
    });

    let index = 0;
    const responses = [
      requestTool(toolCall('c1', 'ping', {})),
      answer('完成'),
    ];
    const client: AgentChatClient = {
      chat: vi.fn(async (_messages, _tools, _signal, onPartial) => {
        onPartial?.({ role: 'assistant', content: '正在处理' });
        return responses[index++];
      }),
    };
    const onPartial = vi.fn();
    const onStep = vi.fn();
    const agent = new Agent(client, registry, makeContext());

    const result = await agent.run('ping', { onPartial, onStep });

    expect(onPartial).toHaveBeenCalledWith({ role: 'assistant', content: '正在处理' });
    expect(onStep).toHaveBeenCalledTimes(3);
    const toolSteps = onStep.mock.calls[1][0] as AgentMessage[];
    expect(toolSteps.find((m: AgentMessage) => m.role === 'tool')).toMatchObject({
      name: 'ping',
      content: 'pong',
    });
    expect(result.answer).toBe('完成');
  });

  it('同一轮内重复的工具调用只执行一次', async () => {
    const execute = vi.fn(() => 'ok');
    const registry = new SkillRegistry();
    registry.register({
      name: 'ping',
      description: '',
      parameters: { type: 'object' },
      dedupe: true,
      execute,
    });

    let index = 0;
    const responses: ChatCompletionResult[] = [
      {
        message: {
          role: 'assistant',
          content: null,
          tool_calls: [toolCall('c1', 'ping', {}), toolCall('c2', 'ping', {})],
        },
        finishReason: 'tool_calls',
      },
      answer('完成'),
    ];
    const client: AgentChatClient = { chat: vi.fn(async () => responses[index++]) };
    const agent = new Agent(client, registry, makeContext());

    const result = await agent.run('ping twice');

    expect(execute).toHaveBeenCalledTimes(1);
    const toolMessages = result.messages.filter((m) => m.role === 'tool');
    expect(toolMessages).toHaveLength(2);
    expect(toolMessages.map((m) => m.content)).toEqual(['ok', 'ok']);
    expect(result.answer).toBe('完成');
  });

  it('控制类工具同轮同参仍逐次执行', async () => {
    const execute = vi.fn(() => 'ok');
    const registry = new SkillRegistry();
    registry.register({
      name: 'next',
      description: '',
      parameters: { type: 'object' },
      execute,
    });

    let index = 0;
    const responses: ChatCompletionResult[] = [
      {
        message: {
          role: 'assistant',
          content: null,
          tool_calls: [toolCall('c1', 'next', {}), toolCall('c2', 'next', {})],
        },
        finishReason: 'tool_calls',
      },
      answer('完成'),
    ];
    const client: AgentChatClient = { chat: vi.fn(async () => responses[index++]) };
    const agent = new Agent(client, registry, makeContext());

    const result = await agent.run('下一首，再下一首');

    expect(execute).toHaveBeenCalledTimes(2);
    expect(result.messages.filter((m) => m.role === 'tool')).toHaveLength(2);
  });

  it('未知 skill 返回错误但不中断流程', async () => {
    let index = 0;
    const responses = [requestTool(toolCall('c1', 'unknown', {})), answer('抱歉')];
    const client: AgentChatClient = { chat: vi.fn(async () => responses[index++]) };
    const agent = new Agent(client, new SkillRegistry(), makeContext());

    const result = await agent.run('test');

    expect(result.messages.find((m) => m.role === 'tool')?.content).toContain('未找到');
    expect(result.answer).toBe('抱歉');
  });

  it('skill 抛错时回传错误信息', async () => {
    const registry = new SkillRegistry();
    registry.register({
      name: 'boom',
      description: '',
      parameters: {},
      execute: () => { throw new Error('挂了'); },
    });
    let index = 0;
    const responses = [requestTool(toolCall('c1', 'boom', {})), answer('重试一下')];
    const client: AgentChatClient = { chat: vi.fn(async () => responses[index++]) };
    const agent = new Agent(client, registry, makeContext());

    const result = await agent.run('test');

    expect(result.messages.find((m) => m.role === 'tool')?.content).toContain('工具执行失败：挂了');
    expect(result.answer).toBe('重试一下');
  });

  it('达到工具调用上限时停止', async () => {
    const registry = new SkillRegistry();
    registry.register({
      name: 'loop',
      description: '',
      parameters: {},
      execute: () => 'ok',
    });
    const client: AgentChatClient = {
      chat: vi.fn(async () => requestTool(toolCall('c1', 'loop', {}))),
    };
    const agent = new Agent(client, registry, makeContext());

    const result = await agent.run('loop');

    expect(result.answer).toContain('上限');
    expect(client.chat).toHaveBeenCalledTimes(6);
  });

  it('取消时抛出 AbortError', async () => {
    const controller = new AbortController();
    controller.abort();
    const client: AgentChatClient = { chat: vi.fn(async () => answer('')) };
    const agent = new Agent(client, new SkillRegistry(), makeContext());

    await expect(agent.run('x', { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(client.chat).not.toHaveBeenCalled();
  });
});
