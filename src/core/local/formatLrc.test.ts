import { describe, expect, it } from 'vitest';
import type { Song } from '../sources/types';
import { formatLrc } from './formatLrc';

const song: Song = {
  id: '1',
  title: '标题',
  artist: '歌手',
  album: '专辑',
  duration: 125,
  sourceId: 'test',
};

describe('formatLrc', () => {
  it('从解析行生成带译文的 LRC，并写入歌曲元信息', () => {
    const lrc = formatLrc(
      {
        text: '',
        lines: [
          { time: 65.5, text: '第一行', translation: 'first line' },
          { time: 66, text: '第二行' },
        ],
      },
      song,
    );

    expect(lrc).toContain('[ti:标题]');
    expect(lrc).toContain('[ar:歌手]');
    expect(lrc).toContain('[al:专辑]');
    expect(lrc).toContain('[length:125]');
    expect(lrc).toContain('[01:05.50]第一行');
    expect(lrc).toContain('[01:05.50]first line');
    expect(lrc).toContain('[01:06.00]第二行');
  });

  it('没有解析行时使用原始同步歌词并过滤旧元信息', () => {
    const lrc = formatLrc(
      { text: '[ti:旧标题]\n[00:01.00]你好\n[00:02.50]世界' },
      song,
    );

    expect(lrc).toContain('[ti:标题]');
    expect(lrc).not.toContain('[ti:旧标题]');
    expect(lrc).toContain('[00:01.00]你好');
    expect(lrc).toContain('[00:02.50]世界');
  });

  it('纯文本歌词原样保留', () => {
    const lrc = formatLrc({ text: '第一行\n第二行' }, song);

    expect(lrc).toContain('第一行\n第二行');
    expect(lrc).not.toContain('[00:00.00]');
  });
});
