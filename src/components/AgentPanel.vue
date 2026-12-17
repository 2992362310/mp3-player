<template>
  <div>
    <button
      v-if="!ui.showAgentPanel || minimized"
      type="button"
      class="agent-fab"
      :style="fabStyle"
      title="拖动调整位置，点击展开 AI 助手"
      @pointerdown="startFabDrag"
      @pointermove="onFabDrag"
      @pointerup="endFabDrag"
      @pointercancel="endFabDrag"
      @click="openPanel"
    >
      <SketchIcon name="sparkle" :size="22" />
      <span v-if="agent.busy" class="agent-fab-dot" />
    </button>

    <section
      v-else
      ref="panelEl"
      class="agent-float"
      :style="panelStyle"
      role="dialog"
      aria-label="AI 助手"
    >
      <header
        class="agent-header"
        @pointerdown="startDrag"
        @pointermove="onDrag"
        @pointerup="endDrag"
        @pointercancel="endDrag"
      >
        <span class="agent-title">
          <SketchIcon name="sparkle" :size="16" />
          AI 助手
        </span>
        <div class="agent-header-actions">
          <button
            type="button"
            class="agent-icon-btn"
            :title="view === 'chat' ? '模型设置' : '返回对话'"
            @pointerdown.stop
            @click="toggleView"
          >
            <SketchIcon :name="view === 'chat' ? 'settings' : 'prev'" :size="13" />
          </button>
          <button
            type="button"
            class="agent-icon-btn"
            title="最小化"
            @pointerdown.stop
            @click="minimized = true"
          >
            —
          </button>
          <button
            type="button"
            class="agent-icon-btn"
            title="清空对话"
            @pointerdown.stop
            @click="clear"
          >
            ↺
          </button>
          <button
            type="button"
            class="agent-icon-btn"
            title="关闭"
            @pointerdown.stop
            @click="ui.closeAgentPanel()"
          >
            <SketchIcon name="x" :size="14" />
          </button>
        </div>
      </header>

      <div v-if="view === 'chat' && !agent.configured" class="agent-setup">
        <p>还没有配置模型服务。填好接口地址、密钥和模型后就能对话了。</p>
        <button type="button" class="btn-action btn-action-primary" @click="view = 'settings'">去配置</button>
      </div>

      <div v-if="view === 'settings'" class="agent-settings main-scroll">
        <p class="agent-settings-title">模型服务</p>
        <label class="agent-field">
          <span>接口地址</span>
          <input v-model="settingsDraft.baseUrl" type="url" placeholder="https://api.openai.com/v1" />
        </label>
        <label class="agent-field">
          <span>API Key</span>
          <input v-model="settingsDraft.apiKey" type="password" placeholder="sk-..." autocomplete="off" />
        </label>
        <label class="agent-field">
          <span>模型</span>
          <input v-model="settingsDraft.model" type="text" placeholder="gpt-4o-mini" />
        </label>
        <p class="agent-settings-hint">密钥只保存在本机浏览器，请求直接发往你填写的地址。</p>
        <div class="agent-settings-actions">
          <button type="button" class="btn-action btn-action-primary" @click="saveSettings">保存</button>
          <button type="button" class="btn-action" @click="cancelSettings">取消</button>
        </div>
        <p v-if="settingsSaved" class="agent-settings-saved" role="status">{{ settingsSaved }}</p>
      </div>

      <div v-if="view === 'chat'" ref="listEl" class="agent-messages main-scroll" @scroll="onMessagesScroll">
        <div v-if="visibleMessages.length === 0 && agent.configured" class="agent-welcome">
          <div class="agent-welcome-mark"><SketchIcon name="sparkle" :size="28" /></div>
          <p class="agent-welcome-title">想听什么？跟我说说。</p>
          <div class="agent-suggestions">
            <button
              v-for="item in suggestions"
              :key="item"
              type="button"
              class="agent-suggestion"
              @click="sendSuggestion(item)"
            >
              {{ item }}
            </button>
          </div>
        </div>

        <template v-for="(message, index) in visibleMessages" :key="message.id ?? index">
          <div v-if="message.role === 'tool'" class="agent-tool">
            <details>
              <summary>{{ message.name ? `工具：${message.name}` : '工具结果' }}</summary>
              <pre>{{ toolDisplay(message) }}</pre>
            </details>
          </div>
          <div
            v-else-if="message.role !== 'assistant' || displayContent(message)"
            class="agent-bubble-row"
            :class="`agent-bubble-${message.role}`"
          >
            <span v-if="message.role === 'assistant'" class="agent-avatar">
              <SketchIcon name="sparkle" :size="14" />
            </span>
            <div class="agent-bubble">
              <span class="agent-role">{{ roleLabel(message.role) }}</span>
              <div class="agent-text">{{ displayContent(message) }}</div>
            </div>
          </div>
        </template>

        <div v-if="agent.pendingSearchConfirm" class="agent-search-confirm" role="alertdialog" aria-label="在线搜索确认">
          <p class="agent-search-confirm-title">
            <SketchIcon name="sparkle" :size="14" />
            {{ agent.pendingSearchConfirm.title || `需要在线搜索「${agent.pendingSearchConfirm.keyword}」` }}
          </p>
          <p class="agent-search-confirm-hint">
            {{ agent.pendingSearchConfirm.message || '本地没有匹配到歌曲。在线搜索会调用 GD 接口（有配额限制），允许吗？' }}
          </p>
          <div class="agent-search-confirm-actions">
            <button type="button" class="agent-search-confirm-btn primary" @click="agent.resolveSearchConfirm(true)">
              允许搜索
            </button>
            <button type="button" class="agent-search-confirm-btn" @click="agent.resolveSearchConfirm(false)">
              不搜索
            </button>
          </div>
        </div>

        <div v-if="agent.busy" class="agent-thinking">
          <span class="agent-dot" />
          <span class="agent-dot" />
          <span class="agent-dot" />
        </div>
      </div>

      <form v-if="view === 'chat'" class="agent-compose" @submit.prevent="submit">
        <input
          v-model="input"
          type="text"
          placeholder="说点什么…"
          maxlength="500"
          :disabled="!agent.configured || agent.busy"
        />
        <button type="submit" class="agent-send" :disabled="!canSend" title="发送">
          <SketchIcon name="next" :size="16" />
        </button>
        <button v-if="agent.busy" type="button" class="agent-stop" title="停止" @click="abort">■</button>
      </form>
      <p v-if="view === 'chat' && agent.error" class="agent-error" role="alert">{{ agent.error }}</p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import SketchIcon from './icons/SketchIcon.vue';
