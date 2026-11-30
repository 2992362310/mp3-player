import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { Song } from '../core/sources/types';

const store = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  searchResults: [] as Song[],
  searchCalls: [] as string[],
}));

vi.mock('../core/storage', () => ({
  default: {
    get: (key: string, fallback: unknown) => (store.data.has(key) ? store.data.get(key) : fallback),
    set: (key: string, value: unknown) => { store.data.set(key, value); },
    remove: (key: string) => { store.data.delete(key); },
  },
}));

vi.mock('../core/sources/SourceManager', () => ({
  sourceManager: {
    search: vi.fn(async (keyword: string) => {
      store.searchCalls.push(keyword);
      return { songs: store.searchResults, hasMore: false };
    }),
  },
}));

import { useDailyRecommendStore } from './dailyRecommend';

const song = (id: number): Song => ({
  id,
  sourceId: 'netease',
  title: `歌曲 ${id}`,
  artist: '歌手',
});

const ctx = () => ({
  player: { favorites: [], recentPlays: [] },
  search: { enabledSources: [{ id: 'netease' }], searchHistory: [] },
  stats: { topArtists: [] },
}) as never;

beforeEach(() => {
  store.data.clear();
  store.searchResults = [];
  store.searchCalls = [];
  setActivePinia(createPinia());
});

describe('dailyRecommend store', () => {
  it('当天缓存命中时直接复用，不重复搜索', async () => {
    const today = new Date();
    const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    store.data.set('dailyRecommend', {
      date: key,
      salt: 0,
      songs: [song(7)],
      source: 'hot',
      updatedAt: Date.now(),
    });

    const daily = useDailyRecommendStore();
    await daily.load(ctx());
    expect(daily.songs.map((s) => s.id)).toEqual([7]);
    expect(store.searchCalls).toHaveLength(0);
  });

  it('无缓存时按关键词搜索、去重并生成歌单', async () => {
    store.searchResults = [song(1), song(2), song(1)];
    const daily = useDailyRecommendStore();
    await daily.load(ctx());

    expect(store.searchCalls.length).toBeGreaterThan(0);
    expect(new Set(daily.songs.map((s) => s.id)).size).toBe(daily.songs.length);
    expect(daily.songs.length).toBeGreaterThan(0);
    expect(daily.isToday).toBe(true);
    expect(store.data.has('dailyRecommend')).toBe(true);
  });

  it('换一批会增加 salt 并再次搜索', async () => {
    store.searchResults = [song(1)];
    const daily = useDailyRecommendStore();
    await daily.load(ctx());
    const firstCalls = [...store.searchCalls];
    store.searchCalls = [];

    await daily.refresh(ctx());
    expect(store.searchCalls).not.toEqual(firstCalls);
    expect(daily.salt).toBe(1);
  });
});
