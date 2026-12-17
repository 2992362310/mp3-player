/**
 * 搜索状态管理
 * 管理多音源搜索、结果合并、分页加载、可播检测
 */

import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import type { CustomSourceConfig, Song } from '../core/sources/types';
import { sourceManager } from '../core/sources/SourceManager';
import { GenericHttpSource, validateCustomSourceConfig } from '../core/sources/GenericHttpSource';
import storage from '../core/storage';
import { songKey } from '../core/song';
import { formatUserError } from '../utils/errors';
import { isAbortError } from '../services/GDMusicApi';

export interface SourceInfo {
  id: string;
  name: string;
  icon: string;
  color: string;
  enabled: boolean;
}

export interface SearchHistoryItem {
  keyword: string;
  source: string;
}

const SEARCH_HISTORY_LIMIT = 20;

function normalizeKeyword(kw: string) {
  return kw.trim().toLowerCase();
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface QuickSearchCacheItem {
  keyword: string;
  sourceId: string;
  results: Song[];
  sourceResults: Record<string, Song[]>;
  sourceHasMore: Record<string, boolean>;
  hasMore: boolean;
  page: number;
  updatedAt: number;
}

interface SearchSnapshot {
  keyword: string;
  scope: string;
  results: Song[];
  sourceResults: Map<string, Song[]>;
  sourceHasMore: Map<string, boolean>;
  page: number;
  hasMore: boolean;
}

function quickSearchKey(keyword: string, sourceId: string) {
  return `${sourceId || 'all'}::${keyword.trim().toLowerCase()}`;
}

/** 快捷搜索缓存时效：超过后直接重新搜索，避免陈旧结果导致播放失败 */
const QUICK_SEARCH_TTL = 10 * 60 * 1000;

function isQuickSearchFresh(item: QuickSearchCacheItem | undefined): item is QuickSearchCacheItem {
  return Boolean(
    item &&
    item.results.length > 0 &&
    typeof item.updatedAt === 'number' &&
    Date.now() - item.updatedAt < QUICK_SEARCH_TTL,
  );
}

function loadStoredCustomSources(): CustomSourceConfig[] {
  const saved = storage.get<unknown>('customSources', []);
  if (!Array.isArray(saved)) return [];
  return saved.filter((item): item is CustomSourceConfig => Boolean(
    item && typeof item === 'object' && typeof (item as CustomSourceConfig).id === 'string',
  ));
}

export const useSearchStore = defineStore('search', () => {
  const keyword = ref('');
  const results = ref<Song[]>([]);
  /** 列表与 agent 共用的筛选条件与可见结果 */
  const filterSourceId = ref('');
  const filterArtist = ref('');
  /** 当前队列是否来自搜索结果（agent 与列表共用） */
  const queueFromSearch = ref(false);
  const sourceResults = ref<Map<string, Song[]>>(new Map());
  const currentSource = ref(storage.get<string>('searchCurrentSource', 'netease'));
  const sources = ref<SourceInfo[]>([]);
  const loading = ref(false);
  const isLoadingMore = ref(false);
  const error = ref('');
  const page = ref(1);
  const pageSize = 20;
  const hasMore = ref(false);
  const sourceHasMore = ref<Map<string, boolean>>(new Map());
  const sourceEnabledMap = ref<Record<string, boolean>>(
    storage.get<Record<string, boolean>>('searchSourceEnabled', {}),
  );
  /** 用户通过 Agent 添加的声明式 HTTP 音源 */
  const customSources = ref<CustomSourceConfig[]>(loadStoredCustomSources());
  const searchHistory = ref<SearchHistoryItem[]>(
    storage.get<SearchHistoryItem[]>('searchHistory', []),
  );
  const quickSearchCache = ref<Record<string, QuickSearchCacheItem>>(
    storage.get<Record<string, QuickSearchCacheItem>>('quickSearchCache', {}),
  );

  const activeScope = ref('');
  const activeQueryKey = ref('');
  const querySnapshots = new Map<string, SearchSnapshot>();
  const querySnapshotOrder: string[] = [];
  const querySnapshotLimit = 16;

  const enabledSources = computed(() => sources.value.filter((s) => s.enabled));

  function matchesFilter(song: Song): boolean {
    if (filterSourceId.value && song.sourceId !== filterSourceId.value) return false;
    if (filterArtist.value && song.artist !== filterArtist.value) return false;
    return true;
  }

  const filteredResults = computed(() => results.value.filter(matchesFilter));

  /** 重置筛选（新搜索、清空搜索时调用） */
  function resetFilters() {
    filterSourceId.value = '';
    filterArtist.value = '';
  }

  let searchAbort: AbortController | null = null;
  let searchGen = 0;

  function beginRequest() {
    searchAbort?.abort();
    searchAbort = new AbortController();
    searchGen += 1;
    return { signal: searchAbort.signal, gen: searchGen };
  }

  function isStale(gen: number) {
    return gen !== searchGen;
  }

  /** 取消当前搜索并让在途结果失效，避免清空后旧结果复活 */
  function cancelActive() {
    searchAbort?.abort();
    searchAbort = null;
    searchGen += 1;
    loading.value = false;
    isLoadingMore.value = false;
  }

  function makeQueryKey(kw: string, scope: string) {
    return `${scope || '__all__'}::${normalizeKeyword(kw)}`;
  }

  function touchSnapshotKey(key: string) {
    const idx = querySnapshotOrder.indexOf(key);
    if (idx !== -1) querySnapshotOrder.splice(idx, 1);
    querySnapshotOrder.push(key);
  }

  function setSnapshot(key: string, snapshot: SearchSnapshot) {
    querySnapshots.set(key, snapshot);
    touchSnapshotKey(key);
    while (querySnapshotOrder.length > querySnapshotLimit) {
      const oldKey = querySnapshotOrder.shift();
      if (oldKey) querySnapshots.delete(oldKey);
    }
  }

  function cloneMapOfSongs(input: Map<string, Song[]>) {
    const out = new Map<string, Song[]>();
    input.forEach((songs, sid) => {
      out.set(sid, songs.slice());
    });
    return out;
  }

  function saveActiveSnapshot() {
    if (!activeQueryKey.value || !keyword.value || results.value.length === 0) return;
    setSnapshot(activeQueryKey.value, {
      keyword: keyword.value,
      scope: activeScope.value,
      results: results.value.slice(),
      sourceResults: cloneMapOfSongs(sourceResults.value),
      sourceHasMore: new Map(sourceHasMore.value),
      page: page.value,
      hasMore: hasMore.value,
    });
  }

  function tryRestoreSnapshot(kw: string, scope: string): boolean {
    const key = makeQueryKey(kw, scope);
    const snapshot = querySnapshots.get(key);
    if (!snapshot) return false;

    touchSnapshotKey(key);
    keyword.value = snapshot.keyword;
    results.value = snapshot.results.slice();
    sourceResults.value = cloneMapOfSongs(snapshot.sourceResults);
    sourceHasMore.value = new Map(snapshot.sourceHasMore);
    page.value = snapshot.page;
    hasMore.value = snapshot.hasMore;
    error.value = '';
    loading.value = false;
    isLoadingMore.value = false;
    activeScope.value = snapshot.scope;
    activeQueryKey.value = key;
    resetFilters();
    queueFromSearch.value = false;

    return true;
  }

  function addSearchHistory(kw: string, source: string) {
    const keyword = kw.trim();
    if (!keyword) return;

    const key = normalizeKeyword(keyword);
    const exists = searchHistory.value.findIndex(
      (h) => normalizeKeyword(h.keyword) === key,
    );
    if (exists !== -1) searchHistory.value.splice(exists, 1);
    searchHistory.value.unshift({ keyword, source });
    if (searchHistory.value.length > SEARCH_HISTORY_LIMIT) {
      searchHistory.value = searchHistory.value.slice(0, SEARCH_HISTORY_LIMIT);
    }
    storage.set('searchHistory', searchHistory.value);
  }

  function removeSearchHistory(keyword: string) {
    const key = normalizeKeyword(keyword);
    const next = searchHistory.value.filter(
      (h) => normalizeKeyword(h.keyword) !== key,
    );
    if (next.length === searchHistory.value.length) return;
    searchHistory.value = next;
    if (next.length) storage.set('searchHistory', next);
    else storage.remove('searchHistory');
  }

  function clearSearchHistory() {
    searchHistory.value = [];
    storage.remove('searchHistory');
  }

  function persistQuickSearchCache() {
    // 顺带清掉过期条目，避免 localStorage 里堆积陈旧搜索结果
    const fresh = Object.fromEntries(
      Object.entries(quickSearchCache.value).filter(([, item]) => isQuickSearchFresh(item)),
    );
    if (Object.keys(fresh).length !== Object.keys(quickSearchCache.value).length) {
      quickSearchCache.value = fresh;
    }
    storage.set('quickSearchCache', quickSearchCache.value);
  }

  function cacheCurrentQuickSearch(keywordText: string, sourceId: string) {
    const keywordTrimmed = keywordText.trim();
    if (!keywordTrimmed || results.value.length === 0) return;

    const key = quickSearchKey(keywordTrimmed, sourceId);
    const sourceResultsRecord: Record<string, Song[]> = {};
    sourceResults.value.forEach((songs, sid) => {
      sourceResultsRecord[sid] = songs;
    });

    const sourceHasMoreRecord: Record<string, boolean> = {};
    sourceHasMore.value.forEach((more, sid) => {
      sourceHasMoreRecord[sid] = more;
    });

    quickSearchCache.value[key] = {
      keyword: keywordTrimmed,
      sourceId,
      results: [...results.value],
      sourceResults: sourceResultsRecord,
      sourceHasMore: sourceHasMoreRecord,
      hasMore: hasMore.value,
      page: page.value,
      updatedAt: Date.now(),
    };

    const entries = Object.entries(quickSearchCache.value)
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt);
    if (entries.length > 10) {
      quickSearchCache.value = Object.fromEntries(entries.slice(0, 10));
    }

    persistQuickSearchCache();
  }

  function restoreQuickSearch(keywordText: string, sourceId: string): boolean {
    const keywordTrimmed = keywordText.trim();
    if (!keywordTrimmed) return false;

    const key = quickSearchKey(keywordTrimmed, sourceId);
    const cached = quickSearchCache.value[key];
    if (!isQuickSearchFresh(cached)) {
      // 过期缓存直接丢弃，走真实搜索
      if (cached) {
        delete quickSearchCache.value[key];
        persistQuickSearchCache();
      }
      return false;
    }

    searchAbort?.abort();
    searchGen += 1;
    loading.value = false;
    isLoadingMore.value = false;
    error.value = '';

    keyword.value = cached.keyword;
    results.value = [...cached.results];
    sourceResults.value = new Map(Object.entries(cached.sourceResults));
    sourceHasMore.value = new Map(Object.entries(cached.sourceHasMore));
    hasMore.value = cached.hasMore;
    page.value = cached.page || 1;
    activeScope.value = sourceId;
    activeQueryKey.value = makeQueryKey(keywordTrimmed, sourceId);
    resetFilters();
    queueFromSearch.value = false;
    saveActiveSnapshot();

    return true;
  }

  function persistCustomSources() {
    storage.set('customSources', customSources.value);
  }

  function registerCustomSourceInstance(config: CustomSourceConfig) {
    sourceManager.unregister(config.id);
    sourceManager.register(new GenericHttpSource(config));
  }

  /** 启动时把已保存的自定义音源注册进 SourceManager */
  function registerAllCustomSources() {
    for (const saved of customSources.value) {
      try {
        registerCustomSourceInstance(validateCustomSourceConfig(saved));
      } catch (error) {
        console.warn(`[SearchStore] 自定义音源 ${saved.id} 配置无效，已跳过：`, error);
      }
    }
    loadSources();
  }

  function addCustomSource(input: CustomSourceConfig): CustomSourceConfig {
    const config = validateCustomSourceConfig(input);
    if (customSources.value.some((item) => item.id === config.id)) {
      throw new Error(`音源「${config.name}」已存在，请先更新或换一个 ID`);
    }
    customSources.value = [...customSources.value, config];
    sourceEnabledMap.value = {
      ...sourceEnabledMap.value,
      [config.id]: config.enabled !== false,
    };
    storage.set('searchSourceEnabled', sourceEnabledMap.value);
    persistCustomSources();
    registerCustomSourceInstance(config);
    loadSources();
    return config;
  }

  function updateCustomSource(
    id: string,
    patch: Partial<CustomSourceConfig>,
  ): CustomSourceConfig {
    const index = customSources.value.findIndex((item) => item.id === id);
    if (index === -1) throw new Error(`音源「${id}」不存在`);
    const current = customSources.value[index];
    const next = validateCustomSourceConfig({
      ...current,
      ...patch,
      id,
      mapping: { ...current.mapping, ...(patch.mapping || {}) },
    });
    const list = customSources.value.slice();
    list[index] = next;
    customSources.value = list;
    sourceEnabledMap.value = {
      ...sourceEnabledMap.value,
      [id]: next.enabled !== false,
    };
    storage.set('searchSourceEnabled', sourceEnabledMap.value);
    persistCustomSources();
    registerCustomSourceInstance(next);
    loadSources();
    return next;
  }

  function removeCustomSource(id: string): boolean {
    if (!customSources.value.some((item) => item.id === id)) return false;
    customSources.value = customSources.value.filter((item) => item.id !== id);
    sourceManager.unregister(id);
    const enabledMap = { ...sourceEnabledMap.value };
    delete enabledMap[id];
    sourceEnabledMap.value = enabledMap;
    storage.set('searchSourceEnabled', enabledMap);
    persistCustomSources();
    loadSources();
    return true;
  }

  function setCustomSourceEnabled(id: string, enabled: boolean): boolean {
    if (!customSources.value.some((item) => item.id === id)) return false;
    updateCustomSource(id, { enabled });
    setSourceEnabled(id, enabled);
    return true;
  }

  async function testCustomSource(id: string, signal?: AbortSignal) {
    const config = customSources.value.find((item) => item.id === id);
    if (!config) throw new Error(`音源「${id}」不存在`);
    const source = new GenericHttpSource(config);
    const result = await source.search({ keyword: '测试', page: 1, pageSize: 1, signal });
    return {
      count: result.songs.length,
      total: result.total,
      sample: result.songs[0]
        ? `${result.songs[0].title} - ${result.songs[0].artist}`
        : '',
    };
  }

  function loadSources() {
    const all = sourceManager.getAllSources().filter((s) => s.id !== 'local');
    sources.value = all.map((s) => ({
      id: s.id,
      name: s.name,
      icon: s.icon,
      color: s.color || '#666666',
      enabled: sourceEnabledMap.value[s.id] ?? s.enabled !== false,
    }));

    if (!currentSource.value) {
      const defaultSource = sources.value.find((s) => s.id === 'netease' && s.enabled);
      currentSource.value = defaultSource?.id || enabledSources.value[0]?.id || '';
      storage.set('searchCurrentSource', currentSource.value);
      return;
    }

    if (
      currentSource.value &&
      !sources.value.some((s) => s.id === currentSource.value && s.enabled)
    ) {
      const defaultSource = sources.value.find((s) => s.id === 'netease' && s.enabled);
      currentSource.value = defaultSource?.id || enabledSources.value[0]?.id || '';
      storage.set('searchCurrentSource', currentSource.value);
    }
  }

  function mergeResults(): Song[] {
    const merged = new Map<string, Song>();
    sourceResults.value.forEach((songs) => {
      songs.forEach((song) => {
        const key = songKey(song);
        if (!merged.has(key)) merged.set(key, song);
      });
    });
    return Array.from(merged.values());
  }

  interface SearchPlan {
    keyword: string;
    scope: string;
    targets: string[];
    page: number;
    delayMs: number;
    /** 分页追加而非覆盖已有结果 */
    append: boolean;
    force: boolean;
  }

  function applySourceResult(sid: string, result: { songs: Song[]; hasMore?: boolean }, append: boolean) {
    sourceHasMore.value.set(sid, result.hasMore || result.songs.length === pageSize);

    if (!append) {
      sourceResults.value.set(sid, result.songs);
      results.value = mergeResults();
      return;
    }

    sourceResults.value.set(sid, [...(sourceResults.value.get(sid) || []), ...result.songs]);
    const known = new Set(results.value.map(songKey));
    result.songs.forEach((song) => {
      const key = songKey(song);
      if (known.has(key)) return;
      known.add(key);
      results.value.push(song);
    });
  }

  function finishSearch(plan: SearchPlan) {
    hasMore.value = Array.from(sourceHasMore.value.values()).some((v) => v);
    cacheCurrentQuickSearch(plan.keyword, plan.scope);
    activeScope.value = plan.scope;
    activeQueryKey.value = makeQueryKey(plan.keyword, plan.scope);
    saveActiveSnapshot();
  }

  /** 所有搜索路径共用的请求骨架：取消、串行调度、错误与收尾 */
  async function runSearch(plan: SearchPlan) {
    const { signal, gen } = beginRequest();
    saveActiveSnapshot();
    const keywordChanged = keyword.value !== plan.keyword;
    keyword.value = plan.keyword;
    loading.value = true;
    isLoadingMore.value = plan.append;
    error.value = '';
    page.value = plan.page;

    if (!plan.append) {
      sourceResults.value.clear();
      sourceHasMore.value.clear();
      // 关键字变了才清空列表，避免“已有结果又闪一下空白再刷”
      if (keywordChanged || plan.force) results.value = [];
      hasMore.value = false;
      resetFilters();
      queueFromSearch.value = false;
    }

    let lastFailure: unknown = null;
    try {
      for (let i = 0; i < plan.targets.length; i++) {
        if (signal.aborted || isStale(gen)) return;
        const sid = plan.targets[i];
        if (i > 0 && plan.delayMs) await delay(plan.delayMs);
        if (signal.aborted || isStale(gen)) return;

        try {
          const result = await sourceManager.search(plan.keyword, sid, {
            page: plan.page,
            limit: pageSize,
            signal,
          });
          if (isStale(gen)) return;
          applySourceResult(sid, result, plan.append);
        } catch (e) {
          if (isAbortError(e) || isStale(gen)) return;
          lastFailure = e;
          if (plan.append) {
            sourceHasMore.value.set(sid, false);
          } else {
            sourceResults.value.set(sid, []);
            sourceHasMore.value.set(sid, false);
          }
        }
      }

      if (isStale(gen)) return;
      finishSearch(plan);
      // 没有任何结果且所有音源都失败时，把真实原因显示出来
      if (results.value.length === 0 && lastFailure) {
        error.value = formatUserError(lastFailure, '搜索失败，请稍后再试');
      }
    } catch (e) {
      if (isAbortError(e) || isStale(gen)) return;
      // 分页失败时回到上一页，否则再点加载会跳过这一页
      if (plan.append) page.value--;
      error.value = formatUserError(e, '搜索失败，请稍后再试');
    } finally {
      if (!isStale(gen)) {
        loading.value = false;
        isLoadingMore.value = false;
      }
    }
  }

  function isSameQuery(kw: string, scope: string, force: boolean) {
    return (
      !force
      && keyword.value === kw
      && activeScope.value === scope
      && results.value.length > 0
      && !loading.value
    );
  }

  async function searchSongs(kw: string, sourceId?: string, options?: { force?: boolean }) {
    if (!kw.trim()) return;
    let source = sourceId === undefined ? currentSource.value : sourceId;
    // 不再支持「全部音源」并行搜；空值回落到当前/默认音源
    if (!source) {
      source = currentSource.value || pickDefaultSourceId();
      if (!source) return;
      if (!currentSource.value) {
        currentSource.value = source;
        storage.set('searchCurrentSource', source);
      }
    }
    const scope = source;
    const normalizedKeyword = kw.trim();
    const force = Boolean(options?.force);

    if (isSameQuery(normalizedKeyword, scope, force)) return;
    if (!force && tryRestoreSnapshot(normalizedKeyword, scope)) return;

    const sourceInfo = sources.value.find((s) => s.id === source);
    if (sourceInfo && !sourceInfo.enabled) {
      error.value = `音源 ${sourceInfo.name} 已禁用，请先启用或切换音源`;
      return;
    }

    await runSearch({
      keyword: normalizedKeyword,
      scope,
      targets: [source],
      page: 1,
      delayMs: 0,
      append: false,
      force,
    });
  }

  async function loadMore() {
    if (!hasMore.value || loading.value) return;

    const targets = Array.from(sourceHasMore.value.entries())
      .filter(([, ok]) => ok)
      .map(([sid]) => sid);
    if (targets.length === 0) return;

    await runSearch({
      keyword: keyword.value,
      scope: activeScope.value,
      targets,
      page: page.value + 1,
      delayMs: 400,
      append: true,
      force: false,
    });
  }

  function pickDefaultSourceId(): string {
    return sources.value.find((s) => s.id === 'netease' && s.enabled)?.id
      || enabledSources.value[0]?.id
      || '';
  }

  function switchSource(sourceId: string) {
    const next = sourceId || pickDefaultSourceId();
    if (!next) return;
    const sourceInfo = sources.value.find((s) => s.id === next);
    if (!sourceInfo?.enabled) return;
    currentSource.value = next;
    storage.set('searchCurrentSource', next);
    if (keyword.value && sourceResults.value.size > 0) {
      results.value = mergeResults();
    }
  }

  function setSourceEnabled(sourceId: string, enabled: boolean) {
    const idx = sources.value.findIndex((s) => s.id === sourceId);
    if (idx === -1) return;

    sources.value[idx] = { ...sources.value[idx], enabled };
    sourceEnabledMap.value = {
      ...sourceEnabledMap.value,
      [sourceId]: enabled,
    };
    storage.set('searchSourceEnabled', sourceEnabledMap.value);

    if (!enabled && currentSource.value === sourceId) {
      currentSource.value = enabledSources.value[0]?.id || '';
      storage.set('searchCurrentSource', currentSource.value);
    }
  }

  return {
    keyword,
    results,
    filterSourceId,
    filterArtist,
    filteredResults,
    matchesFilter,
    resetFilters,
    queueFromSearch,
    sourceResults,
    currentSource,
    sources,
    customSources,
    loading,
    isLoadingMore,
    error,
    page,
    hasMore,
    sourceHasMore,
    searchHistory,
    enabledSources,
    loadSources,
    registerAllCustomSources,
    addCustomSource,
    updateCustomSource,
    removeCustomSource,
    setCustomSourceEnabled,
    testCustomSource,
    searchSongs,
    cancelActive,
    loadMore,
    switchSource,
    setSourceEnabled,
    addSearchHistory,
    removeSearchHistory,
    clearSearchHistory,
    restoreQuickSearch,
    cacheCurrentQuickSearch,
  };
});
