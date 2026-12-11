import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUDIUS_SOURCE_ID, AudiusSource } from './AudiusSource';

const HOSTS = ['https://node-a.example', 'https://node-b.example'];

function stubFetch(handler: (url: string) => unknown | Promise<unknown>) {
  return vi.fn(async (url: string) => {
    const data = await handler(url);
    return { ok: true, json: async () => data };
  });
}

function makeTrack(id: string, title: string, artist = 'Audius Artist') {
  return {
    id,
    title,
    duration: 180,
    genre: 'Electronic',
    is_streamable: true,
    artwork: { '480x480': `https://img/${id}.jpg` },
    user: { name: artist },
  };
}

describe('AudiusSource', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('search：映射歌曲字段并携带 app_name', async () => {
    const fetchMock = stubFetch((url) => {
      if (url === 'https://api.audius.co') return { data: HOSTS };
      expect(url).toContain('/v1/tracks/search?query=%E7%A8%BB%E9%A6%99&limit=20&app_name=tingge-player');
      return { data: [makeTrack('t1', '稻香 Remix', 'Indie Guy')] };
    });
    vi.stubGlobal('fetch', fetchMock);

    const source = new AudiusSource();
    const result = await source.search({ keyword: '稻香' });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.songs[0]).toMatchObject({
      id: 't1',
      title: '稻香 Remix',
      artist: 'Indie Guy',
      sourceId: AUDIUS_SOURCE_ID,
      cover: 'https://img/t1.jpg',
    });
    expect(result.hasMore).toBe(false);
  });

  it('search：分页按 page*pageSize 拉取后本地切片', async () => {
    const tracks = Array.from({ length: 40 }, (_, i) => makeTrack(`t${i}`, `歌${i}`));
    const apiUrls: string[] = [];
    vi.stubGlobal('fetch', stubFetch((url) => {
      if (url === 'https://api.audius.co') return { data: HOSTS };
      apiUrls.push(url);
      return { data: tracks };
    }));

    const source = new AudiusSource();
    const page1 = await source.search({ keyword: 'lofi', page: 1, pageSize: 20 });
    expect(apiUrls[0]).toContain('limit=20');
    expect(page1.songs.map((s) => s.id)).toEqual(
      Array.from({ length: 20 }, (_, i) => `t${i}`),
    );
    // 拉满 40 条说明后面可能还有
    expect(page1.hasMore).toBe(true);

    const page2 = await source.search({ keyword: 'lofi', page: 2, pageSize: 20 });
    expect(apiUrls[1]).toContain('limit=40');
    expect(page2.songs.map((s) => s.id)).toEqual(
      Array.from({ length: 20 }, (_, i) => `t${i + 20}`),
    );
    expect(page2.hasMore).toBe(false);
  });

  it('getPlayUrl：返回 stream 端点直链', async () => {
    vi.stubGlobal('fetch', stubFetch((url) => {
      if (url === 'https://api.audius.co') return { data: HOSTS };
      throw new Error('unexpected');
    }));

    const source = new AudiusSource();
    const playUrl = await source.getPlayUrl({ id: 't9', title: 'x', artist: 'y', sourceId: AUDIUS_SOURCE_ID });

    expect(playUrl.url).toBe(`${HOSTS[0]}/v1/tracks/t9/stream?app_name=tingge-player`);
  });

  it('节点列表失败时回落默认节点', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === 'https://api.audius.co') return { ok: false, status: 500, json: async () => ({}) };
      return { ok: true, json: async () => ({ data: [makeTrack('t1', '歌')] }) };
    }));

    const source = new AudiusSource();
    const result = await source.search({ keyword: 'x' });
    expect(result.songs).toHaveLength(1);
  });
});