import { useUIStore } from '../stores/ui';
import { useAgentStore, type AgentConfig } from '../stores/agent';
import { useAgent } from '../composables/useAgent';
import storage from '../core/storage';
import type { AgentMessage } from '../core/ai/types';

interface Position {
  x: number;
  y: number;
}

const MARGIN = 12;
const DEFAULT_WIDTH = 380;
const DEFAULT_HEIGHT = 520;
const FAB_SIZE = 48;
const BOTTOM_GAP = 96;

const ui = useUIStore();
const agent = useAgentStore();
const { sendMessage, abort, clear } = useAgent();

const input = ref('');
const minimized = ref(false);
const panelEl = ref<HTMLElement | null>(null);
const listEl = ref<HTMLElement | null>(null);
const stickToBottom = ref(true);
const position = ref<Position | null>(storage.get<Position | null>('agentPanelPosition', null));
const fabPosition = ref<Position | null>(storage.get<Position | null>('agentFabPosition', null));
const view = ref<'chat' | 'settings'>('chat');
const settingsDraft = ref<AgentConfig>({ ...agent.config });
const settingsSaved = ref('');
let settingsSavedTimer: ReturnType<typeof setTimeout> | null = null;
const AUTO_SCROLL_THRESHOLD = 96;
let scrollFrame = 0;
let scrollPending = false;

const suggestions = ['播放周杰伦的歌', '搜一下稻香', '下一首'];

const FAB_DRAG_THRESHOLD = 6;
let fabDragging = false;
let fabMoved = false;
let fabStartX = 0;
let fabStartY = 0;
let fabOffsetX = 0;
let fabOffsetY = 0;

function openPanel() {
  if (fabMoved) {
    fabMoved = false;
    return;
  }
  minimized.value = false;
  stickToBottom.value = true;
  ui.openAgentPanel();
}

/** 系统提示只用于发给模型，不在对话里显示 */
const visibleMessages = computed(() => agent.messages.filter((m) => m.role !== 'system'));

const canSend = computed(
  () => Boolean(input.value.trim()) && agent.configured && !agent.busy,
);

