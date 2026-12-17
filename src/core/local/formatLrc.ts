/** 将播放器歌词导出为标准 LRC 文本 */

import type { Lyric, Song } from '../sources/types';
import { parseLrc } from './parseLrc';

type SongMeta = Pick<Song, 'title' | 'artist'>
  & Partial<Pick<Song, 'album' | 'duration'>>;

function singleLine(value: string): string {
  return String(value || '').replace(/[\r\n]+/g, ' ').trim();
}

function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

function formatLrcTime(time: number): string {
  const totalCentiseconds = Math.max(0, Math.round(Number(time || 0) * 100));
  const minutes = Math.floor(totalCentiseconds / 6000);
  const seconds = Math.floor((totalCentiseconds % 6000) / 100);
  const centiseconds = totalCentiseconds % 100;
  return `${pad(minutes)}:${pad(seconds)}.${pad(centiseconds)}`;
}

function isMetaLine(line: string): boolean {
  return /^\[(?:ti|ar|al|length|by|offset):[^\]]*\]$/i.test(line.trim());
}

function plainLyricLines(text: string): string[] {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !isMetaLine(line));
}

export function formatLrc(lyric: Lyric, song: SongMeta): string {
  const meta = [
    `[ti:${singleLine(song.title)}]`,
    `[ar:${singleLine(song.artist)}]`,
    song.album ? `[al:${singleLine(song.album)}]` : '',
    song.duration ? `[length:${Math.max(0, Math.round(song.duration))}]` : '',
    '[by:听歌]',
  ].filter(Boolean);

  const lines = lyric.lines?.length
    ? lyric.lines
    : parseLrc(lyric.text, lyric.translation);

  let body: string[];
  if (lines.length) {
    body = lines.flatMap((line) => {
      const text = singleLine(line.text);
      if (!text) return [];
      const stamp = formatLrcTime(line.time);
      const translation = singleLine(line.translation || '');
      return translation && translation !== text
        ? [`[${stamp}]${text}`, `[${stamp}]${translation}`]
        : [`[${stamp}]${text}`];
    });
  } else {
    body = plainLyricLines(lyric.text);
    if (!body.length && lyric.translation) {
      body = plainLyricLines(lyric.translation);
    }
  }

  return `${[...meta, '', ...body].join('\n').trimEnd()}\n`;
}
