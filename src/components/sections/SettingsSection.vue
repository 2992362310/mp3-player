<template>
  <div class="content-section">
    <div class="settings-body">
      <div class="content-area main-scroll settings-scroll">
        <section>
          <h2>音源设置</h2>
          <div class="sketch-card">
            <p class="setting-lead">选择默认音乐来源：</p>
            <div class="action-row">
              <button
                v-for="s in search.enabledSources"
                :key="s.id"
                @click="search.switchSource(s.id)"
                :class="['btn-action', search.currentSource === s.id ? 'btn-action-primary' : '']"
              >
                {{ s.name }}
              </button>
            </div>

            <p class="setting-lead spaced">启用音源：</p>
            <div class="source-list">
              <label
                v-for="s in search.sources"
                :key="`toggle-${s.id}`"
                class="source-item"
              >
                <span>{{ s.name }}</span>
                <input
                  class="source-toggle"
                  type="checkbox"
                  :checked="s.enabled"
                  @change="toggleSource(s.id, ($event.target as HTMLInputElement).checked)"
                />
              </label>
            </div>
            <p v-if="search.enabledSources.length === 0" class="setting-hint">请至少启用一个音源。</p>
            <p class="setting-hint">
              搜索与播放走 GD 聚合接口（5 分钟限 50 次），仅在你主动搜索或播放时请求。
            </p>
          </div>
        </section>

        <section class="settings-section">
          <h2>音质偏好</h2>
          <div class="sketch-card">
            <div class="action-row">
              <button
                v-for="q in qualities"
                :key="q.id"
                @click="player.setPreferredQuality(q.id)"
                :class="['btn-action', player.preferredQuality === q.id ? 'btn-action-primary' : '']"
              >
                {{ q.label }}
              </button>
            </div>
            <p class="setting-hint">默认高品质（320k），失败时会自动降级。</p>
          </div>
        </section>

        <section class="settings-section">
          <h2>主题与工具</h2>
          <div class="sketch-card">
            <div class="entry-grid">
              <button type="button" class="entry-card" @click="openModal('theme')">
                <span class="entry-title">主题设置器</span>
                <span class="entry-desc">底色、字体、边框、纹理与背景图</span>
              </button>
              <button type="button" class="entry-card" @click="openModal('shortcuts')">
                <span class="entry-title">快捷键</span>
                <span class="entry-desc">播放控制与音量的键盘快捷键</span>
              </button>
              <button type="button" class="entry-card" @click="openModal('data')">
                <span class="entry-title">数据维护</span>
                <span class="entry-desc">清空历史记录与重置提示</span>
              </button>
            </div>
          </div>
        </section>

        <section class="settings-section">
          <h2>AI 助手</h2>
          <div class="sketch-card">
            <p class="setting-lead">接入 OpenAI 兼容接口，填好即可在对话面板里控制播放：</p>
            <label class="agent-field">
              <span>接口地址</span>
              <input v-model="agentDraft.baseUrl" type="url" placeholder="https://api.openai.com/v1" />
            </label>
            <label class="agent-field">
              <span>API Key</span>
              <input v-model="agentDraft.apiKey" type="password" placeholder="sk-..." autocomplete="off" />
            </label>
            <label class="agent-field">
              <span>模型</span>
              <input v-model="agentDraft.model" type="text" placeholder="gpt-4o-mini" />
            </label>
            <div class="action-row">
              <button type="button" class="btn-action btn-action-primary" @click="saveAgentConfig">保存配置</button>
              <button type="button" class="btn-action" @click="ui.toggleAgentPanel()">打开对话</button>
            </div>
            <p class="setting-hint">密钥只保存在本机浏览器，请求直接发往你填写的地址。</p>
            <p v-if="agentSaved" class="data-toast" role="status">{{ agentSaved }}</p>
          </div>
        </section>

        <section class="settings-section">
          <h2>听歌统计</h2>
          <div class="sketch-card">
            <div class="stats-overview">
              <div class="stat-box">
                <span class="stat-value">{{ stats.totalPlays }}</span>
                <span class="stat-label">累计播放</span>
              </div>
              <div class="stat-box">
                <span class="stat-value">{{ stats.totalHours }}<small>h</small></span>
                <span class="stat-label">听歌时长</span>
              </div>
              <div class="stat-box">
                <span class="stat-value">{{ stats.uniqueSongs }}</span>
                <span class="stat-label">听过歌曲</span>
              </div>
              <div class="stat-box">
                <span class="stat-value">{{ stats.uniqueArtists }}</span>
                <span class="stat-label">涉及歌手</span>
              </div>
            </div>

            <div v-if="stats.weeklyChart.some(d => d.minutes > 0)" class="stats-chart">
              <p class="setting-lead spaced">近 7 天听歌（分钟）</p>
              <div class="weekly-bars">
                <div v-for="d in stats.weeklyChart" :key="d.day" class="weekly-bar-col">
                  <div class="weekly-bar-track">
                    <div
                      class="weekly-bar-fill"
                      :style="{ height: `${Math.min(100, (d.minutes / maxWeeklyMinutes) * 100)}%` }"
                    />
                  </div>
                  <span class="weekly-bar-label">{{ d.label }}</span>
                  <span class="weekly-bar-value">{{ d.minutes }}</span>
                </div>
              </div>
            </div>

            <div v-if="stats.topSongs.length > 0" class="stats-top">
              <p class="setting-lead spaced">最常听歌曲</p>
              <ol class="stats-list">
                <li v-for="s in stats.topSongs" :key="s.key">
                  <span class="stats-list-title">{{ s.title }}</span>
                  <span class="stats-list-count">{{ s.count }} 次</span>
                </li>
              </ol>
            </div>

            <div v-if="stats.topArtists.length > 0" class="stats-top">
              <p class="setting-lead spaced">最常听歌手</p>
              <ol class="stats-list">
                <li v-for="a in stats.topArtists" :key="a.name">
                  <span class="stats-list-title">{{ a.name }}</span>
                  <span class="stats-list-count">{{ a.count }} 次</span>
                </li>
              </ol>
            </div>

            <p v-if="stats.totalPlays === 0" class="setting-hint">还没有播放记录，听几首歌后这里就会有数据啦。</p>
          </div>
        </section>
      </div>
    </div>

    <!-- 弹窗：主题 / 快捷键 / 数据维护 -->
    <div v-if="activeModal" class="modal-backdrop" @click.self="closeModal">
      <section class="modal-card modal-enter" role="dialog" :aria-label="modalTitle">
        <header class="modal-header">
          <h3>{{ modalTitle }}</h3>
          <button type="button" class="modal-close" aria-label="关闭" @click="closeModal">×</button>
        </header>

        <div class="modal-content main-scroll">
          <ThemeCustomizer v-if="activeModal === 'theme'" />

          <template v-else-if="activeModal === 'shortcuts'">
            <ul class="shortcut-list">
              <li><kbd>Space</kbd> 播放 / 暂停</li>
              <li><kbd>←</kbd> / <kbd>→</kbd> 快退 / 快进 5 秒</li>
              <li><kbd>Shift</kbd> + <kbd>←</kbd> / <kbd>→</kbd> 上一首 / 下一首</li>
              <li><kbd>↑</kbd> / <kbd>↓</kbd> 音量加减</li>
              <li><kbd>M</kbd> 静音切换</li>
              <li><kbd>L</kbd> 打开 / 关闭歌词</li>
              <li><kbd>Esc</kbd> 关闭歌词</li>
            </ul>
            <p class="setting-hint">在输入框内时快捷键不会触发。</p>
          </template>

          <template v-else>
            <div class="action-row">
              <button class="btn-action" @click="clearSearchHistory">清空搜索历史</button>
              <button class="btn-action" @click="clearRecentPlays">清空最近播放</button>
              <button class="btn-action" @click="showOnboarding">重新查看新手引导</button>
              <button class="btn-action" @click="resetPwaPrompt">重新显示安装提示</button>
            </div>
            <p class="setting-hint">不会删除收藏与播放设置。清空操作立即生效。</p>
            <p v-if="dataToast" class="data-toast" role="status">{{ dataToast }}</p>
          </template>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import ThemeCustomizer from '../ThemeCustomizer.vue';
