import { describe, expect, it } from 'vitest';
import type { AgentSkillContext } from '../core/ai/types';
import type { Song } from '../core/sources/types';
import { matchLocalSongs } from './useAgent';

function song(id: string, title: string, artist: string): Song {
  return { id, title, artist, sourceId: 'netease' };
}

function context(overrides: Partial<AgentSkillContext['player'] & AgentSkillContext['search']> = {}) {
  return {
    player: {
      currentSong: null,
      isPlaying: false,
      queue: [],
      favorites: [],
      recentPlays: [],
      setPlaying: () => {},
      toggleFavorite: () => {},
      ...overrides,
    },
    search: {
      keyword: '',
      sourceId: 'netease',
      results: [],
      filteredResults: [],
      markQueueFromSearch: () => {},
      ...overrides,
    },
  } as AgentSkillContext;
}

describe('matchLocalSongs 本地优先匹配', () => {
  const fav = song('1', '稻香', '周杰伦');
  const recent = song('2', '晴天', '周杰伦');

  it('本地命中时不依赖在线搜索结果', () => {
    const ctx = context({ favorites: [fav] });
    expect(matchLocalSongs('稻香', ctx)).toEqual([fav]);
  });

  it('支持「歌手 - 歌名」精确匹配与歌手名匹配', () => {
    const ctx = context({ recentPlays: [fav, recent] });
    expect(matchLocalSongs('周杰伦 - 晴天', ctx)).toEqual([recent]);
    expect(matchLocalSongs('周杰伦', ctx)).toEqual([fav, recent]);
  });

  it('精确匹配排在部分匹配前面', () => {
    const partial = song('3', '稻香 Remix', '其他人');
    const ctx = context({ queue: [partial], favorites: [fav] });
    expect(matchLocalSongs('稻香', ctx)).toEqual([fav, partial]);
  });

  it('去重：同一首歌在多个池子里只出现一次', () => {
    const ctx = context({ favorites: [fav], recentPlays: [fav] });
    expect(matchLocalSongs('稻香', ctx)).toEqual([fav]);
  });

  it('本地没有命中时返回空数组（由 skill 决定是否在线搜索）', () => {
    const ctx = context({ favorites: [fav] });
    expect(matchLocalSongs('夜曲', ctx)).toEqual([]);
    expect(matchLocalSongs('   ', ctx)).toEqual([]);
  });

  it('limit 限制返回数量', () => {
    const many = Array.from({ length: 15 }, (_, i) => song(`s${i}`, `稻香版${i}`, '歌手'));
    const ctx = context({ favorites: many });
    expect(matchLocalSongs('稻香', ctx)).toHaveLength(10);
  });
});