function panelSize(): { width: number; height: number } {
  return {
    width: panelEl.value?.offsetWidth ?? Math.min(DEFAULT_WIDTH, window.innerWidth - MARGIN * 2),
    height: panelEl.value?.offsetHeight ?? Math.min(DEFAULT_HEIGHT, window.innerHeight - BOTTOM_GAP),
  };
}

function defaultPosition(): Position {
  const { width, height } = panelSize();
  return {
    x: Math.max(MARGIN, window.innerWidth - width - MARGIN - 8),
    y: Math.max(MARGIN, window.innerHeight - height - BOTTOM_GAP),
  };
}

function defaultFabPosition(): Position {
  return {
    x: Math.max(MARGIN, window.innerWidth - FAB_SIZE - MARGIN - 8),
    y: Math.max(MARGIN, window.innerHeight - FAB_SIZE - BOTTOM_GAP),
  };
}

const panelStyle = computed(() => {
  const point = position.value ?? defaultPosition();
  return { left: `${point.x}px`, top: `${point.y}px` };
});

const fabStyle = computed(() => {
  const point = fabPosition.value ?? defaultFabPosition();
  return { left: `${point.x}px`, top: `${point.y}px` };
});

function clampPosition(point: Position, width: number, height: number): Position {
  return {
    x: Math.max(MARGIN, Math.min(point.x, window.innerWidth - width - MARGIN)),
    y: Math.max(MARGIN, Math.min(point.y, window.innerHeight - height - MARGIN)),
  };
}

let dragging = false;
let dragOffsetX = 0;
let dragOffsetY = 0;

function startDrag(e: PointerEvent) {
  if ((e.target as HTMLElement).closest('button')) return;
  if (!panelEl.value) return;
  const rect = panelEl.value.getBoundingClientRect();
  dragging = true;
  dragOffsetX = e.clientX - rect.left;
  dragOffsetY = e.clientY - rect.top;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}

function onDrag(e: PointerEvent) {
  if (!dragging) return;
  const { width, height } = panelSize();
  position.value = clampPosition({
    x: e.clientX - dragOffsetX,
    y: e.clientY - dragOffsetY,
  }, width, height);
}

function endDrag() {
  if (!dragging) return;
  dragging = false;
  if (position.value) storage.set('agentPanelPosition', position.value);
}

function startFabDrag(e: PointerEvent) {
  if (e.button !== 0) return;
  fabDragging = true;
  fabMoved = false;
  fabStartX = e.clientX;
  fabStartY = e.clientY;
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
  fabOffsetX = e.clientX - rect.left;
  fabOffsetY = e.clientY - rect.top;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}

function onFabDrag(e: PointerEvent) {
  if (!fabDragging) return;
  const dx = e.clientX - fabStartX;
  const dy = e.clientY - fabStartY;
  if (!fabMoved && Math.hypot(dx, dy) < FAB_DRAG_THRESHOLD) return;
  fabMoved = true;
  fabPosition.value = clampPosition({
    x: e.clientX - fabOffsetX,
    y: e.clientY - fabOffsetY,
  }, FAB_SIZE, FAB_SIZE);
}

function endFabDrag(e: PointerEvent) {
  if (!fabDragging) return;
  fabDragging = false;
  const target = e.currentTarget as HTMLElement;
  if (target.hasPointerCapture(e.pointerId)) target.releasePointerCapture(e.pointerId);
  if (fabMoved && fabPosition.value) storage.set('agentFabPosition', fabPosition.value);
}

function onResize() {
  const { width, height } = panelSize();
  if (position.value) position.value = clampPosition(position.value, width, height);
  if (fabPosition.value) fabPosition.value = clampPosition(fabPosition.value, FAB_SIZE, FAB_SIZE);
}

onMounted(() => {
  if (!position.value) position.value = defaultPosition();
  if (!fabPosition.value) fabPosition.value = defaultFabPosition();
  window.addEventListener('resize', onResize);
  scrollToLatest();
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize);
  if (settingsSavedTimer) clearTimeout(settingsSavedTimer);
  if (scrollFrame) cancelAnimationFrame(scrollFrame);
});

function isNearBottom(): boolean {
  const el = listEl.value;
  if (!el) return true;
  return el.scrollHeight - el.scrollTop - el.clientHeight <= AUTO_SCROLL_THRESHOLD;
}

function onMessagesScroll() {
  stickToBottom.value = isNearBottom();
}

