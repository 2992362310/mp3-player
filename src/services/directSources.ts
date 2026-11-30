/**
 * listen1 直连音源的响应解析（纯函数）
 *
 * 端点来自 listen1_chrome_extension 的 provider 源码：
 * - 酷狗搜索：songsearch.kugou.com/song_search_v2（JSONP）
 * - 酷狗播放：m.kugou.com/app/i/getSongInfo.php（JSONP，无需 Referer）
 * - QQ 搜索：u.y.qq.com/cgi-bin/musicu.fcg（JSONP）
 * - QQ 播放：u.y.qq.com/cgi-bin/musicu.fcg 的 vkey.GetVkeyServer（JSONP）
 *
 * 歌词接口需要 y.qq.com / kugou 专属 Referer，浏览器无法自定义，故不接入。
 */

import type { Song } from '../core/sources/types';

export type Obj = Record<string, unknown>;

function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return fallback;
}

function asObj(value: unknown): Obj {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Obj)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** 从 JSONP 响应里提取 callback(...) 内部的 JSON 文本 */
export function unwrapJsonp(text: string): string {
  const trimmed = text.trim();
  const open = trimmed.indexOf('(');
  const close = trimmed.lastIndexOf(')');
  if (open !== -1 && close > open) return trimmed.slice(open + 1, close);
  return trimmed;
}

/* ---------------- 酷狗 ---------------- */

export interface KugouSearchItem extends Obj {
  FileHash?: string;
  SongName?: string;
  SingerName?: string;
  AlbumName?: string;
  Duration?: number;
  ExtName?: string;
}

export interface KugouSearchData {
  lists?: KugouSearchItem[];
  total?: number;
}

export function parseKugouSearch(data: Obj): { songs: Song[]; total: number } {
  const payload = asObj(data.data);
  const lists = asArray(payload.lists) as KugouSearchItem[];
  const songs = lists
    .filter((item) => Boolean(item?.FileHash))
    .map((item) => ({
      id: asString(item.FileHash),
      title: asString(item.SongName, '未知歌曲'),
      artist: asString(item.SingerName, '未知歌手'),
      album: asString(item.AlbumName),
      duration: Number(item.Duration) || 0,
      sourceId: 'kugou-direct',
      raw: { ...item },
    }));
  return { songs, total: Number(payload.total) || songs.length };
}

/** 酷狗播放地址响应：status=1 且 errcode=0 时 url 为真实音频地址 */
export function parseKugouPlayUrl(data: Obj): string {
  if (Number(data.status) !== 1 || Number(data.errcode) !== 0) return '';
  return asString(data.url);
}

/* ---------------- QQ 音乐 ---------------- */

interface QQSinger extends Obj {
  name?: string;
}

interface QQSearchItem extends Obj {
  mid?: string;
  name?: string;
  title?: string;
  singer?: QQSinger[];
  album?: Obj & { name?: string; title?: string };
  interval?: number;
  pay?: Obj & { pay_play?: number };
}

/** 解析 QQ musicu.fcg 的 DoSearchForQQMusicDesktop 响应 */
export function parseQQSearch(data: Obj): { songs: Song[]; total: number } {
  const req = asObj(data.req);
  const body = asObj(asObj(req.data).body);
  const songBlock = asObj(body.song);
  const list = asArray(songBlock.list) as QQSearchItem[];

  const songs = list
    .filter((item) => Boolean(item?.mid))
    .map((item) => {
      const singers = asArray(item.singer) as QQSinger[];
      const artist = singers
        .map((s) => asString(s?.name).trim())
        .filter(Boolean)
        .join(', ');
      const album = asObj(item.album);
      return {
        id: asString(item.mid),
        title: asString(item.name || item.title, '未知歌曲'),
        artist: artist || '未知歌手',
        album: asString(album.name || album.title),
        duration: Number(item.interval) || 0,
        sourceId: 'qq-direct',
        raw: { ...item },
      };
    });

  return { songs, total: songs.length };
}

/**
 * 解析 QQ vkey.GetVkeyServer 响应。
 * purl 为相对路径，需与 sip 里的 CDN 域名拼接；VIP/下架曲目 result≠0。
 */
export function parseQQPlayUrl(data: Obj): string {
  const midurlinfo = asArray(data.midurlinfo) as Obj[];
  const first = midurlinfo[0];
  if (!first) return '';
  if (Number(first.result) !== 0) return '';

  const purl = asString(first.purl);
  if (!purl) return '';

  // purl 已含协议时直接返回
  if (/^https?:\/\//i.test(purl)) return purl;

  const sips = asArray(data.sip).map((s) => asString(s)).filter(Boolean);
  const host = sips.find((s) => s.startsWith('https://')) || sips[0];
  return host ? `${host.replace(/\/$/, '')}/${purl.replace(/^\//, '')}` : '';
}

/** 根据音质生成 QQ 的 filename（128/320 对应 M500/M800） */
export function qqFilename(mid: string, quality?: string): string {
  const prefix = quality === 'low' ? 'M500' : 'M800';
  return `${prefix}${mid}${mid}.mp3`;
}