import { useSearchStore } from '../../stores/search';
import { usePlayerStore, type AudioQuality } from '../../stores/player';
import { useUIStore } from '../../stores/ui';
import { useStatsStore } from '../../stores/stats';
import { useAgentStore, type AgentConfig } from '../../stores/agent';
import { computed, ref, watch, onBeforeUnmount } from 'vue';

const search = useSearchStore();
const player = usePlayerStore();
const ui = useUIStore();
const stats = useStatsStore();
const agentStore = useAgentStore();
const agentDraft = ref<AgentConfig>({ ...agentStore.config });
const agentSaved = ref('');

type ModalId = 'theme' | 'shortcuts' | 'data' | '';
const activeModal = ref<ModalId>('');

const modalTitle = computed(() => {
  const titles: Record<Exclude<ModalId, ''>, string> = {
    theme: '主题设置器',
    shortcuts: '快捷键',
    data: '数据维护',
  };
  return activeModal.value ? titles[activeModal.value] : '';
});

function openModal(id: Exclude<ModalId, ''>) {
  activeModal.value = id;
  dataToast.value = '';
}

function closeModal() {
  activeModal.value = '';
}

function onEscKey(e: KeyboardEvent) {
  if (e.key === 'Escape') closeModal();
}

watch(activeModal, (value, prev) => {
  if (value && !prev) window.addEventListener('keydown', onEscKey);
  else if (!value && prev) window.removeEventListener('keydown', onEscKey);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onEscKey);
});