function scrollToLatest() {
  if (!stickToBottom.value || scrollPending) return;
  scrollPending = true;
  void nextTick(() => {
    scrollFrame = requestAnimationFrame(() => {
      scrollPending = false;
      scrollFrame = 0;
      const el = listEl.value;
      if (!el || !stickToBottom.value) return;
      el.scrollTop = el.scrollHeight;
    });
  });
}

watch(
  () => [agent.messages, agent.busy, view.value, minimized.value] as const,
  scrollToLatest,
  { deep: true },
);

function roleLabel(role: AgentMessage['role']): string {
  return role === 'user' ? '你' : role === 'assistant' ? '助手' : '系统';
}

function displayContent(message: AgentMessage): string {
  if (message.content) return message.content;
  if (message.tool_calls?.length) {
    return `调用工具：${message.tool_calls.map((call) => call.function.name).join('、')}`;
  }
  return '';
}

function toolText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function toolNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function toolObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function toolDisplay(message: AgentMessage): string {
  const content = message.content || '';
  let data: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(content);
    const object = toolObject(parsed);
    if (!object) return content;
    data = object;
  } catch {
    return content;
  }

  const type = toolText(data.type);
  const action = toolText(data.action);
  const items = Array.isArray(data.items) ? data.items : [];

  if (type === 'song_list') {
    const keyword = toolText(data.keyword);
    if (items.length === 0) return keyword ? `没有找到与「${keyword}」相关的歌曲` : '没有相关歌曲';
    const list = items
      .map((raw, index) => {
        const song = toolObject(raw) ?? {};
        const title = toolText(song.title);
        const artist = toolText(song.artist);
        const sourceId = toolText(song.sourceId);
        return `${index + 1}. ${title} - ${artist}${sourceId ? ` [${sourceId}]` : ''}`;
      })
      .join('\n');
    const total = toolNumber(data.total);
    const more = total !== undefined && total > items.length
      ? `\n共 ${total} 首，展示前 ${items.length} 首。`
      : '';
    return `${list}${more}`;
  }

  if (type === 'source_result') {
    if (action === 'list') {
      if (items.length === 0) return '还没有自定义音源';
      return items.map((raw) => {
        const source = toolObject(raw) ?? {};
        return `${toolText(source.name)}（${toolText(source.id)}，${source.enabled ? '启用' : '停用'}）`;
      }).join('\n');
    }
    const source = toolObject(data.source);
    const lines = [toolText(data.message)];
    if (source) {
      lines.push(`ID：${toolText(source.id)}`);
      lines.push(`接口：${toolText(source.searchUrl)}`);
      lines.push(`状态：${source.enabled ? '启用' : '停用'}`);
    }
    if (toolText(data.sample)) lines.push(`测试样例：${toolText(data.sample)}`);
    return lines.filter(Boolean).join('\n');
  }

  if (type === 'local_match') {
    return toolText(data.message) || `本地匹配到 ${toolNumber(data.count) ?? 0} 首歌曲`;
  }

  if (type === 'play_result') {
    const song = toolObject(data.song);
    if (data.ok && song) return `已播放：${toolText(song.title)} - ${toolText(song.artist)}`;
    return toolText(data.message) || '播放失败';
  }

  if (type === 'error') return toolText(data.message) || '工具执行失败';

  if (type === 'playlist_list') {
    if (items.length === 0) return '还没有创建歌单';
    return items.map((raw) => {
      const playlist = toolObject(raw) ?? {};
      return `${toolText(playlist.name)}（${toolNumber(playlist.count) ?? 0} 首）`;
    }).join('\n');
  }

  if (type === 'playlist_result') {
    if (!data.ok) return toolText(data.message) || '歌单操作失败';
    const action = toolText(data.action);
    if (action === 'create') return `已创建歌单「${toolText(data.name)}」`;
    if (action === 'add_current') return '已把当前歌曲加入歌单';
    if (action === 'play') return '已开始播放歌单';
    return '歌单操作已完成';
  }

  if (type === 'sleep_timer') {
    if (data.stopped) return '已关闭睡眠定时';
    const minutes = toolNumber(data.minutes);
    if (data.ok && minutes) return `已设置 ${minutes} 分钟后停止播放`;
    if (data.active) return `定时中，剩余 ${toolText(data.remaining)}`;
    return '当前没有睡眠定时';
  }

  if (type === 'stats') {
    return `累计播放 ${toolNumber(data.totalPlays) ?? 0} 首，约 ${toolNumber(data.totalHours) ?? 0} 小时；涉及 ${toolNumber(data.uniqueSongs) ?? 0} 首歌、${toolNumber(data.uniqueArtists) ?? 0} 位歌手。`;
  }

  if (type === 'lyrics') {
    if (items.length === 0) return '当前歌曲没有歌词';
    return items.map((raw) => {
      const line = toolObject(raw) ?? {};
      const translation = toolText(line.translation);
      return `${toolNumber(line.index) ?? ''}. ${toolText(line.text)}${translation ? ` / ${translation}` : ''}`;
    }).join('\n');
  }

  return content;
}

