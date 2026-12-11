import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CUSTOMIZE,
  THEME_IDS,
  THEME_PRESETS,
  defaultsForTheme,
  normalizeCustomize,
  normalizeTheme,
  surfaceAlphasForDepth,
} from './theme';

describe('theme helpers', () => {
  it('每套预设都能被 normalizeTheme 识别，且 ID 与预设一一对应', () => {
    for (const id of THEME_IDS) expect(normalizeTheme(id)).toBe(id);
    expect(new Set(THEME_PRESETS.map((p) => p.id))).toEqual(new Set(THEME_IDS));
    expect(normalizeTheme('不存在')).toBe('paper');
    expect(normalizeTheme(null)).toBe('paper');
  });

  it('normalizeCustomize 对非法枚举值回落到默认值', () => {
    expect(normalizeCustomize({ style: 'bad' as never, font: 'bad' as never })).toMatchObject({
      style: DEFAULT_CUSTOMIZE.style,
      font: DEFAULT_CUSTOMIZE.font,
    });
  });

  it('normalizeCustomize 把颜色深度限制在 0..100', () => {
    expect(normalizeCustomize({ colorDepth: 140 }).colorDepth).toBe(100);
    expect(normalizeCustomize({ colorDepth: -20 }).colorDepth).toBe(0);
    expect(normalizeCustomize({ colorDepth: 37.6 }).colorDepth).toBe(38);
    expect(normalizeCustomize({}).colorDepth).toBe(DEFAULT_CUSTOMIZE.colorDepth);
  });

  it('surfaceAlphasForDepth 在默认深度保持原有表面透明度', () => {
    expect(surfaceAlphasForDepth(DEFAULT_CUSTOMIZE.colorDepth)).toEqual({ surface: 44, strong: 74 });
    expect(surfaceAlphasForDepth(0)).toEqual({ surface: 11, strong: 47 });
    expect(surfaceAlphasForDepth(100)).toEqual({ surface: 71, strong: 97 });
  });

  it('defaultsForTheme 对每套主题都返回合法配置', () => {
    for (const id of THEME_IDS) {
      const result = defaultsForTheme(id);
      expect(normalizeCustomize(result)).toEqual(result);
    }
  });
});
