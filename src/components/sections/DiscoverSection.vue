<template>
  <div class="content-section discover-section">
    <div v-if="search.error" class="search-error" role="alert">{{ search.error }}</div>

    <div
      v-if="showResultsPanel"
      class="results-panel sketch-card sketch-card-ghost"
    >
      <div
        v-if="search.loading && search.results.length === 0"
        class="results-loading"
      >
        <div class="spinner"></div>
        <p>搜索中...</p>
      </div>

      <template v-else>
        <div class="filter-bar">
          <SketchSelect
            v-model="search.filterSourceId"
            class="filter-select-wrap"
            trigger-class="filter-select"
            menu-class="filter-select-menu"
            :options="sourceFilterOptions"
          />
          <SketchSelect
            v-model="search.filterArtist"
            class="filter-select-wrap"
            trigger-class="filter-select"
            menu-class="filter-select-menu"
            :options="artistFilterOptions"
          />
          <button
            type="button"
            class="discover-reset-btn"
            title="清空搜索"
            @click="backToDiscover"
          >
            <svg
              class="discover-reset-icon"
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M2.5 8h7.5" />
              <path d="M6 4.5L2.5 8L6 11.5" />
              <path d="M9.5 4.5h2a2 2 0 0 1 2 2v3" />
            </svg>
            <span class="discover-reset-text">清空搜索</span>
          </button>
        </div>

        <div ref="resultsScroll" class="results-scroll main-scroll">
          <div v-if="search.results.length === 0" class="filter-empty search-empty-tip">
            <p>未找到「{{ search.keyword }}」相关歌曲</p>
            <p class="search-empty-sub">试试换个关键词，或切换顶部音源再搜</p>
            <div class="search-empty-actions">
              <button type="button" class="btn-action" @click="retrySearch">再搜一次</button>
              <button type="button" class="discover-reset-btn" @click="backToDiscover">清空搜索</button>
            </div>
          </div>

          <div v-else-if="filteredResults.length === 0" class="filter-empty">没有符合筛选条件的歌曲</div>

          <VirtualSongList
            v-else-if="useVirtual"
            fill
            :songs="filteredResults"
            :current-song="player.currentSong"
            :is-playing="player.isPlaying"
            :loading="player.loading"
            :is-favorite="player.isFavorite"
            @play="playTrack"
            @toggle-favorite="player.toggleFavorite"
            @toggle-play="player.togglePlay()"
            @add-to-playlist="playlists.openAddToPlaylist"
            @reach-end="maybeLoadMore"
          />

          <template v-else>
            <SongRow
              v-for="(track, i) in filteredResults"
              :key="`${track.sourceId}-${track.id}`"
              :song="track"
              :index="i"
              :subtitle="`${track.artist} · ${sourceName(track.sourceId)}`"
              :current="isCurrent(track)"
              :playing="player.isPlaying"
              :loading="player.loading"
              :favorite="player.isFavorite(track)"
              @play="playTrack"
              @toggle-favorite="player.toggleFavorite"
              @toggle-play="player.togglePlay()"
              @add-to-playlist="playlists.openAddToPlaylist"
            />
          </template>

          <div
            v-if="search.results.length > 0 && search.hasMore"
            ref="loadMoreSentinel"
            class="load-more-sentinel"
            aria-hidden="true"
          ></div>
        </div>
      </template>
    </div>

    <!-- 空状态：没有搜索时避免整片空白 -->
    <div v-else class="discover-empty sketch-card sketch-card-ghost">
      <div class="empty-hero">
        <div class="empty-disc" aria-hidden="true">
          <SketchIcon name="music" :size="42" />
        </div>
        <h2 class="empty-title">想听点什么？</h2>
        <p class="empty-sub">在顶部输入歌名或歌手，按回车开始搜索</p>
      </div>

      <div v-if="recentPickSongs.length > 0 || topSongPicks.length > 0" class="empty-picks">
        <p class="empty-history-title">为你推荐</p>
        <div v-if="recentPickSongs.length > 0" class="empty-pick-list">
          <button
            v-for="song in recentPickSongs"
            :key="`recent-${song.sourceId}-${song.id}`"
            type="button"
            class="empty-pick-item"
            :title="`播放 ${song.title}`"
            @click="playFromList(player.recentPlays, song)"
          >
            <SketchIcon name="play" :size="14" />
            <span>{{ song.title }}</span>
          </button>
        </div>
        <div v-if="topSongPicks.length > 0" class="empty-history-chips">
          <button
            v-for="song in topSongPicks"
            :key="`top-${song.key}`"
            type="button"
            class="history-chip"
            :title="`搜索 ${song.title}`"
            @click="searchTopSong(song)"
          >
            {{ song.title }}
          </button>
        </div>
      </div>

      <div v-if="recentHistory.length > 0" class="empty-history">
        <p class="empty-history-title">最近搜索</p>
        <div class="empty-history-chips">
          <button
            v-for="item in recentHistory"
            :key="`${item.keyword}-${item.source}`"
            type="button"
            class="history-chip"
            :title="`用 ${sourceName(item.source)} 搜索`"
            @click="searchFromHistory(item)"
          >
            {{ item.keyword }}
          </button>
        </div>
      </div>

      <p class="empty-tip">搜索结果可按音源和歌手筛选，列表到底会自动加载更多</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import VirtualSongList from '../VirtualSongList.vue';
