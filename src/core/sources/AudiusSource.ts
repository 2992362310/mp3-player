/**
 * Audius 音源插件
 * 去中心化开放音乐协议：免 Key 即可搜索与播放整曲流，CORS 开放可直接浏览器调用
 * 文档: https://docs.audius.co/api
 *
 * - 发现节点：https://api.audius.co 返回健康节点列表，随机起点轮换容灾
 * - 播放：/v1/tracks/{id}/stream 返回 302 到内容节点，<audio> 元素自动跟随
 */

import type {
  ISourcePlugin,
  Song,
  PlayUrl,
  SearchResult,
  SearchParams,
} from './types';
import { isAbortError } from '../../services/GDMusicApi';

export const AUDIUS_SOURCE_ID = 'audius';
const APP_NAME = 'tingge-player';
const NODE_LIST_URL = 'https://api.audius.co';
const DEFAULT_HOST = 'https://discoveryprovider.audius.co';
/** Audius 单次搜索上限；分页按 page*pageSize 拉取后本地切片 */
const SEARCH_LIMIT_MAX = 100;

interface AudiusArtwork {
  '150x150'?: string;
  '480x480'?: string;
  '1000x1000'?: string;
}

interface AudiusTrack {
  id: string;
  title: string;
  duration?: number;
  genre?: string;
  is_streamable?: boolean;
  artwork?: AudiusArtwork;
  user?: { name?: string; handle?: string };
}

export class AudiusSource implements ISourcePlugin {
  id = AUDIUS_SOURCE_ID;
  name = 'Audius';
  icon = 'simple-icons:audius';
  color = '#CC0FE0';
  description = 'Audius 开放音乐协议：独立音乐人上传的整曲免费流播放';
  version = '1.0.0';
  author = 'Audius Foundation';
  enabled = true;
  priority = 50;

  features = {
    search: true,
    playUrl: true,
    lyric: false,
    recommend: false,
    ranking: false,
    playlistDetail: false,
    artistInfo: false,
    albumInfo: false,
    searchArtist: false,
    searchAlbum: false,
    searchPlaylist: false,
  };

  private hostsPromise: Promise<string[]> | null = null;

  /** 发现健康节点列表（只请求一次并缓存；失败回落默认节点） */
  private async resolveHosts(): Promise<string[]> {
    if (!this.hostsPromise) {
      this.hostsPromise = fetch(NODE_LIST_URL)
        .then((response) => {
          if (!response.ok) throw new Error(`Audius 节点列表请求失败 HTTP ${response.status}`);
          return response.json() as Promise<{ data?: string[] }>;
        })
        .then((data) => {
          const hosts = Array.isArray(data.data) ? data.data.filter(Boolean) : [];
          return hosts.length > 0 ? hosts : [DEFAULT_HOST];
        })
        .catch(() => [DEFAULT_HOST]);
    }
    return this.hostsPromise;
  }

  /** 带 app_name 的 GET 请求；节点随机起点轮换，失败尝试下一个 */
  private async request<T>(path: string, signal?: AbortSignal): Promise<T> {
    const hosts = await this.resolveHosts();
    const start = Math.floor(Math.random() * hosts.length);
    let lastError: unknown = new Error('Audius 请求失败');

    for (let i = 0; i < hosts.length; i++) {
      const host = hosts[(start + i) % hosts.length];
      const separator = path.includes('?') ? '&' : '?';
      try {
        const response = await fetch(`${host}${path}${separator}app_name=${APP_NAME}`, { signal });
        if (!response.ok) throw new Error(`Audius 返回 HTTP ${response.status}`);
        return (await response.json()) as T;
      } catch (e) {
        if (isAbortError(e)) throw e;
        lastError = e;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Audius 请求失败');
  }

  async search(params: SearchParams): Promise<SearchResult> {
    const keyword = params.keyword.trim();
    if (!keyword) return { songs: [], total: 0, hasMore: false };

    const page = params.page || 1;
    const pageSize = params.pageSize || 20;
    // Audius 搜索接口无 offset，用 page*pageSize 拉取后本地切片
    const fetchLimit = Math.min(SEARCH_LIMIT_MAX, page * pageSize);

    const data = await this.request<{ data?: AudiusTrack[] }>(
      `/v1/tracks/search?query=${encodeURIComponent(keyword)}&limit=${fetchLimit}`,
      params.signal,
    );

    const tracks = (data.data || []).filter((track) => track.is_streamable !== false);
    const start = (page - 1) * pageSize;
    const slice = tracks.slice(start, start + pageSize);

    return {
      songs: slice.map((track) => this.toSong(track)),
      total: tracks.length,
      hasMore: tracks.length >= fetchLimit && start + pageSize < tracks.length,
    };
  }

  async getPlayUrl(song: Song, _quality?: string): Promise<PlayUrl> {
    const hosts = await this.resolveHosts();
    // 播放地址交给 <audio>/Howler，302 跳转由浏览器自动跟随
    return {
      url: `${hosts[0]}/v1/tracks/${song.id}/stream?app_name=${APP_NAME}`,
      format: 'mp3',
      quality: 'high',
    };
  }

  private toSong(track: AudiusTrack): Song {
    return {
      id: track.id,
      title: track.title,
      artist: track.user?.name || track.user?.handle || '未知艺人',
      album: track.genre || undefined,
      duration: track.duration,
      cover: track.artwork?.['480x480'] || track.artwork?.['150x150'],
      sourceId: AUDIUS_SOURCE_ID,
      raw: { audiusId: track.id },
    };
  }
}

export default AudiusSource;