async function submit() {
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  await sendMessage(text);
}

function sendSuggestion(text: string) {
  input.value = '';
  void sendMessage(text);
}

function toggleView() {
  if (view.value === 'chat') {
    settingsDraft.value = { ...agent.config };
    settingsSaved.value = '';
    view.value = 'settings';
  } else {
    view.value = 'chat';
  }
}

function cancelSettings() {
  settingsDraft.value = { ...agent.config };
  view.value = 'chat';
}

function saveSettings() {
  agent.patchConfig(settingsDraft.value);
  settingsSaved.value = '已保存';
  if (settingsSavedTimer) clearTimeout(settingsSavedTimer);
  settingsSavedTimer = setTimeout(() => {
    settingsSaved.value = '';
    settingsSavedTimer = null;
  }, 1600);
}
</script>

<style scoped>
.agent-float {
  position: fixed;
  z-index: 1700;
  width: min(380px, calc(100vw - 24px));
  height: min(520px, calc(100vh - 120px));
  display: flex;
  flex-direction: column;
  background: var(--surface-strong);
  border: 2px solid var(--border-strong);
  border-radius: var(--radius-popover);
  box-shadow: 4px 4px 0 var(--shadow-ink);
  color: var(--ink);
  overflow: hidden;
  backdrop-filter: blur(6px);
}

.agent-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 12px;
  border-bottom: 1px dashed var(--border-strong);
  background: var(--bg-subtle, transparent);
  cursor: grab;
  user-select: none;
  touch-action: none;
}
.agent-header:active {
  cursor: grabbing;
}
.agent-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--ui-display);
  font-size: 14px;
  font-weight: 700;
  color: var(--accent);
}
.agent-header-actions {
  display: flex;
  gap: 6px;
}
.agent-icon-btn {
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px dashed var(--border);
  border-radius: 5px;
  background: transparent;
  color: var(--ink-soft);
  font-family: var(--ui-font);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}
.agent-icon-btn:hover {
  background: var(--accent-soft);
  color: var(--ink);
}

.agent-setup {
  margin: 12px;
  padding: 14px;
  border: 1px dashed var(--border-strong);
  border-radius: 8px;
  background: var(--bg-subtle, transparent);
  font-family: var(--ui-font);
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink-soft);
}
.agent-setup p {
  margin: 0 0 10px;
}

.agent-settings {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 14px;
  font-family: var(--ui-font);
}
.agent-settings-title {
  margin: 0 0 12px;
  font-family: var(--ui-display);
  font-size: 14px;
  font-weight: 700;
  color: var(--accent);
}
.agent-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin: 10px 0;
  font-size: 12px;
  color: var(--ink-soft);
}
.agent-field input {
  width: 100%;
  padding: 8px 10px;
  border: var(--stroke-control);
  border-radius: 6px;
  background: var(--surface);
  color: var(--ink);
  font-family: var(--ui-font);
  font-size: 13px;
}
.agent-settings-hint {
  margin: 12px 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--ink-soft);
}
.agent-settings-actions {
  display: flex;
  gap: 8px;
}
.agent-settings-saved {
  margin: 10px 0 0;
  color: var(--accent-green-strong);
  font-size: 12px;
}

.agent-messages {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-family: var(--ui-font);
}

.agent-bubble-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.agent-bubble-user {
  justify-content: flex-end;
}
.agent-bubble-assistant {
  justify-content: flex-start;
}
.agent-avatar {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px dashed var(--border-strong);
  border-radius: 50%;
  background: var(--bg-panel, transparent);
  color: var(--accent);
}
.agent-bubble {
  max-width: 82%;
  padding: 8px 11px;
  border: 1px dashed var(--border);
  border-radius: 12px;
}
.agent-bubble-user .agent-bubble {
  background: var(--accent-soft);
  border-color: var(--border-strong);
  border-radius: 12px 12px 4px 12px;
}
.agent-bubble-assistant .agent-bubble {
  background: var(--surface);
  border-radius: 12px 12px 12px 4px;
}
.agent-role {
  display: block;
  margin-bottom: 3px;
  color: var(--ink-soft);
  font-size: 10px;
  letter-spacing: 0.04em;
}
.agent-text {
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 13px;
  line-height: 1.6;
}