import SongRow from '../SongRow.vue';
import SketchSelect from '../SketchSelect.vue';
import SketchIcon from '../icons/SketchIcon.vue';
import { useAudio } from '../../composables/useAudio';
import type { Song } from '../../core/sources/types';
import type { SearchHistoryItem } from '../../stores/search';
import { isSameSong, songKey } from '../../core/song';
import { usePlayerStore } from '../../stores/player';
import { usePlaylistStore } from '../../stores/playlist';
import { useSearchStore } from '../../stores/search';
import { useStatsStore } from '../../stores/stats';

const player = usePlayerStore();
const playlists = usePlaylistStore();
const search = useSearchStore();
const stats = useStatsStore();
const { playFromList } = useAudio();

const loadMoreSentinel = ref<HTMLElement | null>(null);
const resultsScroll = ref<HTMLElement | null>(null);
let loadMoreObserver: IntersectionObserver | null = null;

/** 有关键词或结果时保持结果面板，避免空搜索瞬间退回热词页 */
const showResultsPanel = computed(
  () => search.results.length > 0 || search.loading || Boolean(search.keyword.trim()),
);

const recentHistory = computed(() => search.searchHistory.slice(0, 8));
const recentPickSongs = computed(() => player.recentPlays.slice(0, 5));
const topSongPicks = computed(() => stats.topSongs.slice(0, 5));

function searchTopSong(song: { title: string; artist: string }) {
  void search.searchSongs(`${song.title} ${song.artist}`.trim());
}

async function searchFromHistory(item: SearchHistoryItem) {
  if (item.source && search.enabledSources.some((s) => s.id === item.source)) {
    search.switchSource(item.source);
  }
  if (!search.restoreQuickSearch(item.keyword, search.currentSource)) {
    await search.searchSongs(item.keyword, search.currentSource);
  }
}

const resultSources = computed(() => {
  const ids = new Set(search.results.map((s) => s.sourceId));
  return search.sources.filter((s) => ids.has(s.id));
});

const sourceFilterOptions = computed(() => [
  { label: '全部', value: '' },
  ...resultSources.value.map((s) => ({ label: s.name, value: s.id })),
]);

const resultArtists = computed(() => {
  const pool = search.filterSourceId
    ? search.results.filter((s) => s.sourceId === search.filterSourceId)
    : search.results;
  const artists = new Set(
    pool
      .map((s) => s.artist?.trim())
      .filter((a): a is string => Boolean(a)),
  );
  return Array.from(artists).sort((a, b) => a.localeCompare(b, 'zh')).slice(0, 80);
});

