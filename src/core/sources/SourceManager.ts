/**
 * 音源插件管理器
 * 管理和调度所有音乐源插件
 */

import type { ISourcePlugin, Song, SearchResult, Playlist, Lyric } from './types';
import gdMusicApi from '../../services/GDMusicApi';
import { fetchLrcLibLyric } from '../../services/LrcLibApi';
import { parseLrc } from '../local/parseLrc';
import { debug } from '../../utils/log';

type AudioQuality = 'low' | 'medium' | 'high' | 'lossless';
const QUALITY_FALLBACK: AudioQuality[] = ['high', 'medium', 'low'];

/** 保留前两档首选音质，并确保最终尝试 low；最多 3 档，避免打满限流 */
export function ensureQualityFallback(qualities: AudioQuality[]): AudioQuality[] {
  const unique = new Set<AudioQuality>([...qualities, ...QUALITY_FALLBACK]);
  const preferred = [...unique].filter((q) => q !== 'low').slice(0, 2);
  return [...preferred, 'low'];
}

class SourceManager {
  private sources: Map<string, ISourcePlugin> = new Map();
  private initialized = false;

  /** 注册音源插件 */
  register(source: ISourcePlugin): void {
    if (this.sources.has(source.id)) {
      console.warn(`[SourceManager] 音源 ${source.id} 已存在，将被覆盖`);
    }
    this.sources.set(source.id, source);
    debug(`[SourceManager] 注册音源: ${source.name} (${source.id})`);
  }

  /** 注销音源，供运行时删除/替换自定义音源使用 */
  unregister(sourceId: string): void {
    this.sources.delete(sourceId);
  }

  /** 获取所有已注册的音源 */
  getAllSources(): ISourcePlugin[] {
    return Array.from(this.sources.values());
  }

  /** 获取单个音源 */
  getSource(sourceId: string): ISourcePlugin | undefined {
    return this.sources.get(sourceId);
  }

  /** 搜索歌曲 - 单个音源 */
  async search(
    keyword: string,
    sourceId: string,
    options?: { page?: number; limit?: number; signal?: AbortSignal },
  ): Promise<SearchResult> {
    const source = this.sources.get(sourceId);
    if (!source) throw new Error(`音源 ${sourceId} 不存在`);

    // AbortError 与真实失败都上抛，由调用方决定降级或提示
    return await source.search({
      keyword,
      page: options?.page || 1,
      pageSize: options?.limit || 20,
      signal: options?.signal,
    });
  }

  /** 获取播放地址：从首选音质向下降级 */
  async getPlayUrl(
    song: Song,
    qualities: Array<'low' | 'medium' | 'high' | 'lossless'> = ['high', 'medium', 'low'],
  ): Promise<string | null> {
    const source = this.sources.get(song.sourceId);
    if (!source) throw new Error(`音源不可用：${song.sourceId}`);

    // 限流只约束走 GD 聚合 API 的音源（按插件标记判断）
    const usesGdApi = source.usesGdApi === true;
    if (usesGdApi) {
      const cooldown = gdMusicApi.getCooldownSeconds();
      if (cooldown > 0) {
        throw new Error(`请求频率超限，请约 ${cooldown} 秒后再试`);
      }
    }

    // 本地音源无音质档位，避免无意义的多次尝试/告警
    const qualityList = song.sourceId === 'local'
      ? (['high'] as const)
      : ensureQualityFallback(qualities);

    let lastError: unknown = new Error('无法获取播放地址');

    for (const quality of qualityList) {
      try {
        const playUrl = await source.getPlayUrl(song, quality);
        if (playUrl?.url) return playUrl.url;
        lastError = new Error(`无可用地址 (${quality})`);
      } catch (error) {
        lastError = error;
        const msg = error instanceof Error ? error.message : String(error ?? '');
        // 限流时立刻停，不要继续消耗配额
        if (msg.includes('请求频率超限')) break;
        console.warn(`[SourceManager] 音质 ${quality} 失败，尝试降级:`, error);
      }
    }

    console.error(`[SourceManager] 获取播放地址失败: ${song.title}`);
    throw lastError instanceof Error ? lastError : new Error('无法获取播放地址');
  }

  /** 获取歌词：音源自带歌词优先，拿不到时兜底查 LRCLIB 开放歌词库 */
  async getLyric(song: Song): Promise<Lyric | null> {
    const source = this.sources.get(song.sourceId);
    let lyric: Lyric | null = null;

    if (source?.getLyric) {
      try {
        lyric = await source.getLyric(song);
      } catch (error) {
        console.error(`[SourceManager] 获取歌词失败:`, error);
        lyric = null;
      }
    }

    const hasContent = Boolean(lyric && (lyric.text || lyric.lines?.length));
    if (hasContent) return lyric;

    // LRCLIB 兜底：无 Key 免费歌词库，所有音源（含本地音乐）都可受益
    try {
      const fallback = await fetchLrcLibLyric({
        track: song.title,
        artist: song.artist,
        album: song.album,
        duration: song.duration,
      });
      if (fallback?.text) {
        const lines = parseLrc(fallback.text);
        return {
          text: fallback.text,
          // 纯文本歌词没有时间轴时合成单行，保证面板能展示
          lines: lines.length > 0 ? lines : [{ time: 0, text: fallback.text }],
        };
      }
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        debug(`[SourceManager] LRCLIB 歌词兜底失败:`, error);
      }
    }
    return lyric;
  }

  /** 获取推荐内容 */
  async getRecommend(sourceId?: string) {
    if (sourceId) {
      const source = this.sources.get(sourceId);
      if (source?.getRecommend) return await source.getRecommend();
      return [];
    }

    const all: (Song | Playlist)[] = [];
    const promises = Array.from(this.sources.values()).map(async (source) => {
      if (source.getRecommend) {
        try {
          const list = await source.getRecommend();
          all.push(...(list.playlists || []), ...(list.songs || []));
        } catch (error) {
          console.error(`[SourceManager] 获取推荐失败 (${source.id}):`, error);
        }
      }
    });
    await Promise.all(promises);
    return all;
  }

  /** 初始化所有音源 */
  async init(): Promise<void> {
    if (this.initialized) return;

    const promises = Array.from(this.sources.values()).map(async (source) => {
      if (source.init) {
        try {
          await source.init();
        } catch (error) {
          console.error(`[SourceManager] 初始化失败 (${source.id}):`, error);
        }
      }
    });

    await Promise.all(promises);
    this.initialized = true;
    debug(`[SourceManager] 初始化完成，共 ${this.sources.size} 个音源`);
  }

  /** 销毁所有音源 */
  destroy(): void {
    this.sources.forEach((source) => {
      if (source.destroy) {
        try {
          source.destroy();
        } catch (error) {
          console.error(`[SourceManager] 销毁失败 (${source.id}):`, error);
        }
      }
    });
    this.sources.clear();
    this.initialized = false;
  }
}

export const sourceManager = new SourceManager();
export default sourceManager;
