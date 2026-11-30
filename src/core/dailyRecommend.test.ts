import { describe, expect, it } from 'vitest';
import {
  buildDailyPlan,
  buildTastePool,
  dateKey,
  hashString,
  mulberry32,
  seededShuffle,
  type TasteProfile,
} from './dailyRecommend';

const HOT = ['周深', '毛不易', '周杰伦', '林俊杰', '陈奕迅', '五月天', '邓紫棋', '王菲'];
const day = new Date(2026, 10, 30, 9, 0, 0);

const profile: TasteProfile = {
  topArtists: ['周深', '毛不易', '周深', '   '],
  favoriteArtists: ['林俊杰', '周深'],
  recentArtists: ['陈奕迅'],
  searchKeywords: ['五月天', '毛不易'],
};

describe('dateKey', () => {
  it('补零输出 YYYY-MM-DD', () => {
    expect(dateKey(new Date(2026, 0, 2))).toBe('2026-01-02');
  });
});

describe('hashString / mulberry32', () => {
  it('相同输入得到相同种子与序列', () => {
    const a = mulberry32(hashString('2026-11-30:0'));
    const b = mulberry32(hashString('2026-11-30:0'));
    expect(Array.from({ length: 5 }, () => a())).toEqual(
      Array.from({ length: 5 }, () => b()),
    );
  });

  it('不同盐值产生不同序列', () => {
    const a = mulberry32(hashString('2026-11-30:0'));
    const b = mulberry32(hashString('2026-11-30:1'));
    expect(a()).not.toBe(b());
  });
});

describe('seededShuffle', () => {
  it('不修改原数组且结果确定', () => {
    const input = [1, 2, 3, 4, 5, 6];
    const one = seededShuffle(input, mulberry32(42));
    const two = seededShuffle(input, mulberry32(42));
    expect(input).toEqual([1, 2, 3, 4, 5, 6]);
    expect(one).toEqual(two);
    expect([...one].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('buildTastePool', () => {
  it('按权重去重合并，忽略空白', () => {
    expect(buildTastePool(profile)).toEqual([
      '周深', '毛不易', '林俊杰', '陈奕迅', '五月天',
    ]);
  });
});

describe('buildDailyPlan', () => {
  it('同一天同一口味结果稳定', () => {
    expect(buildDailyPlan(profile, HOT, 6, day)).toEqual(
      buildDailyPlan(profile, HOT, 6, day),
    );
  });

  it('换一天或换一批会改变关键词', () => {
    const today = buildDailyPlan(profile, HOT, 6, day);
    const tomorrow = buildDailyPlan(profile, HOT, 6, new Date(2026, 10, 31, 9));
    const nextBatch = buildDailyPlan(profile, HOT, 6, day, 1);
    expect(tomorrow.keywords).not.toEqual(today.keywords);
    expect(nextBatch.keywords).not.toEqual(today.keywords);
    expect(today.date).toBe('2026-11-30');
  });

  it('有口味时以口味词为主，并混入热门词探索', () => {
    const plan = buildDailyPlan(profile, HOT, 6, day);
    expect(plan.source).toBe('taste');
    const tasteSet = new Set(buildTastePool(profile));
    const fromTaste = plan.keywords.filter((k) => tasteSet.has(k));
    expect(fromTaste.length).toBeGreaterThanOrEqual(4);
    expect(plan.keywords.length).toBeLessThanOrEqual(6);
  });

  it('无口味时用热门词兜底', () => {
    const empty: TasteProfile = { topArtists: [], favoriteArtists: [], recentArtists: [], searchKeywords: [] };
    const plan = buildDailyPlan(empty, HOT, 6, day);
    expect(plan.source).toBe('hot');
    expect(plan.keywords.length).toBe(6);
    plan.keywords.forEach((k) => expect(HOT).toContain(k));
  });
});
