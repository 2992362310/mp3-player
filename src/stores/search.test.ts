import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { Song } from '../core/sources/types';

const { searchMock, registerMock, unregisterMock, getAllSourcesMock } = vi.hoisted(() => ({
  searchMock: vi.fn(),
  registerMock: vi.fn(),
  unregisterMock: vi.fn(),
  getAllSourcesMock: vi.fn(() => []),
}));

vi.mock('../core/sources/SourceManager', () => ({
  sourceManager: {
    search: searchMock,
    register: registerMock,
    unregister: unregisterMock,
    getAllSources: getAllSourcesMock,
  },
}));

import { useSearchStore } from './search';

function makeSong(id: string): Song {
  return { id, title: `歌曲${id}`, artist: '歌手', sourceId: 'netease' };
}

describe('search store 并发竞态', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    searchMock.mockReset();
    registerMock.mockReset();
    unregisterMock.mockReset();
  });

  it('连续搜索：旧请求晚到时不得覆盖新请求的结果', async () => {
    const store = useSearchStore();

    let resolveA!: (value: { songs: Song[]; hasMore?: boolean }) => void;
    let resolveB!: (value: { songs: Song[]; hasMore?: boolean }) => void;
    searchMock.mockImplementationOnce(() => new Promise((r) => { resolveA = r; }));
    searchMock.mockImplementationOnce(() => new Promise((r) => { resolveB = r; }));

    const first = store.searchSongs('first');
    const second = store.searchSongs('second');

    // 新请求先完成
    resolveB({ songs: [makeSong('b')], hasMore: false });
    await second;
    expect(store.keyword).toBe('second');
    expect(store.results.map((s) => s.id)).toEqual(['b']);

    // 旧请求随后才返回，结果必须被丢弃
    resolveA({ songs: [makeSong('a')], hasMore: false });
    await first;

    expect(store.keyword).toBe('second');
    expect(store.results.map((s) => s.id)).toEqual(['b']);
    expect(store.error).toBe('');
    expect(store.loading).toBe(false);
  });

  it('清空搜索后 cancelActive 取消在途请求，晚到结果不写回', async () => {
    const store = useSearchStore();

    let resolveA!: (value: { songs: Song[]; hasMore?: boolean }) => void;
    searchMock.mockImplementationOnce(
      () => new Promise((r) => { resolveA = r; }),
    );

    const pending = store.searchSongs('late');
    resolveA({ songs: [makeSong('late-song')], hasMore: false });
    await pending;
    expect(store.results.map((s) => s.id)).toEqual(['late-song']);

    // 再次搜索并在完成前取消
    let resolveB!: (value: { songs: Song[]; hasMore?: boolean }) => void;
    searchMock.mockImplementationOnce(
      () => new Promise((r) => { resolveB = r; }),
    );
    const pending2 = store.searchSongs('again');
    store.cancelActive();
    resolveB({ songs: [makeSong('should-drop')], hasMore: false });
    await pending2;

    // 取消后晚到的结果已通过 abort/stale 双通道被丢弃
    expect(store.keyword).toBe('again');
    expect(store.results.map((s) => s.id)).not.toContain('should-drop');
  });

  it('添加自定义音源时会规范化 ID、注册插件并拒绝重复', () => {
    const store = useSearchStore();
    const config = {
      id: 'Test API',
      name: '测试 API',
      searchUrl: 'https://example.com/search?q={keyword}',
      playUrlTemplate: 'https://example.com/stream/{id}',
      mapping: {
        listPath: 'items',
        idPath: 'id',
        titlePath: 'title',
        artistPath: 'artist',
      },
    };

    const saved = store.addCustomSource(config);

    expect(saved.id).toBe('custom_test-api');
    expect(store.customSources).toHaveLength(1);
    expect(unregisterMock).toHaveBeenCalledWith('custom_test-api');
    expect(registerMock).toHaveBeenCalledTimes(1);
    expect(() => store.addCustomSource(config)).toThrow('已存在');

    expect(store.removeCustomSource(saved.id)).toBe(true);
    expect(store.customSources).toHaveLength(0);
    expect(unregisterMock).toHaveBeenCalledWith('custom_test-api');
  });
});
