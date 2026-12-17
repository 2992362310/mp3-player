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
import type { CustomSourceConfig } from '../sources/types';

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
      canSearch: vi.fn(() => true),
      searchSongs: vi.fn(async () => true),
      confirmOnlineSearch: vi.fn(async () => true),
      confirmAction: vi.fn(async () => true),
      playFromList: vi.fn(),
      playNext: vi.fn(),
      playPrevious: vi.fn(),
      togglePlay: vi.fn(),
      revealResults: vi.fn(),
    },
    sources: {
      list: vi.fn(() => []),
      add: vi.fn((config) => config),
      update: vi.fn((_id, patch) => patch as CustomSourceConfig),
      remove: vi.fn(() => true),
      enable: vi.fn(() => true),
      test: vi.fn(async () => ({ count: 1, total: 1, sample: '测试 - 歌手' })),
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
    expect(result.messages[result.messages.length - 1]).toEqual({
      role: 'assistant',
      content: '工具调用次数已达上限，请换个说法再试。',
    });
    expect(client.chat).toHaveBeenCalledTimes(6);
  });

  it('自定义 systemPrompt 追加在默认提示词之后', async () => {
    const chat = vi.fn(
      (..._args: Parameters<AgentChatClient['chat']>) => Promise.resolve(answer('你好')),
    );
    const agent = new Agent({ chat }, new SkillRegistry(), makeContext());

    await agent.run('你好', { systemPrompt: '只回答一个字' });

    const sentMessages = chat.mock.calls[0][0] as AgentMessage[];
    const prompt = sentMessages[0].content as string;
    expect(prompt).toContain('你是一个音乐播放器的助手');
    expect(prompt).toContain('只回答一个字');
    expect(prompt.indexOf('你是一个音乐播放器的助手')).toBeLessThan(prompt.indexOf('只回答一个字'));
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

  it('不会把 UI 运行态元数据发给模型', async () => {
    const chat = vi.fn(
      (..._args: Parameters<AgentChatClient['chat']>) => Promise.resolve(answer('你好')),
    );
    const agent = new Agent({ chat }, new SkillRegistry(), makeContext());

    await agent.run('你好', {
      history: [{ role: 'user', content: '上一句', id: 'ui-1', runId: 'run-1', streaming: true }],
    });

    const sentMessages = chat.mock.calls[0][0] as AgentMessage[];
    expect(sentMessages.every((m) => !('id' in m) && !('runId' in m) && !('streaming' in m))).toBe(true);
  });

  it('送入模型的历史限制条数并裁掉过长内容', async () => {
    const chat = vi.fn(
      (..._args: Parameters<AgentChatClient['chat']>) => Promise.resolve(answer('你好')),
    );
    const agent = new Agent({ chat }, new SkillRegistry(), makeContext());
    const history = Array.from({ length: 30 }, (_, i) => ({
      role: 'user' as const,
      content: `旧消息${i}`,
    }));

    await agent.run('新问题', { history });

    const sentMessages = chat.mock.calls[0][0] as AgentMessage[];
    expect(sentMessages.filter((m) => m.content?.startsWith('旧消息'))).toHaveLength(12);
    expect(sentMessages.some((m) => m.content === '旧消息0')).toBe(false);
    expect(sentMessages.some((m) => m.content === '旧消息29')).toBe(true);
  });

  it('单条超长历史不会送入模型', async () => {
    const chat = vi.fn(
      (..._args: Parameters<AgentChatClient['chat']>) => Promise.resolve(answer('你好')),
    );
    const agent = new Agent({ chat }, new SkillRegistry(), makeContext());
    const tooLong = '长'.repeat(13000);

    await agent.run('新问题', {
      history: [{ role: 'user', content: '短历史' }, { role: 'user', content: tooLong }],
    });

    const sentMessages = chat.mock.calls[0][0] as AgentMessage[];
    expect(sentMessages.some((m) => m.content === tooLong)).toBe(false);
    expect(sentMessages.some((m) => m.content === '短历史')).toBe(true);
  });

  it('超长工具结果会被截断后再回传模型', async () => {
    const registry = new SkillRegistry();
    registry.register({
      name: 'huge',
      description: '',
      parameters: {},
      execute: () => 'x'.repeat(5000),
    });
    let index = 0;
    const responses = [requestTool(toolCall('c1', 'huge', {})), answer('完成')];
    const client: AgentChatClient = { chat: vi.fn(async () => responses[index++]) };
    const agent = new Agent(client, registry, makeContext());

    const result = await agent.run('test');
    const toolMessage = result.messages.find((m) => m.role === 'tool');
    const content = toolMessage?.content ?? '';

    expect(content.length).toBeLessThanOrEqual(4000);
    expect(content).toContain('已截断');
  });
});
