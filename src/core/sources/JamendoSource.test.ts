import { afterEach, describe, expect, it, vi } from 'vitest';

const { storageMock } = vi.hoisted(() => ({
  storageMock: {
    get: vi.fn(() => 'test-client-id'),
    set: vi.fn(),
  },
}));

vi.mock('../storage', () => ({ default: storageMock }));

import { JAMENDO_SOURCE_ID, JamendoSource, getJamendoClientId } from './JamendoSource';

function makeTrack(overrides: Record<string, unknown> = {}) {
  return {
    id: 'j1',
    name: 'Chill Wave',
    duration: 200,
    artist_name: 'CC Artist',
    album_name: 'Album X',
    image: 'https://img/j1.jpg',
    audio: 'https://prod.jamendo.com/j1.mp3',
    license_ccurl: 'https://creativecommons.org/licenses/by/4.0/',
    ...overrides,
  };
}

describe('JamendoSource', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    storageMock.get.mockImplementation(() => 'test-client-id');
  });

  it('search：携带 client_id 与分页参数并映射字段', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      expect(url).toContain('client_id=test-client-id');
      expect(url).toContain('/tracks/?search=chill&limit=20&offset=20');
      return {
        ok: true,
        json: async () => ({
          headers: { status: 'success', results_count: 45 },
          results: [makeTrack()],
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const source = new JamendoSource();
    const result = await source.search({ keyword: 'chill', page: 2, pageSize: 20 });

    expect(result.songs[0]).toMatchObject({
      id: 'j1',
      title: 'Chill Wave',
      artist: 'CC Artist',
      album: 'Album X',
      sourceId: JAMENDO_SOURCE_ID,
    });
    expect(result.songs[0].raw?.audio).toBe('https://prod.jamendo.com/j1.mp3');
    expect(result.total).toBe(45);
    expect(result.hasMore).toBe(true);
  });

  it('getPlayUrl：优先用搜索时缓存的直链，不再发请求', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const source = new JamendoSource();
    const playUrl = await source.getPlayUrl({
      id: 'j1',
      title: 'Chill Wave',
      artist: 'CC Artist',
      sourceId: JAMENDO_SOURCE_ID,
      raw: { audio: 'https://prod.jamendo.com/j1.mp3' },
    });

    expect(playUrl.url).toBe('https://prod.jamendo.com/j1.mp3');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('raw 丢失时按 id 回查播放地址', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      expect(url).toContain('id=j1');
      return {
        ok: true,
        json: async () => ({ headers: { status: 'success' }, results: [makeTrack()] }),
      };
    }));

    const source = new JamendoSource();
    const playUrl = await source.getPlayUrl({
      id: 'j1',
      title: 'Chill Wave',
      artist: 'CC Artist',
      sourceId: JAMENDO_SOURCE_ID,
    });
    expect(playUrl.url).toBe('https://prod.jamendo.com/j1.mp3');
  });

  it('未配置 client_id 时抛出友好错误', async () => {
    storageMock.get.mockImplementation(() => '');
    expect(getJamendoClientId()).toBe('');

    const source = new JamendoSource();
    await expect(source.search({ keyword: 'x' })).rejects.toThrow('client_id');
  });
});
