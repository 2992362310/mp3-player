<template>
  <div class="app-shell flex flex-col overflow-hidden">
    <div
      v-if="ui.backgroundUrl"
      class="global-background"
      :style="{
        backgroundImage: `url(${JSON.stringify(ui.backgroundUrl)})`,
        opacity: ui.backgroundOpacity,
      }"
      aria-hidden="true"
    />
    <PwaInstallBanner :active-section="activeSection" />

    <div v-if="ui.showOnboarding" class="guide-backdrop" @click.self="ui.closeOnboarding()">
      <section class="guide-card">
        <h2>欢迎使用 MoYun</h2>
        <ol>
          <li>先在顶部输入歌曲名，按回车搜索。</li>
          <li>点击列表歌曲即可播放；点 + 可加入自建歌单。</li>
          <li>「我的」里可管理收藏和歌单；「本地」可导入本机音频离线听。</li>
          <li>设置里可看快捷键；手机浏览器可添加到主屏幕，像 App 一样使用。</li>
        </ol>
        <div class="guide-actions">
          <button class="btn-action" @click="ui.closeOnboarding()">我知道了</button>
        </div>
      </section>
    </div>

    <!-- 顶部导航栏 -->
    <header class="top-nav">
      <div class="nav-center">
        <SearchBar />
      </div>
      <div class="nav-right">
        <button
          class="nav-icon-btn"
          :title="isDarkTheme ? '切换到亮色主题' : '切换到暗色主题'"
          @click="toggleDarkMode"
        >
          <SketchIcon :name="isDarkTheme ? 'sun' : 'moon'" :size="20" />
        </button>
        <button
          v-for="section in sections"
          :key="section.id"
          :class="['nav-icon-btn', activeSection === section.id ? 'active' : '']"
          @click="activeSection = section.id"
          :title="section.label"
        >
          <SketchIcon :name="section.iconId" :size="20" />
        </button>
      </div>
    </header>

    <!-- 主体 -->
    <div class="flex flex-col flex-1 overflow-hidden">
      <main class="main-content">
        <div class="app-stage">
          <div class="app-stage-main">
            <DiscoverSection v-if="activeSection === 'discover'" />
            <LocalSection v-if="activeSection === 'local'" />
            <FavoritesSection v-if="activeSection === 'favorites'" />
            <SettingsSection v-if="activeSection === 'settings'" />
          </div>
          <LyricPanel />
        </div>
      </main>

      <!-- 底部控制器 -->
      <PlayerBar />

      <!-- 免责声明：低调展示，鼠标悬停可查看完整内容 -->
      <footer
        class="legal-footer"
        title="墨韵 MoYun 仅供个人学习与交流使用，非商业用途。音乐作品版权归原作者及版权方所有；本站音源来自第三方公开接口，不存储、不上传任何音频文件。请支持正版，如涉及侵权请联系移除。"
      >
        仅供学习交流 · 音乐版权归原作者所有 · 音源来自第三方公开接口 · 请支持正版
      </footer>
    </div>

    <StickerLayer />
    <DeskPet />
    <DesktopLyricsOverlay />
    <AddToPlaylistModal />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, computed, provide } from 'vue';
import { storeToRefs } from 'pinia';
import { useSearchStore } from './stores/search';
import { usePlayerStore } from './stores/player';
import { useUIStore } from './stores/ui';
import { useLocalStore } from './stores/local';
import { useKeyboard } from './composables/useKeyboard';
import { useMediaSession } from './composables/useMediaSession';
import { useWakeLock } from './composables/useWakeLock';
import { useAudio } from './composables/useAudio';
import SketchIcon from './components/icons/SketchIcon.vue';
import type { SketchIconName } from './components/icons/SketchIcon.vue';
import { THEME_PRESETS, type AppTheme } from './core/theme';

