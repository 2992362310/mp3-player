import { defineStore } from 'pinia';
import { ref } from 'vue';
import storage from '../core/storage';
import {
  applyThemeToDocument,
  defaultsForTheme,
  normalizeCustomize,
  normalizeTheme,
  type AppTheme,
  type ThemeCustomize,
} from '../core/theme';

export type { AppTheme, ThemeCustomize } from '../core/theme';

export const useUIStore = defineStore('ui', () => {
  const showLyricPanel = ref(false);
  const showAgentPanel = ref(false);
  const theme = ref<AppTheme>(normalizeTheme(storage.get<string>('appTheme', 'paper')));
  const customize = ref<ThemeCustomize>(
    normalizeCustomize(storage.get<Partial<ThemeCustomize>>('themeCustomize', defaultsForTheme(theme.value))),
  );
  const guideDismissed = ref(storage.get<boolean>('guideDismissed', false));
  const showOnboarding = ref(!guideDismissed.value);
  const backgroundUrl = ref(storage.get<string>('globalBackgroundUrl', ''));
  const backgroundOpacity = ref(storage.get<number>('globalBackgroundOpacity', 0.28));

  applyThemeToDocument(theme.value, customize.value);

  function persistCustomize() {
    storage.set('themeCustomize', customize.value);
    applyThemeToDocument(theme.value, customize.value);
  }

  function toggleLyricPanel() {
    showLyricPanel.value = !showLyricPanel.value;
  }

  function closeLyricPanel() {
    showLyricPanel.value = false;
  }

  function toggleAgentPanel() {
    showAgentPanel.value = !showAgentPanel.value;
  }

  function openAgentPanel() {
    showAgentPanel.value = true;
  }

  function closeAgentPanel() {
    showAgentPanel.value = false;
  }

  function setTheme(nextTheme: AppTheme) {
    theme.value = nextTheme;
    storage.set('appTheme', nextTheme);
    // 切换预设时带上该预设的默认风格
    customize.value = defaultsForTheme(nextTheme);
    persistCustomize();
  }

  function patchCustomize(patch: Partial<ThemeCustomize>) {
    customize.value = normalizeCustomize({ ...customize.value, ...patch });
    persistCustomize();
  }

  function resetCustomize() {
    customize.value = defaultsForTheme(theme.value);
    persistCustomize();
  }

  function setBackgroundUrl(next: string) {
    backgroundUrl.value = next;
    storage.set('globalBackgroundUrl', next);
  }

  function setBackgroundOpacity(next: number) {
    backgroundOpacity.value = Math.max(0.08, Math.min(0.8, next));
    storage.set('globalBackgroundOpacity', backgroundOpacity.value);
  }

  function closeOnboarding() {
    showOnboarding.value = false;
    guideDismissed.value = true;
    storage.set('guideDismissed', true);
  }

  function openOnboarding() {
    showOnboarding.value = true;
  }

  return {
    showLyricPanel,
    showAgentPanel,
    theme,
    customize,
    showOnboarding,
    backgroundUrl,
    backgroundOpacity,
    toggleLyricPanel,
    closeLyricPanel,
    toggleAgentPanel,
    openAgentPanel,
    closeAgentPanel,
    setTheme,
    patchCustomize,
    resetCustomize,
    setBackgroundUrl,
    setBackgroundOpacity,
    closeOnboarding,
    openOnboarding,
  };
});