const maxWeeklyMinutes = computed(() =>
  Math.max(1, ...stats.weeklyChart.map((d) => d.minutes)),
);

const qualities: Array<{ id: AudioQuality; label: string }> = [
  { id: 'high', label: '高品质 320k' },
  { id: 'medium', label: '标准 192k' },
  { id: 'low', label: '流畅 128k' },
  { id: 'lossless', label: '无损优先' },
];

function toggleSource(sourceId: string, enabled: boolean) {
  const enabledCount = search.enabledSources.length;
  if (!enabled && enabledCount <= 1) return;
  search.setSourceEnabled(sourceId, enabled);
}

watch(
  () => agentStore.config,
  (config) => {
    agentDraft.value = { ...config };
  },
  { immediate: true },
);

function saveAgentConfig() {
  agentStore.patchConfig(agentDraft.value);
  agentSaved.value = '已保存';
  setTimeout(() => {
    if (agentSaved.value === '已保存') agentSaved.value = '';
  }, 1600);
}

/* ===== 数据维护 ===== */
const dataToast = ref('');
let dataToastTimer: ReturnType<typeof setTimeout> | null = null;

function flashData(msg: string) {
  dataToast.value = msg;
  if (dataToastTimer) clearTimeout(dataToastTimer);
  dataToastTimer = setTimeout(() => {
    dataToast.value = '';
    dataToastTimer = null;
  }, 2000);
}

function clearSearchHistory() {
  search.clearSearchHistory();
  flashData('已清空搜索历史');
}

function clearRecentPlays() {
  player.clearRecentPlays();
  flashData('已清空最近播放');
}

function showOnboarding() {
  closeModal();
  ui.openOnboarding();
}

function resetPwaPrompt() {
  // 横幅组件监听该事件：重置 storage 后会立即重新评估显示状态
  window.dispatchEvent(new Event('pwa-reset-prompt'));
  flashData('已重置，符合条件的设备会重新显示安装提示（部分浏览器需刷新页面）');
}
</script>

<style scoped>
.settings-body {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
}

.settings-scroll {
  padding-top: 10px;
}

.agent-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin: 10px 0;
  font-family: var(--ui-font);
  font-size: 13px;
  color: var(--ink-soft);
}
.agent-field input {
  width: 100%;
  padding: 8px 10px;
  border: var(--stroke-control);
  border-radius: 6px;
  background: var(--surface, transparent);
  color: var(--ink);
  font-family: var(--ui-font);
  font-size: 14px;
}

.source-list {
  display: grid;
  gap: 10px;
}

.source-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 14px;
  border: 1px var(--stroke-style-decor) var(--border);
  border-radius: var(--ui-radius-sm);
  font-family: var(--ui-font);
  color: var(--ink-soft);
  background: var(--surface);
  transition: border-color 0.2s ease;
}

.source-item:hover {
  border-color: var(--border-strong);
}

.source-toggle {
  -webkit-appearance: none;
  appearance: none;
  width: 20px;
  height: 20px;
  border: 2px var(--stroke-style-decor) var(--border-strong);
  border-radius: 6px;
  background: var(--surface-strong);
  position: relative;
  cursor: pointer;
  flex-shrink: 0;
  transition: all 0.2s ease;
}

.source-toggle:checked {
  background: var(--accent);
  border-color: var(--accent);
}

.source-toggle:checked::after {
  content: '✓';
  position: absolute;
  left: 3px;
  top: -2px;
  font-size: 13px;
  color: #fff;
  font-weight: 700;
}

.action-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 6px 0 12px;
}

/* ===== 主题与工具入口 ===== */
.entry-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.entry-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 12px 14px;
  text-align: left;
  font-family: var(--ui-font);
  background: var(--surface);
  border: 1px var(--stroke-style-decor) var(--border);
  border-radius: var(--radius-card);
  box-shadow: 2px 2px 0 var(--shadow-ink);
  cursor: pointer;
  transition: background 0.2s ease, border-color 0.2s ease, transform 0.2s ease;
}

