<template>
  <footer class="bottom-controller">
    <div class="controller-container">
      <div class="main-controls">
        <!-- 左侧：手绘控制按钮 -->
        <div class="left-controls">
          <button @click="playPrevious()" class="sketch-icon" title="上一首" :disabled="!player.currentSong">
            <SketchIcon name="prev" :size="20" :stroke-width="2.4" />
          </button>
          <button @click="player.togglePlay()" class="sketch-icon sketch-icon-play" title="播放/暂停" :disabled="!player.currentSong">
            <SketchIcon
              :name="player.loading ? 'loading' : player.isPlaying ? 'pause' : 'play'"
              :size="26"
              :stroke-width="player.loading ? 1.8 : 2.2"
              :class="{ 'icon-spin': player.loading }"
            />
          </button>
          <button @click="playNext()" class="sketch-icon" title="下一首" :disabled="!player.currentSong">
            <SketchIcon name="next" :size="20" :stroke-width="2.4" />
          </button>
        </div>

        <!-- 中间歌曲信息 -->
        <div class="center-controls">
          <div class="track-info">
            <div class="track-title-wrap">
              <div
                class="track-title"
                :class="{ marquee: shouldMarquee }"
              >
                {{ player.currentSong?.title || '' }}
              </div>
            </div>
            <div class="track-artist">{{ player.currentSong?.artist || '' }}</div>
          </div>
        </div>

        <!-- 右侧 -->
        <div class="right-controls">
          <div class="volume-controls">
            <button @click="player.toggleMute()" class="sketch-icon" title="音量">
              <SketchIcon
                :name="!player.muted && player.volume > 0 ? 'volume' : 'mute'"
                :size="17"
              />
            </button>
            <input type="range" class="volume-slider" min="0" max="1" step="0.01"
              :value="player.muted ? 0 : player.volume"
              @input="player.setVolume(($event.target as HTMLInputElement).valueAsNumber)" />
          </div>
          <button
            @click="player.currentSong && player.toggleFavorite(player.currentSong)"
            class="sketch-icon"
            :class="{ 'fav-on': player.currentSong && player.isFavorite(player.currentSong) }"
            :title="player.currentSong && player.isFavorite(player.currentSong) ? '取消喜欢' : '喜欢'"
            :aria-label="player.currentSong && player.isFavorite(player.currentSong) ? '取消喜欢' : '喜欢'"
            :disabled="!player.currentSong"
          >
            <SketchIcon
              name="heart"
              :size="17"
              :filled="!!(player.currentSong && player.isFavorite(player.currentSong))"
            />
          </button>
          <button
            @click="toggleLyricPanel"
            class="sketch-icon"
            :class="{ active: ui.showLyricPanel }"
            title="歌词 (L)"
            aria-label="歌词"
            :disabled="!player.currentSong"
          >
            <SketchIcon name="lyric" :size="17" />
          </button>
          <button @click="player.togglePlayMode()" class="sketch-icon" :title="player.playModeLabel" :aria-label="player.playModeLabel" :disabled="!player.currentSong">
            <SketchIcon :name="modeIcon" :size="17" />
          </button>
          <!-- 下载当前歌曲 -->
          <div class="popover-anchor">
            <button
              @click="toggleDownloadMenu"
              class="sketch-icon"
              :class="{ active: showDownloadMenu }"
              title="下载歌曲和歌词"
              aria-label="下载歌曲和歌词"
              :disabled="!player.currentSong"
            >
              <SketchIcon name="download" :size="17" />
            </button>
            <Teleport to="body">
              <div v-if="showDownloadMenu" class="popover-overlay" @click="showDownloadMenu = false" />
              <div v-if="showDownloadMenu" class="sleep-popover download-popover">
                <div class="sleep-popover-header">
                  <span>下载</span>
                  <button class="sleep-popover-close" @click="showDownloadMenu = false" aria-label="关闭下载菜单">
                    <SketchIcon name="x" :size="14" />
                  </button>
                </div>
                <button
                  type="button"
                  class="download-menu-item"
                  :disabled="player.downloadingAudio"
                  @click="downloadSong"
                >
                  {{ player.downloadingAudio ? '正在下载…' : '下载歌曲' }}
                </button>
                <button type="button" class="download-menu-item" @click="downloadLyric">
                  下载歌词 .lrc
                </button>
                <p class="download-hint">仅保存你有权保存的内容；部分音源受限时会在浏览器中打开链接，请用菜单另存为。</p>
              </div>
            </Teleport>
          </div>
          <!-- 睡眠定时 -->
          <div class="popover-anchor">
            <button
              @click="toggleSleepMenu"
              class="sketch-icon"
              :class="{ active: sleepTimer.active }"
              :title="sleepTimer.active ? `定时 ${sleepTimer.formattedRemaining}` : '睡眠定时'"
              :aria-label="sleepTimer.active ? `定时 ${sleepTimer.formattedRemaining}` : '睡眠定时'"
            >
              <SketchIcon name="clock" :size="17" />
            </button>
            <Teleport to="body">
              <div v-if="showSleepMenu" class="popover-overlay" @click="showSleepMenu = false" />
              <div v-if="showSleepMenu" class="sleep-popover">
                <div class="sleep-popover-header">
                  <span>睡眠定时</span>
                  <button class="sleep-popover-close" @click="showSleepMenu = false">
                    <SketchIcon name="x" :size="14" />
                  </button>
                </div>
                <div v-if="sleepTimer.active" class="sleep-active-info">
                  <span class="sleep-countdown">{{ sleepTimer.formattedRemaining }}</span>
                  <button class="btn-action btn-action-sm" @click="sleepTimer.stop(); showSleepMenu = false">取消</button>
                </div>
                <div v-else class="sleep-presets">
                  <button
                    v-for="opt in sleepTimer.presetOptions"
                    :key="opt.value"
                    class="sleep-preset-btn"
                    @click="startSleep(opt.value)"
                  >
                    {{ opt.label }}
                  </button>
                </div>
                <label class="sleep-fade-toggle">
                  <input type="checkbox" :checked="sleepTimer.fadeOut" @change="sleepTimer.setFadeOut(($event.target as HTMLInputElement).checked)" />
                  <span>到时渐弱音量</span>
                </label>
              </div>
            </Teleport>
          </div>
        </div>
      </div>

      <!-- 进度条 -->
      <div class="progress-section">
        <div class="progress-row">
          <span class="time">{{ player.formattedCurrentTime }}</span>
          <div
            ref="progressEl"
            class="progress-container"
            :class="{ dragging: isDragging }"
            role="slider"
            tabindex="0"
            aria-label="播放进度"
            :aria-valuemin="0"
            :aria-valuemax="Math.round(player.duration)"
            :aria-valuenow="Math.round(player.currentTime)"
            :aria-valuetext="player.formattedCurrentTime"
            @pointerdown="onPointerDown"
            @keydown="onProgressKeydown"
          >
            <div class="progress-bar" :style="{ width: `${displayProgress}%` }"></div>
          </div>
          <span class="time">{{ player.formattedDuration }}</span>
        </div>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="player.error || downloadNotice" class="player-toast" :role="player.error ? 'alert' : 'status'">
        <span class="player-toast-text">{{ player.error || downloadNotice }}</span>
        <button type="button" class="player-toast-close" @click="dismissToast" aria-label="关闭">×</button>
      </div>
    </Teleport>
  </footer>
