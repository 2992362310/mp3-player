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
            v-model="filterSourceId"
            class="filter-select-wrap"
            trigger-class="filter-select"
            menu-class="filter-select-menu"
            :options="sourceFilterOptions"
          />
          <SketchSelect
            v-model="filterArtist"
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

        <div class="results-scroll main-scroll">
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
        </div>

        <div
          v-if="search.results.length > 0 && search.hasMore"
          ref="loadMoreSentinel"
          class="load-more-sentinel"
          aria-hidden="true"
        ></div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import VirtualSongList from '../VirtualSongList.vue';
import SongRow from '../SongRow.vue';
import SketchSelect from '../SketchSelect.vue';
import { useAudio } from '../../composables/useAudio';
import type { Song } from '../../core/sources/types';
import { isSameSong } from '../../core/song';
import { usePlayerStore } from '../../stores/player';
import { usePlaylistStore } from '../../stores/playlist';
import { useSearchStore } from '../../stores/search';

const player = usePlayerStore();
const playlists = usePlaylistStore();
const search = useSearchStore();
const { playFromList } = useAudio();

const filterSourceId = ref('');
const filterArtist = ref('');
const loadMoreSentinel = ref<HTMLElement | null>(null);
let loadMoreObserver: IntersectionObserver | null = null;

/** 有关键词或结果时保持结果面板，避免空搜索瞬间退回热词页 */
const showResultsPanel = computed(
  () => search.results.length > 0 || search.loading || Boolean(search.keyword.trim()),
);

watch(
  () => search.results,
  () => {
    filterSourceId.value = '';
    filterArtist.value = '';
  },
);

const resultSources = computed(() => {
  const ids = new Set(search.results.map((s) => s.sourceId));
  return search.sources.filter((s) => ids.has(s.id));
});

const sourceFilterOptions = computed(() => [
  { label: '全部', value: '' },
  ...resultSources.value.map((s) => ({ label: s.name, value: s.id })),
]);

const resultArtists = computed(() => {
  const pool = filterSourceId.value
    ? search.results.filter((s) => s.sourceId === filterSourceId.value)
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

watch(filterSourceId, () => {
  if (filterArtist.value && !resultArtists.value.includes(filterArtist.value)) {
    filterArtist.value = '';
  }
});

const filteredResults = computed(() =>
  search.results.filter((song) => {
    if (filterSourceId.value && song.sourceId !== filterSourceId.value) return false;
    if (filterArtist.value && song.artist !== filterArtist.value) return false;
    return true;
  }),
);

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
  if (Date.now() < loadMoreReadyAt) return;
  if (!search.hasMore || search.isLoadingMore || search.loading) return;
  void search.loadMore();
}

function setupLoadMoreObserver() {
  loadMoreObserver?.disconnect();
  loadMoreObserver = null;
  if (useVirtual.value || !search.hasMore) return;
  if (Date.now() < loadMoreReadyAt) return;
  if (!loadMoreSentinel.value || typeof IntersectionObserver === 'undefined') return;

  loadMoreObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) maybeLoadMore();
    },
    {
      root: null,
      rootMargin: '0px 0px 80px 0px',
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

function playTrack(track: Song) {
  playFromList(filteredResults.value, track, { autoSkipOnFail: false });
}

function backToDiscover() {
  search.error = '';
  search.keyword = '';
  search.results = [];
  search.sourceResults.clear();
  search.sourceHasMore.clear();
  search.hasMore = false;
  search.isLoadingMore = false;
  filterSourceId.value = '';
  filterArtist.value = '';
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
</style>
