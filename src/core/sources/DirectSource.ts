/**
 * listen1 直连音源插件
 *
 * 复用 listen1_chrome_extension provider 里写死的官方平台域名，
 * 通过 JSONP 绕过 CORS，纯前端直连、无需自建后端。
 *
 * 可用性与限制（2026-11 实测）：
 * - 酷狗：搜索 ✅ / 播放地址 ✅ / 歌词 ❌（需专属 Referer）
 * - QQ：搜索 ✅ / 播放地址 ✅（免费曲目，VIP 返回空）/ 歌词 ❌（需 y.qq.com Referer）
 * - 网易：搜索 ❌（风控 -462，要求绑定手机）—— 不接入
 *
 * 因此不实现 getLyric（歌词交给 GD 音源或本地歌词）。
 */

import type {
  ISourcePlugin,
  Song,
  PlayUrl,
  SearchResult,
  SearchParams,
} from './types';
import { jsonp } from '../../services/jsonp';
import {
  parseKugouSearch,
  parseKugouPlayUrl,
  parseQQSearch,
  parseQQPlayUrl,
  qqFilename,
  type Obj,
} from '../../services/directSources';
import { debug } from '../../utils/log';

type DirectPlatform = 'kugou' | 'qq';

/** listen1 直连音源配置 */
interface DirectSourceConfig {
  platform: DirectPlatform;
  name: string;
  description: string;
}

/** 酷狗搜索：songsearch.kugou.com/song_search_v2 */
const KUGOU_SEARCH = 'https://songsearch.kugou.com/song_search_v2';
/** 酷狗播放：m.kugou.com/app/i/getSongInfo.php */
const KUGOU_PLAY = 'https://m.kugou.com/app/i/getSongInfo.php';
/** QQ 音乐统一网关：u.y.qq.com/cgi-bin/musicu.fcg */
const QQ_GATEWAY = 'https://u.y.qq.com/cgi-bin/musicu.fcg';

export class DirectSource implements ISourcePlugin {
  id: string;
  name: string;
  icon = 'mdi:cloud-search-outline';
  color: string;
  description: string;
  version = '1.0.0';
  author = 'listen1 (直连)';
  /** 默认关闭，避免污染现有搜索；用户在设置里按需开启 */
  enabled = false;
  priority = 50;

  features = {
    search: true,
    playUrl: true,
    lyric: false,
    recommend: false,
    ranking: false,
    albumInfo: false,
  };

  private platform: DirectPlatform;

  constructor(config: DirectSourceConfig) {
    this.platform = config.platform;
    this.id = `${config.platform}-direct`;
    this.name = config.name;
    this.description = config.description;
    this.color = config.platform === 'kugou' ? '#2196F3' : '#31C27C';
  }

  async search(params: SearchParams): Promise<SearchResult> {
    const { keyword, page = 1, pageSize = 20, signal } = params;
    if (!keyword.trim()) return { songs: [], total: 0, hasMore: false };

    try {
      if (this.platform === 'kugou') {
        const url = new URL(KUGOU_SEARCH);
        url.searchParams.set('keyword', keyword);
        url.searchParams.set('page', String(page));
        url.searchParams.set('pagesize', String(pageSize));
        const data = await jsonp<Obj>(url.toString(), {
          callbackParam: 'callback',
          signal,
        });
        const { songs, total } = parseKugouSearch(data);
        return { songs, total, hasMore: songs.length >= pageSize };
      }

      const body = {
        req: {
          method: 'DoSearchForQQMusicDesktop',
          module: 'music.search.SearchCgiService',
          param: {
            grp: 1,
            num_per_page: pageSize,
            page_num: page,
            query: keyword,
            search_type: 0,
          },
        },
      };
      const data = await jsonp<Obj>(QQ_GATEWAY, {
        callbackParam: 'callback',
        signal,
        extraParams: { data: JSON.stringify(body) },
      });
      const { songs, total } = parseQQSearch(data);
      return { songs, total, hasMore: songs.length >= pageSize };
    } catch (error) {
      if ((error as { name?: string })?.name === 'AbortError') throw error;
      debug(`[${this.id}] 搜索失败:`, error);
      return { songs: [], total: 0, hasMore: false };
    }
  }

  async getPlayUrl(song: Song, quality?: string): Promise<PlayUrl> {
    if (this.platform === 'kugou') return this.getKugouPlayUrl(song);
    return this.getQQPlayUrl(song, quality);
  }

  private async getKugouPlayUrl(song: Song): Promise<PlayUrl> {
    const hash = String(song.raw?.FileHash || song.id || '');
    if (!hash) throw new Error('缺少酷狗文件 Hash');

    const url = new URL(KUGOU_PLAY);
    url.searchParams.set('cmd', 'playInfo');
    url.searchParams.set('hash', hash);

    const data = await jsonp<Obj>(url.toString(), {
      callbackParam: 'callback',
    });
    const playUrl = parseKugouPlayUrl(data);
    if (!playUrl) throw new Error('该曲目暂无可用播放地址（可能需要 VIP）');

    return {
      url: playUrl,
      quality: 'medium',
      format: 'mp3',
    };
  }

  private async getQQPlayUrl(song: Song, quality?: string): Promise<PlayUrl> {
    const mid = String(song.raw?.mid || song.id || '');
    if (!mid) throw new Error('缺少 QQ 音乐 songmid');

    const request = {
      req_1: {
        module: 'vkey.GetVkeyServer',
        method: 'CgiGetVkey',
        param: {
          filename: [qqFilename(mid, quality)],
          guid: '10000',
          songmid: [mid],
          songtype: [0],
          uin: '0',
          loginflag: 1,
          platform: '20',
        },
      },
      comm: { uin: '0', format: 'json', ct: 24, cv: 0 },
    };

    const data = await jsonp<Obj>(QQ_GATEWAY, {
      callbackParam: 'callback',
      extraParams: { data: JSON.stringify(request) },
    });
    const playUrl = parseQQPlayUrl(data);
    if (!playUrl) throw new Error('该曲目暂无可用播放地址（可能需要 VIP）');

    return {
      url: playUrl,
      quality: quality === 'low' ? 'low' : 'high',
      format: 'mp3',
    };
  }

  async init(): Promise<void> {
    debug(`[${this.id}] 直连音源已初始化`);
  }
}

/** 创建全部 listen1 直连音源 */
export function createDirectSources(): DirectSource[] {
  return [
    new DirectSource({
      platform: 'kugou',
      name: '酷狗（直连）',
      description: '通过酷狗官方接口直连，无需第三方 API；搜索与播放可用',
    }),
    new DirectSource({
      platform: 'qq',
      name: 'QQ音乐（直连）',
      description: '通过 QQ 音乐官方接口直连；免费曲目可播放，VIP 曲目会降级',
    }),
  ];
}
