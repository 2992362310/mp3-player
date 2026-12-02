/** 主题预设与自定义配置 */

export type AppTheme = 'paper' | 'mint' | 'maruko';

export type UiStyle = 'sketch' | 'fresh' | 'minimal';
export type UiBorder = 'dashed' | 'solid';
export type UiPattern = 'grid' | 'dots' | 'wash' | 'none';
export type UiFont = 'hand' | 'kai' | 'sans' | 'mono';
export type UiRadius = 'sharp' | 'soft' | 'round';

export interface ThemeCustomize {
  style: UiStyle;
  border: UiBorder;
  pattern: UiPattern;
  font: UiFont;
  radius: UiRadius;
}

export const THEME_IDS: AppTheme[] = ['paper', 'mint', 'maruko'];

export const THEME_PRESETS: Array<{
  id: AppTheme;
  label: string;
  swatch: string;
  accent: string;
}> = [
  { id: 'paper', label: '素纸', swatch: '#faf7f0', accent: '#5b57d1' },
  { id: 'mint', label: '薄荷', swatch: '#eef6ee', accent: '#1f8a5c' },
  { id: 'maruko', label: '薄雾紫', swatch: '#f3effa', accent: '#8268c9' },
];

export const DEFAULT_CUSTOMIZE: ThemeCustomize = {
  style: 'sketch',
  border: 'dashed',
  pattern: 'grid',
  font: 'hand',
  radius: 'soft',
};

const STYLE_DEFAULTS: Record<AppTheme, Partial<ThemeCustomize>> = {
  paper: { style: 'sketch', border: 'dashed', pattern: 'grid', font: 'hand', radius: 'soft' },
  mint: { style: 'sketch', border: 'dashed', pattern: 'grid', font: 'hand', radius: 'soft' },
  maruko: { style: 'sketch', border: 'dashed', pattern: 'grid', font: 'hand', radius: 'soft' },
};

export function normalizeTheme(value: string | null | undefined): AppTheme {
  return THEME_IDS.includes(value as AppTheme) ? (value as AppTheme) : 'paper';
}

export function normalizeCustomize(raw: Partial<ThemeCustomize> | null | undefined): ThemeCustomize {
  const base = { ...DEFAULT_CUSTOMIZE, ...(raw || {}) };
  const styles: UiStyle[] = ['sketch', 'fresh', 'minimal'];
  const borders: UiBorder[] = ['dashed', 'solid'];
  const patterns: UiPattern[] = ['grid', 'dots', 'wash', 'none'];
  const fonts: UiFont[] = ['hand', 'kai', 'sans', 'mono'];
  const radii: UiRadius[] = ['sharp', 'soft', 'round'];

  return {
    style: styles.includes(base.style) ? base.style : DEFAULT_CUSTOMIZE.style,
    border: borders.includes(base.border) ? base.border : DEFAULT_CUSTOMIZE.border,
    pattern: patterns.includes(base.pattern) ? base.pattern : DEFAULT_CUSTOMIZE.pattern,
    font: fonts.includes(base.font) ? base.font : DEFAULT_CUSTOMIZE.font,
    radius: radii.includes(base.radius) ? base.radius : DEFAULT_CUSTOMIZE.radius,
  };
}

export function defaultsForTheme(theme: AppTheme): ThemeCustomize {
  return normalizeCustomize({ ...DEFAULT_CUSTOMIZE, ...STYLE_DEFAULTS[theme] });
}

export function applyThemeToDocument(theme: AppTheme, customize: ThemeCustomize) {
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.setAttribute('data-ui-style', customize.style);
  root.setAttribute('data-ui-border', customize.border);
  root.setAttribute('data-ui-pattern', customize.pattern);
  root.setAttribute('data-ui-font', customize.font);
  root.setAttribute('data-ui-radius', customize.radius);
}
