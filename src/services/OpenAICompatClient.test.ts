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
    expect(() => normalizeEndpoint('   ')).toThrow();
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

    await expect(client.chat([], [])).rejects.toThrow('Invalid API key');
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
});
