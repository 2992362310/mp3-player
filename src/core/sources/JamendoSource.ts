/**
 * Jamendo 音源插件
 * Creative Commons 授权独立音乐：搜索返回可直接播放的 mp3 直链
 * 文档: https://developer.jamendo.com/v3.0
 *
 * - 需要 client_id（developer.jamendo.com 免费申请，非商用 3.5 万次/月）
 * - 播放地址在搜索时就返回（raw.audio），播放时不消耗 API 配额
 */

import type {
  ISourcePlugin,
  Song,
  PlayUrl,
  SearchResult,
  SearchParams,
} from './types';
import storage from '../storage';
import { isAbortError } from '../../services/GDMusicApi';

export const JAMENDO_SOURCE_ID = 'jamendo';
const CLIENT_ID_KEY = 'jamendoClientId';
const BASE_URL = 'https://api.jamendo.com/v3.0';

/** 读取用户填写的 Jamendo client_id */
export function getJamendoClientId(): string {
  return storage.get<string>(CLIENT_ID_KEY, '').trim();
}

/** 保存 Jamendo client_id */
export function setJamendoClientId(clientId: string): void {
  storage.set(CLIENT_ID_KEY, clientId.trim());
}

function requireClientId(): string {
  const clientId = getJamendoClientId();
  if (!clientId) {
    throw new Error('Jamendo 需要先在设置中填写 client_id（developer.jamendo.com 免费申请）');
  }
  return clientId;
}

interface JamendoTrack {
  id: string;
  name: string;
  duration?: number;
  artist_name?: string;
  album_name?: string;
  album_image?: string;
  image?: string;
  audio?: string;
  license_ccurl?: string;
}

interface JamendoResponse {
  headers?: { status?: string; results_count?: number };
  results?: JamendoTrack[];
}

export class JamendoSource implements ISourcePlugin {
  id = JAMENDO_SOURCE_ID;
  name = 'Jamendo';
  icon = 'simple-icons:jamendo';
  color = '#4B9E5E';
  description = 'Creative Commons 授权独立音乐（需在设置中填写免费 client_id）';
  version = '1.0.0';
  author = 'Jamendo';
  /** 需要 client_id 才能用，默认关闭 */
  enabled = false;
  priority = 40;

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

  private async request(pathAndQuery: string, signal?: AbortSignal): Promise<JamendoResponse> {
    const clientId = requireClientId();
    const joiner = pathAndQuery.includes('?') ? '&' : '?';
    let response: Response;
    try {
      response = await fetch(
        `${BASE_URL}${pathAndQuery}${joiner}client_id=${encodeURIComponent(clientId)}&format=json`,
        { signal },
      );
    } catch (e) {
      if (isAbortError(e)) throw e;
      throw new Error(`连接 Jamendo 失败：${(e as Error).message || '未知错误'}`);
    }

    if (!response.ok) {
      throw new Error(`Jamendo 返回 HTTP ${response.status}`);
    }

    const data = (await response.json()) as JamendoResponse;
    if (data.headers?.status && data.headers.status !== 'success') {
      throw new Error(`Jamendo 请求失败（${data.headers.status}），请检查 client_id`);
    }
    return data;
  }

  async search(params: SearchParams): Promise<SearchResult> {
    const keyword = params.keyword.trim();
    if (!keyword) return { songs: [], total: 0, hasMore: false };

    const page = params.page || 1;
    const pageSize = params.pageSize || 20;
    const offset = (page - 1) * pageSize;

    const data = await this.request(
      `/tracks/?search=${encodeURIComponent(keyword)}&limit=${pageSize}&offset=${offset}&order=searchweight`,
      params.signal,
    );

    const tracks = data.results || [];
    const total = data.headers?.results_count ?? offset + tracks.length;

    return {
      songs: tracks.map((track) => this.toSong(track)),
      total,
      hasMore: offset + tracks.length < total,
    };
  }

  async getPlayUrl(song: Song): Promise<PlayUrl> {
    // 搜索时已拿到直链，播放不再消耗配额
    const audio = String(song.raw?.audio || '');
    if (audio) return { url: audio, format: 'mp3', quality: 'medium' };

    // raw 丢失（如恢复会话）时按 id 回查一次
    const data = await this.request(`/tracks/?id=${encodeURIComponent(String(song.id))}`);
    const track = data.results?.[0];
    if (!track?.audio) throw new Error('Jamendo 未返回可播放地址');
    return { url: track.audio, format: 'mp3', quality: 'medium' };
  }

  private toSong(track: JamendoTrack): Song {
    return {
      id: track.id,
      title: track.name,
      artist: track.artist_name || '未知艺人',
      album: track.album_name,
      duration: track.duration,
      cover: track.image || track.album_image,
      sourceId: JAMENDO_SOURCE_ID,
      raw: {
        audio: track.audio || '',
        license: track.license_ccurl || '',
      },
    };
  }
}

export default JamendoSource;
