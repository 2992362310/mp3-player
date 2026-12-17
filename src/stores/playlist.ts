import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { CustomSourceConfig, Song } from '../core/sources/types';
import { serializeSong, songKey } from '../core/song';
import storage from '../core/storage';

export interface UserPlaylist {
  id: string;
  name: string;
  songs: Song[];
  createdAt: number;
  updatedAt: number;
}

const BACKUP_EXTRA_KEYS = [
  'recentPlays',
  'listeningStats',
  'appTheme',
  'themeCustomize',
  'globalBackgroundUrl',
  'globalBackgroundOpacity',
  'agentConfig',
  'agentMessages',
  'customSources',
];

function createId(): string {
  return `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function safeGetPlaylists(): UserPlaylist[] {
  const val = storage.get<UserPlaylist[]>('userPlaylists', []);
  if (!Array.isArray(val)) return [];
  return val
    .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
    .map((p) => ({
      id: p.id,
      name: p.name,
      songs: Array.isArray(p.songs) ? p.songs : [],
      createdAt: p.createdAt || Date.now(),
      updatedAt: p.updatedAt || Date.now(),
    }));
}

export const usePlaylistStore = defineStore('playlist', () => {
  const playlists = ref<UserPlaylist[]>(safeGetPlaylists());
  const activePlaylistId = ref<string | null>(null);
  const addSongTarget = ref<Song | null>(null);

  const activePlaylist = computed(
    () => playlists.value.find((p) => p.id === activePlaylistId.value) || null,
  );

  const playlistCount = computed(() => playlists.value.length);

  function persist() {
    storage.set('userPlaylists', playlists.value);
  }

  function createPlaylist(name: string): UserPlaylist | null {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const now = Date.now();
    const playlist: UserPlaylist = {
      id: createId(),
      name: trimmed.slice(0, 40),
      songs: [],
      createdAt: now,
      updatedAt: now,
    };
    playlists.value.unshift(playlist);
    persist();
    return playlist;
  }

  function renamePlaylist(id: string, name: string) {
    const trimmed = name.trim().slice(0, 40);
    if (!trimmed) return;
    const target = playlists.value.find((p) => p.id === id);
    if (!target) return;
    target.name = trimmed;
    target.updatedAt = Date.now();
    persist();
  }

  function deletePlaylist(id: string) {
    playlists.value = playlists.value.filter((p) => p.id !== id);
    if (activePlaylistId.value === id) activePlaylistId.value = null;
    persist();
  }

  function openPlaylist(id: string | null) {
    activePlaylistId.value = id;
  }

  function addSongToPlaylist(playlistId: string, song: Song): boolean {
    const target = playlists.value.find((p) => p.id === playlistId);
    if (!target) return false;
    const key = songKey(song);
    if (target.songs.some((s) => songKey(s) === key)) return false;
    target.songs.push(serializeSong(song));
    target.updatedAt = Date.now();
    persist();
    return true;
  }

  function removeSongFromPlaylist(playlistId: string, song: Song) {
    const target = playlists.value.find((p) => p.id === playlistId);
    if (!target) return;
    const key = songKey(song);
    target.songs = target.songs.filter((s) => songKey(s) !== key);
    target.updatedAt = Date.now();
    persist();
  }

  function openAddToPlaylist(song: Song) {
    addSongTarget.value = serializeSong(song);
  }

  function closeAddToPlaylist() {
    addSongTarget.value = null;
  }

  /** 导出歌单、收藏及可选的其他本地数据为 JSON */
  function exportData(favorites: Song[], extras: Record<string, unknown> = {}): string {
    return JSON.stringify({
      app: 'tingge',
      version: 2,
      exportedAt: new Date().toISOString(),
      playlists: playlists.value,
      favorites,
      extras,
    }, null, 2);
  }

  /** 导入 JSON 备份（合并模式，不覆盖已有；收藏交由调用方合并） */
  function importData(json: string): {
    playlistsAdded: number;
    songsAdded: number;
    favorites: Song[];
    extras: Record<string, unknown>;
  } {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      throw new Error('文件格式不正确，请选择听歌导出的 JSON 文件');
    }

    const payload = parsed as {
      app?: string;
      playlists?: Array<Partial<UserPlaylist>>;
      favorites?: Song[];
      extras?: Record<string, unknown>;
    };

    if (payload?.app !== 'tingge') {
      throw new Error('不是听歌导出的数据文件');
    }

    let playlistsAdded = 0;
    let songsAdded = 0;

    for (const imported of payload.playlists ?? []) {
      if (!imported?.name || !Array.isArray(imported.songs)) continue;
      const existing = playlists.value.find((p) => p.name === imported.name);
      if (existing) {
        // 同名歌单：合并去重
        for (const song of imported.songs) {
          const key = songKey(song);
          if (!existing.songs.some((s) => songKey(s) === key)) {
            existing.songs.push(serializeSong(song));
            songsAdded++;
          }
        }
        existing.updatedAt = Date.now();
      } else {
        playlists.value.push({
          id: createId(),
          name: String(imported.name).slice(0, 40),
          songs: imported.songs.map((song) => serializeSong(song)),
          createdAt: imported.createdAt || Date.now(),
          updatedAt: Date.now(),
        });
        playlistsAdded++;
        songsAdded += imported.songs.length;
      }
    }

    persist();
    return {
      playlistsAdded,
      songsAdded,
      favorites: Array.isArray(payload.favorites) ? payload.favorites : [],
      extras: payload.extras && typeof payload.extras === 'object' ? payload.extras : {},
    };
  }

  /** 写回备份中的偏好与统计；API Key 始终保留本机当前值 */
  function restoreBackupExtras(extras?: Record<string, unknown>): number {
    if (!extras) return 0;
    let restored = 0;
    for (const key of BACKUP_EXTRA_KEYS) {
      if (!(key in extras)) continue;
      if (key === 'agentConfig') {
        const current = storage.get<Record<string, unknown>>('agentConfig', {});
        const incoming = extras[key];
        const incomingConfig = incoming && typeof incoming === 'object' && !Array.isArray(incoming)
          ? incoming as Record<string, unknown>
          : {};
        storage.set(key, {
          ...incomingConfig,
          apiKey: typeof current.apiKey === 'string' ? current.apiKey : '',
        });
      } else if (key === 'customSources') {
        const currentSources = storage.get<CustomSourceConfig[]>('customSources', []);
        const currentKeys = new Map(
          currentSources.map((source) => [source.id, source.apiKey || '']),
        );
        const incomingSources = Array.isArray(extras[key])
          ? extras[key] as CustomSourceConfig[]
          : [];
        storage.set(key, incomingSources.map((source) => ({
          ...source,
          apiKey: currentKeys.get(source.id) || '',
        })));
      } else {
        storage.set(key, extras[key]);
      }
      restored += 1;
    }
    return restored;
  }

  return {
    playlists,
    activePlaylistId,
    activePlaylist,
    playlistCount,
    addSongTarget,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    openPlaylist,
    addSongToPlaylist,
    removeSongFromPlaylist,
    openAddToPlaylist,
    closeAddToPlaylist,
    exportData,
    importData,
    restoreBackupExtras,
  };
});
