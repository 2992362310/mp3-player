/**
 * 每日推荐状态管理。
 *
 * 音源没有推荐接口，因此用「口味关键词 + 搜索」生成一份每日歌单：
 * - 关键词来自常听歌手 / 收藏 / 最近播放 / 搜索历史，冷启动回退热门词；
 * - 结果按日期缓存，当天重复进入直接读缓存，不重复请求；
 * - 隔天自动失效重新生成；「换一批」用 salt 换一组关键词。
 */

import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { Song } from '../core/sources/types';
import { sourceManager } from '../core/sources/SourceManager';
import storage from '../core/storage';
import { songKey } from '../core/song';
import { dateKey, buildDailyPlan } from '../core/dailyRecommend';
import { HOT_KEYWORDS } from '../constants/hotKeywords';
import { formatUserError } from '../utils/errors';
import { isAbortError } from '../services/GDMusicApi';
import type { usePlayerStore } from './player';

import type { useSearchStore } from './search';
import type { useStatsStore } from './stats';

interface CacheItem {
  date: string;
  salt: number;
  songs: Song[];
  source: 'taste' | 'hot';
  updatedAt: number;
}

const CACHE_KEY = 'dailyRecommend';
const KEYWORD_COUNT = 6;
const PER_KEYWORD_LIMIT = 8;
const MAX_SONGS = 30;
const BETWEEN_REQUEST_MS = 260;

function delay(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export const useDailyRecommendStore = defineStore('dailyRecommend', () => {
  const songs = ref<Song[]>([]);
  const date = ref('');
  const source = ref<'taste' | 'hot'>('hot');
  const loading = ref(false);
  const error = ref('');
  const salt = ref(0);

  const cache = ref<CacheItem | null>(storage.get<CacheItem | null>(CACHE_KEY, null));
  const isToday = computed(() => Boolean(date.value) && date.value === dateKey());

  let loadAbort: AbortController | null = null;
  let loadGen = 0;

  function restoreFromCache(): boolean {
    const c = cache.value;
    if (!c || c.date !== dateKey() || !Array.isArray(c.songs) || c.songs.length === 0) {
      return false;
    }
    songs.value = c.songs;
    date.value = c.date;
    source.value = c.source;
    salt.value = c.salt;
    return true;
  }

  /** 只从本地缓存恢复，不发起任何网络请求；未命中时由用户手动生成 */
  function restore() {
    return restoreFromCache();
  }

  function persist() {
    const item: CacheItem = {
      date: date.value,
      salt: salt.value,
      songs: songs.value,
      source: source.value,
      updatedAt: Date.now(),
    };
    cache.value = item;
    storage.set(CACHE_KEY, item);
  }

  function collectTaste(
    player: ReturnType<typeof usePlayerStore>,
    search: ReturnType<typeof useSearchStore>,
    stats: ReturnType<typeof useStatsStore>,
  ) {
    return {
      topArtists: stats.topArtists.map((a) => a.name),
      favoriteArtists: player.favorites.map((s) => s.artist),
      recentArtists: player.recentPlays.map((s) => s.artist),
      searchKeywords: search.searchHistory.map((h) => h.keyword),
    };
  }

  /**
   * 生成并加载推荐。force = true 时强制重新生成（换一批）。
   */
  async function load(options: {
    force?: boolean;
    player: ReturnType<typeof usePlayerStore>;
    search: ReturnType<typeof useSearchStore>;
    stats: ReturnType<typeof useStatsStore>;
  }) {
    if (!options.force && restoreFromCache()) return;
    if (loading.value) return;

    const { signal } = (() => {
      loadAbort?.abort();
      loadAbort = new AbortController();
      loadGen += 1;
      return { signal: loadAbort.signal };
    })();
    const gen = loadGen;

    loading.value = true;
    error.value = '';

    try {
      const enabled = options.search.enabledSources;
      if (enabled.length === 0) {
        error.value = '没有可用音源，请先在设置里启用至少一个音源';
        return;
      }

      const nextSalt = options.force ? salt.value + 1 : 0;
      const plan = buildDailyPlan(
        collectTaste(options.player, options.search, options.stats),
        HOT_KEYWORDS,
        KEYWORD_COUNT,
        new Date(),
        nextSalt,
      );

      const aggregate: Song[] = [];
      const heard = new Set(options.player.recentPlays.map(songKey));

      // 关键词轮转到不同音源，避免全部压在同一个源上
      let lastFailure: unknown = null;
      for (let i = 0; i < plan.keywords.length; i++) {
        if (signal.aborted || gen !== loadGen) return;
        const sourceInfo = enabled[i % enabled.length];
        if (i > 0) await delay(BETWEEN_REQUEST_MS, signal);
        if (signal.aborted || gen !== loadGen) return;

        try {
          const result = await sourceManager.search(plan.keywords[i], sourceInfo.id, {
            page: 1,
            limit: PER_KEYWORD_LIMIT,
            signal,
          });
          if (gen !== loadGen || signal.aborted) return;
          aggregate.push(...result.songs);
        } catch (e) {
          // 单个关键词失败只跳过，不影响整批推荐
          if (isAbortError(e) || gen !== loadGen || signal.aborted) return;
          lastFailure = e;
        }
      }

      if (aggregate.length === 0 && lastFailure) {
        throw lastFailure;
      }

      if (gen !== loadGen) return;

      // 去重，优先保留未最近播放过的歌；洗牌后截断
      const unique = new Map<string, Song>();
      aggregate.forEach((song) => {
        const key = songKey(song);
        if (!unique.has(key)) unique.set(key, song);
      });

      const fresh = [...unique.values()].filter((s) => !heard.has(songKey(s)));
      const pool = fresh.length >= 12 ? fresh : [...unique.values()];
      const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, MAX_SONGS);

      songs.value = shuffled;
      date.value = plan.date;
      source.value = plan.source;
      salt.value = nextSalt;
      persist();
    } catch (e) {
      if (isAbortError(e) || gen !== loadGen) return;
      error.value = formatUserError(e, '每日推荐生成失败');
    } finally {
      if (gen === loadGen) loading.value = false;
    }
  }

  function refresh(ctx: {
    player: ReturnType<typeof usePlayerStore>;
    search: ReturnType<typeof useSearchStore>;
    stats: ReturnType<typeof useStatsStore>;
  }) {
    return load({ force: true, ...ctx });
  }

  return {
    songs,
    date,
    source,
    loading,
    error,
    salt,
    isToday,
    restore,
    load,
    refresh,
  };
});
