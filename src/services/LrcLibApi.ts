/**
 * LRCLIB 开放歌词库
 * 无 Key、无账号、无配额限制：https://lrclib.net
 * 通过 track_name + artist_name（可选 album_name + duration 精确匹配）查询歌词
 */

export interface LrcLibResult {
  /** 带时间轴的 LRC 原文，可能为 null */
  syncedLyrics: string | null;
  /** 纯文本歌词，可能为 null */
  plainLyrics: string | null;
  instrumental: boolean;
}

export interface FetchedLyric {
  /** 歌词文本：优先带时间轴的 LRC，其次纯文本 */
  text: string;
  /** 是否带时间轴 */
  synced: boolean;
}

const BASE_URL = 'https://lrclib.net/api';

interface RawSearchResponse {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  instrumental?: boolean;
}

function pickLyric(data: RawSearchResponse | null | undefined): FetchedLyric | null {
  if (!data) return null;
  const synced = typeof data.syncedLyrics === 'string' ? data.syncedLyrics.trim() : '';
  const plain = typeof data.plainLyrics === 'string' ? data.plainLyrics.trim() : '';
  if (!synced && !plain) return null;
  return { text: synced || plain, synced: Boolean(synced) };
}

async function requestJson(
  url: string,
  signal?: AbortSignal,
): Promise<RawSearchResponse | null> {
  let response: Response;
  try {
    response = await fetch(url, { signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    return null;
  }
  if (!response.ok) return null;
  try {
    return (await response.json()) as RawSearchResponse;
  } catch {
    return null;
  }
}

/**
 * 查询歌词：
 * 1. /api/get 精确匹配（duration 容差约 ±2 秒）
 * 2. 失败时 /api/search 模糊匹配，取第一条有内容的记录
 */
export async function fetchLrcLibLyric(options: {
  track: string;
  artist: string;
  album?: string;
  duration?: number;
  signal?: AbortSignal;
}): Promise<FetchedLyric | null> {
  const track = options.track.trim();
  const artist = options.artist.trim();
  if (!track || !artist) return null;

  const params = new URLSearchParams({
    track_name: track,
    artist_name: artist,
  });
  if (options.album?.trim()) params.set('album_name', options.album.trim());
  if (options.duration && options.duration > 0) {
    params.set('duration', String(Math.round(options.duration)));
  }

  const exact = await requestJson(`${BASE_URL}/get?${params.toString()}`, options.signal);
  const exactHit = pickLyric(exact);
  if (exactHit) return exactHit;

  const fuzzyParams = new URLSearchParams({ q: `${track} ${artist}` });
  const response = await fetch(`${BASE_URL}/search?${fuzzyParams.toString()}`, {
    signal: options.signal,
  }).catch(() => null);
  if (!response?.ok) return null;
  try {
    const list = (await response.json()) as RawSearchResponse[];
    for (const item of Array.isArray(list) ? list : []) {
      const hit = pickLyric(item);
      if (hit) return hit;
    }
  } catch {
    return null;
  }
  return null;
}