.entry-card:hover {
  background: var(--hover);
  border-color: var(--accent);
  transform: translateY(-1px);
}

.entry-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink);
}

.entry-desc {
  font-size: 12px;
  color: var(--muted);
}

/* ===== 弹窗 ===== */
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2100;
  background: rgba(25, 25, 25, 0.42);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.modal-card {
  width: min(92vw, 460px);
  max-height: min(86vh, 720px);
  display: flex;
  flex-direction: column;
  background: var(--paper-bg);
  border: 2px var(--stroke-style-decor) var(--border);
  border-radius: var(--radius-popover);
  padding: 16px;
  color: var(--ink);
  box-shadow: 4px 4px 0 var(--shadow-ink);
}

.modal-enter {
  animation: modalIn 0.25s cubic-bezier(0.16, 1, 0.3, 1);
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  flex-shrink: 0;
}

.modal-header h3 {
  margin: 0;
  font-family: var(--ui-display);
  font-size: 20px;
}

.modal-close {
  border: none;
  background: none;
  font-size: 22px;
  cursor: pointer;
  color: var(--muted);
  line-height: 1;
  padding: 0 4px;
}

.modal-content {
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.data-toast {
  margin: 8px 0 0;
  color: var(--accent-green);
  font-family: var(--ui-font);
  font-size: 14px;
}

@keyframes modalIn {
  from {
    opacity: 0;
    transform: translateY(12px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.settings-scroll {
  -webkit-overflow-scrolling: touch;
}

.shortcut-list {
  margin: 0;
  padding-left: 0;
  list-style: none;
  display: grid;
  gap: 8px;
  font-family: var(--ui-font);
  color: var(--ink-soft);
  font-size: 14px;
}

.shortcut-list kbd {
  display: inline-block;
  min-width: 1.6em;
  padding: 2px 8px;
  margin-right: 2px;
  border: 2px var(--stroke-style-decor) var(--border-strong);
  border-radius: 6px;
  background: var(--surface-strong);
  font-family: var(--ui-font);
  font-size: 12px;
  font-weight: 600;
  text-align: center;
}

.setting-hint {
  margin-top: 10px;
  color: var(--muted);
  font-size: 13px;
  font-family: var(--ui-font);
}

/* ===== 听歌统计 ===== */
.stats-overview {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  margin-bottom: 8px;
}

.stat-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 12px 6px;
  border: 1px var(--stroke-style-decor) var(--border);
  border-radius: var(--radius-card);
  background: var(--surface);
  box-shadow: 2px 2px 0 var(--shadow-ink);
}

.stat-value {
  font-family: var(--ui-font);
  font-size: 22px;
  font-weight: 600;
  color: var(--accent);
  line-height: 1.1;
}

.stat-value small {
  font-size: 13px;
  font-weight: 400;
  color: var(--muted);
}

.stat-label {
  font-family: var(--ui-font);
  font-size: 11px;
  color: var(--muted);
}

.stats-chart {
  margin-top: 6px;
}

.weekly-bars {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  height: 100px;
  padding: 8px 4px 0;
}

.weekly-bar-col {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  height: 100%;
}

.weekly-bar-track {
  flex: 1;
  width: 100%;
  max-width: 32px;
  display: flex;
  align-items: flex-end;
  border-radius: 4px 4px 0 0;
  background: var(--bg-subtle);
  overflow: hidden;
}

.weekly-bar-fill {
  width: 100%;
  border-radius: 4px 4px 0 0;
  background: var(--accent);
  transition: height 0.3s ease;
  min-height: 2px;
}

.weekly-bar-label {
  font-family: var(--ui-font);
  font-size: 11px;
  color: var(--muted);
}

.weekly-bar-value {
  font-family: var(--ui-font);
  font-size: 10px;
  color: var(--faint);
}

.stats-top {
  margin-top: 4px;
}

.stats-list {
  margin: 4px 0 0;
  padding-left: 0;
  list-style: none;
  display: grid;
  gap: 4px;
}

.stats-list li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 5px 8px;
  border-radius: 6px;
  font-family: var(--ui-font);
  font-size: 13px;
  color: var(--ink-soft);
}

.stats-list li:nth-child(odd) {
  background: var(--bg-subtle);
}

.stats-list-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
  flex: 1;
}

.stats-list-count {
  color: var(--muted);
  font-size: 12px;
  flex-shrink: 0;
  margin-left: 8px;
}

@media (max-width: 768px) {
  .stats-overview {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 768px) {
  .source-item {
    font-size: 18px;
  }

  .action-row .btn-action {
    width: 100%;
  }

  .entry-grid {
    grid-template-columns: 1fr;
  }
}
</style>
