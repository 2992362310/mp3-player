import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeEndpoint, OpenAICompatClient } from './OpenAICompatClient';

describe('normalizeEndpoint', () => {
  it('自动补上 chat/completions', () => {
    expect(normalizeEndpoint('https://api.openai.com/v1/')).toBe(
      'https://api.openai.com/v1/chat/completions',
    );
  });

  it('已经是完整端点时不重复追加', () => {
    expect(normalizeEndpoint('https://example.com/v1/chat/completions')).toBe(
      'https://example.com/v1/chat/completions',
    );
  });

  it('空地址抛错', () => {
    expect(() => normalizeEndpoint('   ')).toThrow('请先配置模型服务地址');
  });

  it('裸 OpenAI 域名自动补上 /v1', () => {
    expect(normalizeEndpoint('https://api.openai.com')).toBe(
      'https://api.openai.com/v1/chat/completions',
    );
  });

  it('非法或非 http(s) 地址给出格式提示', () => {
    expect(() => normalizeEndpoint('not-a-url')).toThrow('格式不正确');
    expect(() => normalizeEndpoint('ftp://example.com/v1')).toThrow('只支持 http 或 https');
    expect(() => normalizeEndpoint('https://example.com/v1?key=1')).toThrow('查询参数');
  });

  it('其他服务的裸域名提示补上 API 路径', () => {
    expect(() => normalizeEndpoint('https://example.com')).toThrow('请填写到 /v1');
  });
});

describe('OpenAICompatClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('解析模型返回的 tool_calls', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => ({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'c1',
                  type: 'function',
                  function: { name: 'play_song', arguments: '{"keyword":"稻香"}' },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const client = new OpenAICompatClient({
      baseUrl: 'https://example.com/v1',
      apiKey: 'sk-test',
      model: 'test-model',
    });
    const result = await client.chat([], []);

    expect(result.finishReason).toBe('tool_calls');
    expect(result.message.tool_calls?.[0].function.name).toBe('play_song');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://example.com/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');
  });

  it('错误响应透出服务端原因', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 401,
        json: async () => ({ error: { message: 'Invalid API key' } }),
      })),
    );

    const client = new OpenAICompatClient({
      baseUrl: 'https://example.com/v1',
      apiKey: 'bad',
      model: 'test-model',
    });

    await expect(client.chat([], [])).rejects.toThrow('API Key 无效或已过期');
  });

  it('网络失败时给出可执行的检查提示', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));

    const client = new OpenAICompatClient({
      baseUrl: 'https://example.com/v1',
      apiKey: 'sk-test',
      model: 'test-model',
    });

    await expect(client.chat([], [])).rejects.toThrow('网络异常，请检查连接后重试');
  });

  it('空模型名在请求前直接拒绝', async () => {
    const client = new OpenAICompatClient({
      baseUrl: 'https://example.com/v1',
      apiKey: 'sk-test',
      model: '   ',
    });

    await expect(client.chat([], [])).rejects.toThrow('请先配置模型名称');
  });

  it('流式返回时逐段回调并汇总完整消息', async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"你"}}]}\n\n'));
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}]}\n\n'));
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'text/event-stream' },
        body,
      })),
    );

    const client = new OpenAICompatClient({
      baseUrl: 'https://example.com/v1',
      apiKey: 'sk-test',
      model: 'test-model',
    });
    const partials: string[] = [];

    const result = await client.chat([], [], undefined, (message) => {
      partials.push(message.content || '');
    });

    expect(partials).toEqual(['你', '你好']);
    expect(result.message.content).toBe('你好');
    expect(result.finishReason).toBe('stop');
  });

  it('流式 tool_calls 分片拼装：name/arguments 分片累计并按 index 区分多个调用', async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"search_","arguments":""}}]}}]}\n\n',
          ),
        );
        controller.enqueue(
          encoder.encode(
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"songs","arguments":"{\\"keyword\\""}}]}}]}\n\n',
          ),
        );
        controller.enqueue(
          encoder.encode(
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":":\\"稻香\\"}"}}]}}]}\n\n',
          ),
        );
        controller.enqueue(
          encoder.encode(
            'data: {"choices":[{"delta":{"tool_calls":[{"index":1,"id":"c2","function":{"name":"control_playback","arguments":"{\\"action\\":\\"next\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
          ),
        );
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'text/event-stream' },
        body,
      })),
    );

    const client = new OpenAICompatClient({
      baseUrl: 'https://example.com/v1',
      apiKey: 'sk-test',
      model: 'test-model',
    });

    const result = await client.chat([], [], undefined, () => {});

    expect(result.finishReason).toBe('tool_calls');
    expect(result.message.tool_calls).toEqual([
      {
        id: 'c1',
        type: 'function',
        function: { name: 'search_songs', arguments: '{"keyword":"稻香"}' },
      },
      {
        id: 'c2',
        type: 'function',
        function: { name: 'control_playback', arguments: '{"action":"next"}' },
      },
    ]);
  });

  it('流式读取中途 abort 时抛出 AbortError', async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"你"}}]}\n\n'),
        );
        // 不 close：模拟请求仍在进行中
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'text/event-stream' },
        body,
      })),
    );

    const client = new OpenAICompatClient({
      baseUrl: 'https://example.com/v1',
      apiKey: 'sk-test',
      model: 'test-model',
    });

    const controller = new AbortController();
    const promise = client.chat([], [], controller.signal, () => {});
    controller.abort();

    await expect(promise).rejects.toThrow('已取消');
  });
});
