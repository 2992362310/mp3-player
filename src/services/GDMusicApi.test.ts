import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GDMusicApiService } from './GDMusicApi';

/** 每个用例用独立实例，避免限流冷却/缓存跨用例串扰 */
let api: GDMusicApiService;

function jsonResponse(data: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(data),
  } as unknown as Response;
}

beforeEach(() => {
  api = new GDMusicApiService();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GDMusicApi 服务端故障处理', () => {
  it('503 快速失败：只请求一次且不重试', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ error: 'unavailable' }, 503));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.search({ keyword: 'test' })).rejects.toThrow('服务暂时不可用');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('5xx 同样不重试', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ error: 'boom' }, 500));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.search({ keyword: 'test' })).rejects.toThrow('服务暂时不可用');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('网络抖动仍会重试（最多两次请求）', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);

    const result = await api.search({ keyword: 'test' });
    expect(result.songs).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('AbortSignal 取消后不再发请求', async () => {
    const fetchMock = vi.fn(async () => jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    controller.abort();

    await expect(api.search({ keyword: 'test', signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