const artistFilterOptions = computed(() => [
  { label: '全部歌手', value: '' },
  ...resultArtists.value.map((artist) => ({ label: artist, value: artist })),
]);

watch(() => search.filterSourceId, () => {
  if (search.filterArtist && !resultArtists.value.includes(search.filterArtist)) {
    search.filterArtist = '';
  }
});

const filteredResults = computed(() => search.filteredResults);

const useVirtual = computed(() => filteredResults.value.length > 40);

/** 搜索刚结束时不要立刻自动翻页，避免二次请求把列表刷一遍并打满限流 */
const LOAD_MORE_GUARD_MS = 1500;
let loadMoreReadyAt = 0;
let loadMoreTimer: ReturnType<typeof setTimeout> | null = null;

watch(
  () => [useVirtual.value, search.hasMore, search.isLoadingMore, search.loading, filteredResults.value.length] as const,
  ([, hasMore, , loading]) => {
    if (loadMoreTimer) {
      clearTimeout(loadMoreTimer);
      loadMoreTimer = null;
    }
    if (!loading && hasMore && filteredResults.value.length > 0) {
      loadMoreReadyAt = Date.now() + LOAD_MORE_GUARD_MS;
      loadMoreTimer = setTimeout(() => {
        loadMoreTimer = null;
        void nextTick(setupLoadMoreObserver);
      }, LOAD_MORE_GUARD_MS);
      return;
    }
    void nextTick(setupLoadMoreObserver);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (loadMoreTimer) clearTimeout(loadMoreTimer);
  loadMoreObserver?.disconnect();
});

function maybeLoadMore() {
  if (!search.hasMore || search.isLoadingMore || search.loading) return;
  void search.loadMore();
}

function setupLoadMoreObserver() {
  loadMoreObserver?.disconnect();
  loadMoreObserver = null;
  if (useVirtual.value || !search.hasMore) return;
  if (Date.now() < loadMoreReadyAt) return;
  const root = resultsScroll.value;
  if (!root || !loadMoreSentinel.value || typeof IntersectionObserver === 'undefined') return;

  loadMoreObserver = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      if (Date.now() < loadMoreReadyAt) return;
      maybeLoadMore();
    },
    {
      root,
      rootMargin: '0px 0px 60px 0px',
      threshold: 0,
    },
  );

  loadMoreObserver.observe(loadMoreSentinel.value);
}

function sourceName(sourceId: string) {
  return search.sources.find((s) => s.id === sourceId)?.name || sourceId;
}

function isCurrent(track: Song) {
  return isSameSong(player.currentSong, track);
}

/** 当前队列是否来自搜索结果；切到收藏/本地播放后自动失效 */
function isSearchQueue(): boolean {
  const keys = new Set(search.results.map(songKey));
  return player.queue.some((song) => keys.has(songKey(song)));
}

function playTrack(track: Song) {
  search.queueFromSearch = true;
  playFromList(filteredResults.value, track, { autoSkipOnFail: false });
}

// 触底加载出的新歌接进当前队列，否则播完第一批就会停
watch(
  () => search.results.length,
  (length, previous) => {
    if (!search.queueFromSearch || !isSearchQueue() || length <= previous) return;
    const keys = new Set(player.queue.map(songKey));
    search.results.slice(previous).forEach((song) => {
      if (!search.matchesFilter(song) || keys.has(songKey(song))) return;
      keys.add(songKey(song));
      player.queue.push(song);
    });
    player.persistSession();
  },
);

function backToDiscover() {
  search.cancelActive();
  search.queueFromSearch = false;
  search.error = '';
  search.keyword = '';
  search.results = [];
  search.sourceResults.clear();
  search.sourceHasMore.clear();
  search.hasMore = false;
  search.isLoadingMore = false;
  search.resetFilters();
}

async function retrySearch() {
  const kw = search.keyword.trim();
  if (!kw) return;
  await search.searchSongs(kw, search.currentSource, { force: true });
}

onMounted(() => {
  if (search.sources.length === 0) search.loadSources();
});
</script>

