import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { Song } from '../core/sources/types';

const {
  getPlayUrlMock,
  getLyricMock,
  downloadUrlMock,
  downloadBlobMock,
} = vi.hoisted(() => ({
  getPlayUrlMock: vi.fn(),
  getLyricMock: vi.fn(),
  downloadUrlMock: vi.fn(),
  downloadBlobMock: vi.fn(),
}));

vi.mock('../core/sources/SourceManager', () => ({
  sourceManager: {
    getPlayUrl: getPlayUrlMock,
    getLyric: getLyricMock,
  },
}));

vi.mock('../utils/download', () => ({
  downloadUrl: downloadUrlMock,
  downloadBlob: downloadBlobMock,
  safeFileName: (value: string, fallback = 'music') =>
    String(value || '').replace(/[\\/:*?"<>|]/g, '_').trim() || fallback,
  audioExtensionFromUrl: () => 'mp3',
}));

import { usePlayerStore } from './player';

const song: Song = {
  id: 'song-1',
  title: '歌曲',
  artist: '歌手',
  sourceId: 'test',
};

describe('player store 下载当前歌曲', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    getPlayUrlMock.mockReset();
    getLyricMock.mockReset();
    downloadUrlMock.mockReset();
    downloadBlobMock.mockReset();
    getPlayUrlMock.mockResolvedValue('https://example.com/fresh.mp3');
    getLyricMock.mockResolvedValue({ text: '' });
    downloadUrlMock.mockResolvedValue('saved');
  });

  it('复用播放时解析过的地址，不重复消耗音源配额', async () => {
    const store = usePlayerStore();
    await store.playSong(song, 'https://example.com/cached.mp3');
    getPlayUrlMock.mockClear();

    await expect(store.downloadCurrentSong()).resolves.toBe('saved');

    expect(getPlayUrlMock).not.toHaveBeenCalled();
    expect(downloadUrlMock).toHaveBeenCalledWith(
      'https://example.com/cached.mp3',
      '歌手 - 歌曲.mp3',
    );
  });

  it('没有缓存地址时才重新解析播放地址', async () => {
    const store = usePlayerStore();
    store.currentSong = song;

    await expect(store.downloadCurrentSong()).resolves.toBe('saved');

    expect(getPlayUrlMock).toHaveBeenCalledOnce();
    expect(downloadUrlMock).toHaveBeenCalledWith(
      'https://example.com/fresh.mp3',
      '歌手 - 歌曲.mp3',
    );
  });

  it('把当前歌词保存为 lrc 文件', async () => {
    const store = usePlayerStore();
    store.currentSong = song;
    store.lyric = {
      text: '[00:01.00]你好',
      lines: [{ time: 1, text: '你好' }],
    };

    expect(store.downloadCurrentLyric()).toBe('歌手 - 歌曲.lrc');

    expect(downloadBlobMock).toHaveBeenCalledOnce();
    const [blob, fileName] = downloadBlobMock.mock.calls[0];
    expect(fileName).toBe('歌手 - 歌曲.lrc');
    expect(blob.type).toBe('text/plain;charset=utf-8');
    await expect((blob as Blob).text()).resolves.toContain('[00:01.00]你好');
  });

  it('没有歌词时不生成空文件', () => {
    const store = usePlayerStore();
    store.currentSong = song;

    expect(store.downloadCurrentLyric()).toBeNull();
    expect(downloadBlobMock).not.toHaveBeenCalled();
    expect(store.error).toBe('当前歌曲暂无歌词');
  });
});
