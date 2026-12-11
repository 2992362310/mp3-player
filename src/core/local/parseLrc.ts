/**
 * 统一的 LRC 解析
 * 支持一行多时间戳，可选传入翻译歌词（按时间匹配）
 */

export interface ParsedLrcLine {
  time: number;
  text: string;
  translation?: string;
}

const TIME_TAG = /\[(\d+):(\d+(?:\.\d+)?)\]/g;

function roundTime(time: number): number {
  return Math.floor(time * 100) / 100;
}

/** 解析单个 LRC 片段为 时间 -> 文本 映射（同一时间取首次出现的文本） */
function collectTimedText(
  lyric: string,
  into: Map<number, string>,
): void {
  for (const raw of lyric.split(/\r?\n/)) {
    const matches = [...raw.matchAll(TIME_TAG)];
    if (!matches.length) continue;
    const text = raw.replace(TIME_TAG, '').trim();
    if (!text) continue;
    for (const match of matches) {
      const time = roundTime(parseInt(match[1], 10) * 60 + parseFloat(match[2]));
      if (!into.has(time)) into.set(time, text);
    }
  }
}

export function parseLrc(lyric: string, translation?: string): ParsedLrcLine[] {
  if (!lyric) return [];

  const translations = new Map<number, string>();
  if (translation) collectTimedText(translation, translations);

  const lines: ParsedLrcLine[] = [];
  for (const raw of lyric.split(/\r?\n/)) {
    const matches = [...raw.matchAll(TIME_TAG)];
    if (!matches.length) continue;
    const text = raw.replace(TIME_TAG, '').trim();
    if (!text) continue;
    for (const match of matches) {
      const time = roundTime(parseInt(match[1], 10) * 60 + parseFloat(match[2]));
      lines.push({ time, text, translation: translations.get(time) });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}