<style scoped>
.discover-section {
  padding: 10px 14px;
  gap: 8px;
}

.results-panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0 !important;
}

.results-loading {
  text-align: center;
  padding: 40px;
  font-family: var(--ui-font);
  color: var(--accent-green);
}

.results-loading p {
  margin-top: 12px;
  font-size: 16px;
}

.results-scroll {
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overflow-anchor: none;
}

.results-scroll :deep(.virtual-song-list.fill) {
  height: 100%;
  min-height: 100%;
}

.load-more-sentinel {
  height: 2px;
  flex-shrink: 0;
}

.discover-reset-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
  font-family: var(--ui-font);
  font-size: 13px;
  color: var(--ink-soft);
  cursor: pointer;
  white-space: nowrap;
  border: 1px var(--stroke-style-decor) var(--border);
  background: var(--surface);
  border-radius: 999px;
  padding: 4px 10px;
  transition: background 0.2s ease, border-color 0.2s ease, color 0.2s ease, transform 0.2s ease;
}

.discover-reset-btn:hover {
  background: var(--hover);
  border-color: var(--accent);
  color: var(--ink);
  transform: translateY(-1px);
}

.discover-reset-icon {
  display: block;
  opacity: 0.82;
}

.discover-reset-text {
  letter-spacing: 0.04em;
}

.filter-count em {
  font-style: normal;
  margin-left: 4px;
  color: var(--accent);
  font-size: 12px;
}

.search-empty-tip {
  border: 1px var(--stroke-style-decor) var(--border);
  background: var(--bg-subtle);
  margin: 12px;
  border-radius: 10px;
}

.search-empty-tip p {
  margin: 0;
}

.search-empty-sub {
  margin-top: 4px !important;
  font-size: 12px;
  color: var(--faint);
}

.search-empty-actions {
  margin-top: 14px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
  align-items: center;
}

/* ===== 空状态 ===== */
.discover-empty {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 22px;
  padding: 28px 20px;
  text-align: center;
  overflow-y: auto;
}

.empty-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.empty-disc {
  width: 92px;
  height: 92px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--accent);
  background: var(--surface);
  border: 2px dashed var(--border-strong);
  border-radius: 50%;
  box-shadow: 4px 4px 0 var(--shadow-ink);
  transform: rotate(-4deg);
}

.empty-title {
  margin: 6px 0 0;
  font-family: var(--ui-display);
  font-size: 24px;
  font-weight: 700;
  color: var(--ink);
}

.empty-sub {
  margin: 0;
  font-family: var(--ui-font);
  font-size: 14px;
  color: var(--muted);
}

.empty-picks {
  max-width: 520px;
  width: 100%;
}

.empty-pick-list {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-bottom: 12px;
}

.empty-pick-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 180px;
  padding: 6px 12px;
  border: 1px var(--stroke-style-decor) var(--border);
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--ink);
  font-family: var(--ui-font);
  font-size: 13px;
  cursor: pointer;
}

.empty-pick-item span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.empty-history {
  max-width: 520px;
  width: 100%;
}

.empty-history-title {
  margin: 0 0 10px;
  font-family: var(--ui-font);
  font-size: 13px;
  color: var(--faint);
  letter-spacing: 0.06em;
}

.empty-history-chips {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}

.history-chip {
  font-family: var(--ui-font);
  font-size: 13px;
  color: var(--ink-soft);
  background: var(--surface);
  border: 1px var(--stroke-style-decor) var(--border);
  border-radius: 999px;
  padding: 6px 14px;
  cursor: pointer;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  box-shadow: 2px 2px 0 var(--shadow-ink);
  transition: background 0.2s ease, border-color 0.2s ease, color 0.2s ease, transform 0.2s ease;
}

.history-chip:hover {
  background: var(--hover);
  border-color: var(--accent);
  color: var(--ink);
  transform: translateY(-1px);
}

.empty-tip {
  margin: 0;
  font-family: var(--ui-font);
  font-size: 12px;
  color: var(--faint);
}
</style>