import SearchBar from './components/SearchBar.vue';
import PlayerBar from './components/PlayerBar.vue';
import LyricPanel from './components/LyricPanel.vue';
import AddToPlaylistModal from './components/AddToPlaylistModal.vue';
import PwaInstallBanner from './components/PwaInstallBanner.vue';
import DeskPet from './components/DeskPet.vue';
import StickerLayer from './components/StickerLayer.vue';
import DesktopLyricsOverlay from './components/DesktopLyricsOverlay.vue';
import DiscoverSection from './components/sections/DiscoverSection.vue';
import LocalSection from './components/sections/LocalSection.vue';
import FavoritesSection from './components/sections/FavoritesSection.vue';
import SettingsSection from './components/sections/SettingsSection.vue';

type SectionId = 'discover' | 'local' | 'favorites' | 'settings';

interface Section {
  id: SectionId;
  label: string;
  iconId: SketchIconName;
}

/* ========== 状态 ========== */
const search = useSearchStore();
const player = usePlayerStore();
const ui = useUIStore();
const local = useLocalStore();
const { keepScreenOn } = storeToRefs(ui);
const { isPlaying } = storeToRefs(player);
const { restoreLastSession } = useAudio();
const activeSection = ref<SectionId>('discover');

const sections = computed<Section[]>(() => [
  { id: 'discover', label: '发现音乐', iconId: 'music' },
  { id: 'local', label: '本地', iconId: 'folder' },
  { id: 'favorites', label: '我的', iconId: 'heart' },
  { id: 'settings', label: '设置', iconId: 'settings' },
]);

const keepAwakeActive = computed(() => isPlaying.value && keepScreenOn.value);

const DARK_THEMES: AppTheme[] = ['ink', 'matrix', 'cyberpunk'];
const isDarkTheme = computed(() => DARK_THEMES.includes(ui.theme));

function toggleDarkMode() {
  const presets = THEME_PRESETS;
  if (isDarkTheme.value) {
    const light = presets.find((p) => !DARK_THEMES.includes(p.id));
    if (light) ui.setTheme(light.id);
  } else {
    const dark = presets.find((p) => DARK_THEMES.includes(p.id));
    if (dark) ui.setTheme(dark.id);
  }
}

provide('goDiscover', () => {
  activeSection.value = 'discover';
});

/* ========== 初始化 ========== */
useKeyboard();
useMediaSession();
useWakeLock(keepAwakeActive);
search.loadSources();

onMounted(async () => {
  await local.load();
  await restoreLastSession();
});
</script>

<style scoped>
.guide-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2000;
  background: rgba(25, 25, 25, 0.42);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.guide-card {
  width: min(92vw, 520px);
  background: var(--surface-strong);
  border: var(--stroke-control);
  border-radius: var(--radius-popover);
  padding: 20px 20px 16px;
  color: var(--ink);
  box-shadow: 4px 4px 0 var(--shadow-ink);
  animation: modalIn 0.25s cubic-bezier(0.16, 1, 0.3, 1);
}

.guide-card h2 {
  margin: 0 0 12px;
  font-family: var(--ui-display);
  font-size: 22px;
  font-weight: 700;
}

.guide-card ol {
  margin: 0;
  padding-left: 20px;
  font-family: var(--ui-font);
  color: var(--ink-soft);
  line-height: 1.65;
  font-size: 14px;
}

.guide-actions {
  margin-top: 14px;
  display: flex;
  justify-content: flex-end;
}

.app-shell {
  position: relative;
  isolation: isolate;
  height: 100%;
  min-height: 100dvh;
  min-height: 100vh;
}

.global-background {
  position: fixed;
  inset: 0;
  z-index: -1;
  background-position: center;
  background-repeat: no-repeat;
  background-size: cover;
  pointer-events: none;
  transition: opacity 0.25s ease;
}

.app-stage {
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: row;
  overflow: hidden;
  min-height: 0;
  min-width: 0;
}

.app-stage-main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* 底部免责页脚：低调小字，尽量不干扰界面 */
.legal-footer {
  flex-shrink: 0;
  min-height: var(--legal-footer-h);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 12px;
  border-top: 1px var(--stroke-style-decor) color-mix(in srgb, var(--line-soft) 40%, transparent);
  color: var(--faint);
  opacity: 0.75;
  font-family: var(--ui-font);
  font-size: 10px;
  line-height: 1.3;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  user-select: none;
}
</style>