</template>

<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import { usePlayerStore } from '../stores/player';
import { useUIStore } from '../stores/ui';
import { useSleepTimerStore } from '../stores/sleepTimer';
import { useAudio } from '../composables/useAudio';
import SketchIcon from './icons/SketchIcon.vue';
import type { SketchIconName } from './icons/SketchIcon.vue';

const player = usePlayerStore();
const ui = useUIStore();
const sleepTimer = useSleepTimerStore();
const { playNext, playPrevious, seekTo } = useAudio();

const progressEl = ref<HTMLElement | null>(null);
const isDragging = ref(false);
const dragProgress = ref(0);
const showSleepMenu = ref(false);
const showDownloadMenu = ref(false);
const downloadNotice = ref('');

const displayProgress = computed(() =>
  isDragging.value ? dragProgress.value : player.progress,
);

const shouldMarquee = computed(() => (player.currentSong?.title?.length || 0) > 12);

const modeIcon = computed<SketchIconName>(() => {
  const map: Record<string, SketchIconName> = {
    order: 'mode-order',
    random: 'mode-random',
    loop: 'mode-loop',
    single: 'mode-single',
  };
  return map[player.playMode] || 'mode-order';
});

// 睡眠定时：到时由 useAudio 处理暂停，这里只关菜单
watch(() => sleepTimer.active, (val) => {
  if (!val) showSleepMenu.value = false;
});

