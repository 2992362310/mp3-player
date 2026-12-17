import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import { useSearchStore } from './stores/search';
import { debug } from './utils/log';
import './assets/styles/main.css';

import { sourceManager } from './core/sources/SourceManager';
import { createGDMusicSources } from './core/sources/GDMusicSource';
import { LocalSource } from './core/sources/LocalSource';
import { AudiusSource } from './core/sources/AudiusSource';
import { JamendoSource } from './core/sources/JamendoSource';
import { registerSW } from 'virtual:pwa-register';

const app = createApp(App);

app.use(createPinia());

// 注册音源插件：GD Music 聚合 + 开源音源（Audius / Jamendo）+ 本地音乐
createGDMusicSources().forEach((source) => sourceManager.register(source));
sourceManager.register(new AudiusSource());
sourceManager.register(new JamendoSource());
sourceManager.register(new LocalSource());
useSearchStore().registerAllCustomSources();

sourceManager.init().then(() => {
  debug('[Main] 音源管理器初始化完成');
});

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    window.dispatchEvent(new Event('pwa-update-available'));
  },
  onRegistered() {
    debug('[PWA] Service worker registered');
  },
});

window.addEventListener('pwa-apply-update', () => {
  // prompt 模式下仅 skipWaiting 不保证旧页面收到 controllerchange；
  // 显式兜底刷新，确保点击更新后一定加载新版本。
  void updateSW(true).finally(() => {
    window.setTimeout(() => window.location.reload(), 300);
  });
});

window.addEventListener('load', () => {
  window.setInterval(() => {
    if (!navigator.onLine) return;
    void navigator.serviceWorker?.getRegistration().then((registration) => registration?.update());
  }, 60 * 60 * 1000);
});

app.mount('#app');
