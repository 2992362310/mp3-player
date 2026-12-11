import { afterEach, describe, expect, it, vi } from 'vitest';
import { sourceManager } from './SourceManager';
import type { ISourcePlugin, Song } from './types';

function makeFakeSource(getLyricImpl?: ISourcePlugin['getLyric']): ISourcePlugin {
  return {
    id: 'fake-source',
    name: 'Fake',
    icon: 'x',
    search: async () => ({ songs: [] }),
    getPlayUrl: async () => ({ url: 'x' }),
    ...(getLyricImpl ? { getLyric: getLyricImpl } : {}),
  };
}

function makeSong(): Song {
  return {
    id: 's1',
    title: 'Hello World',
    artist: 'Someone',
    album: 'Album',
    duration: 180,
    sourceId: 'fake-source',
  };
}

describe('SourceManager.getLyric LRCLIB 兜底', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('音源自带歌词时直接返回，不发 LRCLIB 请求', async () => {
    sourceManager.register(makeFakeSource(async () => ({ text: '[00:01.00]本地歌词', lines: [{ time: 1, text: '本地歌词' }] })));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const lyric = await sourceManager.getLyric(makeSong());

    expect(lyric?.text).toBe('[00:01.00]本地歌词');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('音源歌词为空时回退 LRCLIB 并解析时间轴', async () => {
    sourceManager.register(makeFakeSource(async () => ({ text: '', lines: [] })));
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      expect(url).toContain('lrclib.net/api/get');
      expect(url).toContain('track_name=Hello+World');
      expect(url).toContain('duration=180');
      return {
        ok: true,
        json: async () => ({ syncedLyrics: '[00:05.00]fallback line', plainLyrics: null, instrumental: false }),
      };
    }));

    const lyric = await sourceManager.getLyric(makeSong());

    expect(lyric?.lines?.[0]).toEqual({ time: 5, text: 'fallback line' });
  });

  it('LRCLIB 只返回纯文本时合成单行保证展示', async () => {
    sourceManager.register(makeFakeSource(async () => ({ text: '', lines: [] })));
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ syncedLyrics: null, plainLyrics: '纯文本歌词', instrumental: false }),
    })));

    const lyric = await sourceManager.getLyric(makeSong());

    expect(lyric?.lines).toEqual([{ time: 0, text: '纯文本歌词' }]);
  });

  it('音源没有 getLyric 方法时同样走 LRCLIB 兜底', async () => {
    sourceManager.register(makeFakeSource());
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ syncedLyrics: '[00:01.00]no method', plainLyrics: null, instrumental: false }),
    })));

    const lyric = await sourceManager.getLyric(makeSong());
    expect(lyric?.lines?.[0]?.text).toBe('no method');
  });
});