function startSleep(minutes: number) {
  sleepTimer.start(minutes);
  showSleepMenu.value = false;
}

let errorTimer: ReturnType<typeof setTimeout> | null = null;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

watch(
  () => player.error,
  (msg) => {
    if (errorTimer) clearTimeout(errorTimer);
    if (!msg) return;
    errorTimer = setTimeout(() => player.clearError(), 5000);
  },
);

watch(() => player.currentSong, () => {
  showDownloadMenu.value = false;
  showSleepMenu.value = false;
});

function toggleSleepMenu() {
  showSleepMenu.value = !showSleepMenu.value;
  if (showSleepMenu.value) showDownloadMenu.value = false;
}

function toggleDownloadMenu() {
  showDownloadMenu.value = !showDownloadMenu.value;
  if (showDownloadMenu.value) showSleepMenu.value = false;
}

function flashDownloadNotice(text: string) {
  downloadNotice.value = text;
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    downloadNotice.value = '';
    noticeTimer = null;
  }, 4000);
}

function dismissToast() {
  if (player.error) player.clearError();
  downloadNotice.value = '';
}

async function downloadSong() {
  if (!player.currentSong || player.downloadingAudio) return;
  showDownloadMenu.value = false;
  const outcome = await player.downloadCurrentSong();
  if (outcome === 'saved') flashDownloadNotice('歌曲已保存');
  else if (outcome === 'opened') {
    flashDownloadNotice('音源不允许直接读取，已打开链接，请在浏览器中另存为');
  }
}

function downloadLyric() {
  if (!player.currentSong) return;
  showDownloadMenu.value = false;
  if (player.downloadCurrentLyric()) flashDownloadNotice('歌词已保存为 .lrc');
}

function progressFromClientX(clientX: number): number {
  const el = progressEl.value;
  if (!el || !player.duration) return 0;
  const rect = el.getBoundingClientRect();
  const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  return pct * 100;
}

function seekFromClientX(clientX: number) {
  if (!player.currentSong || !player.duration) return;
  const pct = progressFromClientX(clientX) / 100;
  seekTo(pct * player.duration);
}

function onPointerDown(e: PointerEvent) {
  if (!player.currentSong || !player.duration) return;
  const el = progressEl.value;
  if (!el) return;

  isDragging.value = true;
  dragProgress.value = progressFromClientX(e.clientX);
  el.setPointerCapture(e.pointerId);

  const onMove = (ev: PointerEvent) => {
    dragProgress.value = progressFromClientX(ev.clientX);
  };
  const onUp = (ev: PointerEvent) => {
    seekFromClientX(ev.clientX);
    isDragging.value = false;
    el.releasePointerCapture(ev.pointerId);
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', onUp);
    el.removeEventListener('pointercancel', onUp);
  };

  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
}

function onProgressKeydown(e: KeyboardEvent) {
  if (!player.currentSong || !player.duration) return;
  const step = e.shiftKey ? 30 : 5;
  let target: number | null = null;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') target = Math.max(0, player.currentTime - step);
  else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') target = Math.min(player.duration, player.currentTime + step);
  else if (e.key === 'Home') target = 0;
  else if (e.key === 'End') target = player.duration;
  else return;
  e.preventDefault();
  seekTo(target);
}

function toggleLyricPanel() {
  ui.toggleLyricPanel();
}

onBeforeUnmount(() => {
  if (errorTimer) clearTimeout(errorTimer);
  if (noticeTimer) clearTimeout(noticeTimer);
});
</script>

