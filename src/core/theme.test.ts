import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CUSTOMIZE,
  THEME_IDS,
  THEME_PRESETS,
  defaultsForTheme,
  normalizeCustomize,
  normalizeTheme,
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

  it('defaultsForTheme 对每套主题都返回合法配置', () => {
    for (const id of THEME_IDS) {
      const result = defaultsForTheme(id);
      expect(normalizeCustomize(result)).toEqual(result);
    }
  });
});
