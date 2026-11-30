<template>
  <div
    v-if="desktopLyrics.mode === 'overlay' && player.currentSong"
    ref="panelEl"
    class="floating-lyrics"
    :style="panelStyle"
    role="dialog"
    aria-label="浮层歌词"
  >
    <header class="floating-lyrics-head" @pointerdown="startDrag">
      <div class="floating-lyrics-meta">
        <span class="floating-lyrics-title">{{ player.currentSong.title }}</span>
        <span class="floating-lyrics-artist">{{ player.currentSong.artist }}</span>
      </div>
      <div class="floating-lyrics-controls">
        <button type="button" title="上一首" aria-label="上一首" @click="playPrevious()">
          <SketchIcon name="prev" :size="15" />
        </button>
        <button type="button" title="播放/暂停" aria-label="播放或暂停" @click="player.togglePlay()">
          <SketchIcon
            :name="player.loading ? 'loading' : player.isPlaying ? 'pause' : 'play'"
            :size="15"
            :class="{ 'icon-spin': player.loading }"
          />
        </button>
        <button type="button" title="下一首" aria-label="下一首" @click="playNext()">
          <SketchIcon name="next" :size="15" />
        </button>
        <button type="button" title="关闭浮层歌词" aria-label="关闭浮层歌词" @click="desktopLyrics.close()">
          <SketchIcon name="x" :size="14" />
        </button>
      </div>
    </header>

    <div class="floating-lyrics-body">
      <div v-if="visibleLines.length === 0" class="floating-lyrics-empty">暂无歌词</div>
      <div
        v-for="item in visibleLines"
        :key="item.index"
        :class="['floating-lyrics-line', item.className]"
        @click="seekToLine(item.index)"
      >
        <span>{{ item.line.text }}</span>
        <span v-if="item.line.translation" class="floating-lyrics-translation">
          {{ item.line.translation }}
        </span>
      </div>
    </div>

    <footer class="floating-lyrics-foot">拖动标题栏移动 · 点击歌词跳转</footer>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { usePlayerStore } from '../stores/player';
import { useDesktopLyricsStore } from '../stores/desktopLyrics';
import { useAudio } from '../composables/useAudio';
import SketchIcon from './icons/SketchIcon.vue';

const player = usePlayerStore();
const desktopLyrics = useDesktopLyricsStore();
const { playNext, playPrevious, seekTo } = useAudio();

const panelEl = ref<HTMLElement | null>(null);
const position = ref({ x: 24, y: 96 });

const STORAGE_KEY = 'moyun_floating_lyrics_position';

try {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    position.value = { x: saved.x, y: saved.y };
  }
} catch {
  // 忽略损坏的本地数据
}

const panelStyle = computed(() => ({
  left: `${position.value.x}px`,
  top: `${position.value.y}px`,
}));

const visibleLines = computed(() => {
  const lines = player.lyric?.lines || [];
  if (!lines.length) return [];
  const current = Math.max(0, player.currentLyricIndex);
  const result: Array<{
    index: number;
    line: { text: string; translation?: string };
    className: string;
  }> = [];
  for (let offset = -1; offset <= 1; offset++) {
    const index = current + offset;
    if (index < 0 || index >= lines.length) continue;
    result.push({
      index,
      line: lines[index],
      className: offset === 0 ? 'is-current' : offset < 0 ? 'is-prev' : 'is-next',
    });
  }
  return result;
});

function seekToLine(index: number) {
  const line = player.lyric?.lines?.[index];
  if (line) seekTo(line.time);
}

let dragging = false;
let dragOffset = { x: 0, y: 0 };

function onDragMove(event: PointerEvent) {
  if (!dragging) return;
  const maxX = Math.max(0, window.innerWidth - (panelEl.value?.offsetWidth || 320) - 8);
  const maxY = Math.max(0, window.innerHeight - (panelEl.value?.offsetHeight || 180) - 8);
  position.value = {
    x: Math.min(maxX, Math.max(0, event.clientX - dragOffset.x)),
    y: Math.min(maxY, Math.max(0, event.clientY - dragOffset.y)),
  };
}

function stopDrag() {
  if (!dragging) return;
  dragging = false;
  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', stopDrag);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(position.value));
  } catch {
    // 存储不可用时仅本次会话有效
  }
}

function startDrag(event: PointerEvent) {
  if ((event.target as HTMLElement).closest('button')) return;
  dragging = true;
  dragOffset = {
    x: event.clientX - position.value.x,
    y: event.clientY - position.value.y,
  };
  window.addEventListener('pointermove', onDragMove);
  window.addEventListener('pointerup', stopDrag);
}

onBeforeUnmount(stopDrag);
</script>

<style scoped>
.floating-lyrics {
  position: fixed;
  z-index: 1900;
  width: min(380px, calc(100vw - 32px));
  padding: 8px 10px 6px;
  background: var(--surface-strong);
  color: var(--ink);
  border: 2px solid var(--border-strong);
  border-radius: var(--radius-popover);
  box-shadow: 5px 5px 0 var(--shadow-ink);
  backdrop-filter: blur(8px);
  font-family: var(--ui-font);
}

.floating-lyrics-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 6px;
  border-bottom: var(--stroke-style-decor, 1px dashed) var(--border);
  cursor: grab;
  user-select: none;
  touch-action: none;
}

.floating-lyrics-head:active { cursor: grabbing; }

.floating-lyrics-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  line-height: 1.3;
}

.floating-lyrics-title {
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.floating-lyrics-artist {
  font-size: 11px;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.floating-lyrics-controls {
  display: flex;
  gap: 4px;
  flex: none;
}

.floating-lyrics-controls button {
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1.5px solid var(--border-strong);
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--ink);
  cursor: pointer;
}

.floating-lyrics-controls button:hover { background: var(--accent-soft); }

.floating-lyrics-body {
  padding: 8px 2px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 62px;
  justify-content: center;
}

.floating-lyrics-empty {
  text-align: center;
  font-size: 13px;
  color: var(--faint);
}

.floating-lyrics-line {
  padding: 2px 8px;
  border-left: 3px solid transparent;
  border-radius: 3px 8px 3px 8px;
  font-family: var(--ui-display);
  font-size: 13px;
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: 0.5;
  cursor: pointer;
}

.floating-lyrics-line.is-current {
  font-size: 18px;
  font-weight: 700;
  opacity: 1;
  color: var(--accent);
  border-left-color: var(--accent);
  box-shadow: 3px 3px 0 var(--accent-soft);
}

.floating-lyrics-translation {
  display: block;
  font-size: 0.72em;
  opacity: 0.7;
}

.floating-lyrics-foot {
  font-size: 10px;
  color: var(--faint);
  text-align: right;
}
</style>