<style scoped>
.player-toast {
  position: fixed;
  left: 50%;
  bottom: calc(var(--player-h) + env(safe-area-inset-bottom, 0px) + 8px);
  transform: translateX(-50%);
  z-index: 1600;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: min(92vw, 420px);
  padding: 10px 12px 10px 14px;
  border: var(--stroke-focus);
  border-radius: var(--radius-control);
  background: color-mix(in srgb, var(--paper-bg) 92%, var(--accent-soft));
  color: var(--accent);
  box-shadow: 3px 3px 0 var(--shadow-ink);
  font-family: var(--ui-font);
  font-size: 14px;
  line-height: 1.35;
  animation: toastIn 0.2s ease-out;
}

@media (max-width: 768px) {
  .player-toast {
    bottom: calc(var(--player-h) + 2px + 24px + env(safe-area-inset-bottom, 0px) + 8px);
  }
}

@media (max-width: 420px) {
  .player-toast {
    bottom: calc(var(--player-h) + 28px + env(safe-area-inset-bottom, 0px) + 8px);
  }
}

.player-toast-text {
  flex: 1;
  min-width: 0;
}

.player-toast-close {
  background: none;
  border: none;
  color: inherit;
  cursor: pointer;
  font-size: 18px;
  line-height: 1;
  padding: 0 2px;
  flex-shrink: 0;
}

@keyframes toastIn {
  from {
    opacity: 0;
    transform: translate(-50%, 8px);
  }
  to {
    opacity: 1;
    transform: translate(-50%, 0);
  }
}

.sketch-icon {
  color: var(--ink-soft);
  padding: 2px;
}

.sketch-icon.active {
  color: var(--accent);
}

.fav-on {
  color: var(--accent);
}

.icon-spin {
  animation: iconSpin 0.9s linear infinite;
}

@keyframes iconSpin {
  to { transform: rotate(360deg); }
}

/* ===== 睡眠定时弹出层 ===== */
.popover-anchor {
  position: relative;
  display: inline-flex;
}

.popover-overlay {
  position: fixed;
  inset: 0;
  z-index: 1500;
}

.sleep-popover {
  position: fixed;
  bottom: calc(var(--player-h) + 10px + env(safe-area-inset-bottom, 0px));
  right: 16px;
  z-index: 1510;
  width: 232px;
  border: var(--stroke-control);
  border-radius: var(--radius-popover);
  background: var(--surface-strong);
  box-shadow: 3px 3px 0 var(--shadow-ink);
  padding: 12px;
  animation: sleepPopIn 0.18s ease-out;
}

@keyframes sleepPopIn {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
}

.sleep-popover-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-family: var(--ui-font);
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
  margin-bottom: 10px;
}

.sleep-popover-close {
  background: none;
  border: none;
  color: var(--muted);
  cursor: pointer;
  padding: 2px;
  display: flex;
}

.sleep-presets {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.sleep-preset-btn {
  padding: 8px 6px;
  border: 1px var(--stroke-style-decor) var(--border);
  border-radius: var(--radius-control);
  background: var(--paper-bg);
  color: var(--ink-soft);
  font-family: var(--ui-font);
  font-size: 13px;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}

.sleep-preset-btn:hover {
  background: var(--hover);
  border-color: var(--accent);
}

.sleep-active-info {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 0;
}

.sleep-countdown {
  font-family: var(--ui-font);
  font-size: 22px;
  font-weight: 600;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}

.sleep-fade-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px var(--stroke-style-decor) var(--line-soft);
  font-family: var(--ui-font);
  font-size: 12px;
  color: var(--muted);
  cursor: pointer;
}

.btn-action-sm {
  padding: 4px 10px;
  font-size: 12px;
}

/* ===== 下载弹出层 ===== */
.download-popover {
  width: 224px;
}

.download-menu-item {
  width: 100%;
  margin-bottom: 6px;
  padding: 9px 10px;
  border: 1px var(--stroke-style-decor) var(--border);
  border-radius: var(--radius-control);
  background: var(--paper-bg);
  color: var(--ink-soft);
  font-family: var(--ui-font);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}

.download-menu-item:hover:not(:disabled) {
  background: var(--hover);
  border-color: var(--accent);
}

.download-menu-item:disabled {
  opacity: 0.6;
  cursor: wait;
}

.download-hint {
  margin: 8px 0 0;
  font-family: var(--ui-font);
  font-size: 11px;
  line-height: 1.5;
  color: var(--muted);
}
</style>