.agent-tool {
  align-self: center;
  max-width: 90%;
  color: var(--ink-soft);
  font-size: 11px;
}
.agent-tool summary {
  cursor: pointer;
  padding: 3px 9px;
  border: 1px dashed var(--border-soft);
  border-radius: 999px;
  background: var(--bg-subtle, transparent);
}
.agent-tool pre {
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 130px;
  overflow: auto;
  margin: 6px 0 0;
  padding: 8px;
  border: 1px dashed var(--border-soft);
  border-radius: 6px;
  font-family: var(--ui-font);
  font-size: 11px;
}

.agent-welcome {
  margin: auto 0;
  text-align: center;
  color: var(--ink-soft);
}
.agent-welcome-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  border: 2px dashed var(--border-strong);
  border-radius: 50%;
  color: var(--accent);
}
.agent-welcome-title {
  margin: 10px 0 14px;
  font-size: 14px;
}
.agent-suggestions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}
.agent-suggestion {
  padding: 5px 10px;
  border: 1px dashed var(--border-strong);
  border-radius: 999px;
  background: transparent;
  color: var(--ink);
  font-family: var(--ui-font);
  font-size: 12px;
  cursor: pointer;
}
.agent-suggestion:hover {
  background: var(--accent-soft);
}

.agent-search-confirm {
  align-self: stretch;
  border: 1.5px var(--stroke-style-decor) var(--border);
  border-radius: 10px;
  background: var(--surface);
  padding: 10px 12px;
  margin: 4px 0;
}

.agent-search-confirm-title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 4px;
  font-family: var(--ui-font);
  font-size: 14px;
  font-weight: bold;
  color: var(--ink);
}

.agent-search-confirm-hint {
  margin: 0 0 10px;
  font-family: var(--ui-font);
  font-size: 12px;
  color: var(--muted);
}

.agent-search-confirm-actions {
  display: flex;
  gap: 8px;
}

.agent-search-confirm-btn {
  flex: 1;
  padding: 6px 10px;
  border: 1.5px var(--stroke-style-decor) var(--border);
  border-radius: 8px;
  background: transparent;
  font-family: var(--ui-font);
  font-size: 13px;
  color: var(--ink);
  cursor: pointer;
}

.agent-search-confirm-btn:hover {
  background: var(--hover);
}

.agent-search-confirm-btn.primary {
  background: var(--ink);
  color: var(--paper-bg);
}

.agent-thinking {
  display: flex;
  align-self: flex-start;
  gap: 4px;
  padding: 8px 10px;
}
.agent-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ink-soft);
  animation: agentPulse 1s infinite ease-in-out;
}
.agent-dot:nth-child(2) {
  animation-delay: 0.15s;
}
.agent-dot:nth-child(3) {
  animation-delay: 0.3s;
}
@keyframes agentPulse {
  0%, 100% { opacity: 0.3; transform: translateY(0); }
  50% { opacity: 1; transform: translateY(-3px); }
}

.agent-compose {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-top: 1px dashed var(--border-strong);
}
.agent-compose input {
  flex: 1;
  min-width: 0;
  padding: 8px 10px;
  border: var(--stroke-control);
  border-radius: 6px;
  background: var(--surface);
  color: var(--ink);
  font-family: var(--ui-font);
  font-size: 13px;
}
.agent-send,
.agent-stop {
  width: 32px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px dashed var(--border-strong);
  border-radius: 6px;
  background: var(--accent-soft);
  color: var(--ink);
  font-size: 11px;
  cursor: pointer;
}
.agent-send:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.agent-error {
  margin: 0;
  padding: 0 12px 10px;
  color: #c0392b;
  font-size: 12px;
}

.agent-fab {
  position: fixed;
  z-index: 1700;
  width: 48px;
  height: 48px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 2px solid var(--border-strong);
  border-radius: 50%;
  background: var(--surface-strong);
  color: var(--accent);
  box-shadow: 3px 3px 0 var(--shadow-ink);
  cursor: grab;
  user-select: none;
  touch-action: none;
}
.agent-fab:active {
  cursor: grabbing;
}
.agent-fab-dot {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent-green);
}
</style>
