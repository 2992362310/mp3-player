/**
 * Agent composable：组装模型客户端、skill 注册表与播放器状态。
 * 后续新增 skill 调用 registerAgentSkill() 即可，无需改动主流程。
 */

import { useAgentStore } from '../stores/agent';
import { usePlayerStore } from '../stores/player';
import { useSearchStore } from '../stores/search';
import { useUIStore } from '../stores/ui';
import { useAudio } from './useAudio';
import { SkillRegistry } from '../core/ai/SkillRegistry';
import { Agent } from '../core/ai/Agent';
import type { AgentMessage, AgentSkill, AgentSkillContext } from '../core/ai/types';
import {
  THEME_IDS,
  THEME_PRESETS,
  type AppTheme,
  type ThemeCustomize,
  type UiBorder,
  type UiFont,
  type UiPattern,
  type UiRadius,
  type UiStyle,
} from '../core/theme';
import { OpenAICompatClient } from '../services/OpenAICompatClient';

let controller: AbortController | null = null;

const skillRegistry = new SkillRegistry();

/** 外部扩展入口：把新 skill 注册进来即可被模型调用 */
export function registerAgentSkill(skill: AgentSkill): void {
  skillRegistry.register(skill);
}

export function listAgentSkills(): AgentSkill[] {
  return skillRegistry.list();
}

const THEME_ALIASES: Record<string, AppTheme> = {
  ...Object.fromEntries(THEME_PRESETS.map((preset) => [preset.label, preset.id])),
  paper: 'paper',
  素纸: 'paper',
  默认: 'paper',
  mint: 'mint',
  薄荷: 'mint',
  薄荷绿: 'mint',
  maruko: 'maruko',
  薄雾紫: 'maruko',
  紫: 'maruko',
  紫色: 'maruko',
};

const STYLE_LABELS: Record<UiStyle, string> = {
  sketch: '手绘',
  fresh: '清新',
  minimal: '极简',
};
const FONT_LABELS: Record<UiFont, string> = {
  hand: '手写',
  kai: '楷体',
  sans: '无衬线',
  mono: '等宽',
};
const BORDER_LABELS: Record<UiBorder, string> = {
  dashed: '手绘虚线',
  solid: '利落实线',
};
const RADIUS_LABELS: Record<UiRadius, string> = {
  sharp: '偏方',
  soft: '适中',
  round: '偏圆',
};
const PATTERN_LABELS: Record<UiPattern, string> = {
  grid: '网格',
  dots: '点阵',
  wash: '柔光',
  none: '纯色',
};

const STYLE_ALIASES: Record<string, UiStyle> = {
  sketch: 'sketch',
  handdrawn: 'sketch',
  手绘: 'sketch',
  fresh: 'fresh',
  清新: 'fresh',
  minimal: 'minimal',
  极简: 'minimal',
};
const FONT_ALIASES: Record<string, UiFont> = {
  hand: 'hand',
  手写: 'hand',
  手写体: 'hand',
  kai: 'kai',
  楷体: 'kai',
  sans: 'sans',
  无衬线: 'sans',
  黑体: 'sans',
  mono: 'mono',
  等宽: 'mono',
};
const BORDER_ALIASES: Record<string, UiBorder> = {
  dashed: 'dashed',
  虚线: 'dashed',
  手绘虚线: 'dashed',
  solid: 'solid',
  实线: 'solid',
  利落实线: 'solid',
};
const RADIUS_ALIASES: Record<string, UiRadius> = {
  sharp: 'sharp',
  偏方: 'sharp',
  方: 'sharp',
  soft: 'soft',
  适中: 'soft',
  柔和: 'soft',
  round: 'round',
  偏圆: 'round',
  圆: 'round',
};
const PATTERN_ALIASES: Record<string, UiPattern> = {
  grid: 'grid',
  网格: 'grid',
  dots: 'dots',
  点阵: 'dots',
  wash: 'wash',
  柔光: 'wash',
  none: 'none',
  纯色: 'none',
  无: 'none',
};

function themeLabel(theme: AppTheme): string {
  return THEME_PRESETS.find((preset) => preset.id === theme)?.label ?? theme;
}

function readChoice<T extends string>(value: unknown, aliases: Record<string, T>): T | undefined {
  if (typeof value !== 'string') return undefined;
  return aliases[value.trim().toLowerCase()];
}

function readNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function toColorDepth(value: number): number {
  const raw = value > 0 && value <= 1 ? value * 100 : value;
  return Math.round(clamp(raw, 0, 100));
}

function toBackgroundOpacity(value: number): number {
  const raw = value > 1 ? value / 100 : value;
  return Number(clamp(raw, 0.08, 0.8).toFixed(2));
}

function describeUi(ui: AgentSkillContext['ui']): string {
  const { theme, customize, backgroundOpacity } = ui;
  return [
    `主题：${themeLabel(theme)}`,
    `风格：${STYLE_LABELS[customize.style]}`,
    `字体：${FONT_LABELS[customize.font]}`,
    `边框：${BORDER_LABELS[customize.border]}`,
    `圆角：${RADIUS_LABELS[customize.radius]}`,
    `纹理：${PATTERN_LABELS[customize.pattern]}`,
    `颜色深度：${customize.colorDepth}%`,
    `背景透明度：${Math.round(backgroundOpacity * 100)}%`,
  ].join('；') + '。';
}

function registerBuiltinSkills() {
  skillRegistry.register({
    name: 'search_songs',
    description: '按关键词搜索歌曲，返回歌曲名、歌手和音源。用户想找歌、查歌时调用。',
    parameters: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '歌名或歌手名' },
      },
      required: ['keyword'],
    },
    execute: async (args, context) => {
      const keyword = String(args.keyword || '').trim();
      if (!keyword) return '关键词不能为空';
      await context.actions.searchSongs(keyword);
      context.actions.revealResults();
      const songs = context.search.filteredResults.slice(0, 10);
      if (songs.length === 0) return `没有找到与「${keyword}」相关的歌曲`;
      return songs
        .map((song, index) => `${index + 1}. ${song.title} - ${song.artist} [${song.sourceId}]`)
        .join('\n');
    },
  });

  skillRegistry.register({
    name: 'play_song',
    description: '搜索关键词并播放最匹配的一首歌。用户说“播放某某歌”时调用。',
    parameters: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '歌名或歌手名' },
      },
      required: ['keyword'],
    },
    execute: async (args, context) => {
      const keyword = String(args.keyword || '').trim();
      if (!keyword) return '关键词不能为空';
      await context.actions.searchSongs(keyword);
      context.actions.revealResults();
      const song = context.search.filteredResults[0];
      if (!song) return `没有找到「${keyword}」相关的歌曲`;
      context.search.markQueueFromSearch();
      context.actions.playFromList(context.search.filteredResults, song);
      return `已播放：${song.title} - ${song.artist}`;
    },
  });

  skillRegistry.register({
    name: 'set_theme',
    description: '设置网站外观：换主题预设、调整造型风格、字体、边框、圆角、纹理、颜色深度或背景透明度。用户说“换成薄荷主题”“颜色深一点”“背景透明度调到 40%”时调用。',
    parameters: {
      type: 'object',
      properties: {
        theme: {
          type: 'string',
          enum: [...THEME_IDS],
          description: `主题预设：${THEME_PRESETS.map((preset) => `${preset.id}（${preset.label}）`).join('、')}`,
        },
        style: {
          type: 'string',
          enum: Object.keys(STYLE_LABELS),
          description: '造型风格：sketch（手绘）、fresh（清新）、minimal（极简）',
        },
        font: {
          type: 'string',
          enum: Object.keys(FONT_LABELS),
          description: '字体：hand（手写）、kai（楷体）、sans（无衬线）、mono（等宽）',
        },
        border: {
          type: 'string',
          enum: Object.keys(BORDER_LABELS),
          description: '边框：dashed（手绘虚线）、solid（利落实线）',
        },
        radius: {
          type: 'string',
          enum: Object.keys(RADIUS_LABELS),
          description: '圆角：sharp（偏方）、soft（适中）、round（偏圆）',
        },
        pattern: {
          type: 'string',
          enum: Object.keys(PATTERN_LABELS),
          description: '背景纹理：grid（网格）、dots（点阵）、wash（柔光）、none（纯色）',
        },
        colorDepth: {
          type: 'number',
          minimum: 0,
          maximum: 100,
          description: '颜色深度百分比，0 最通透，100 最浓；默认 55。',
        },
        backgroundOpacity: {
          type: 'number',
          minimum: 0.08,
          maximum: 0.8,
          description: '背景图透明度（不透明度），数值越高背景图越明显；40% 传 0.4。',
        },
      },
    },
    execute: (args, context) => {
      const changes: string[] = [];
      const theme = readChoice(args.theme, THEME_ALIASES);
      if (theme) {
        context.ui.setTheme(theme);
        changes.push(`主题：${themeLabel(theme)}`);
      }

      const patch: Partial<ThemeCustomize> = {};
      const style = readChoice(args.style, STYLE_ALIASES);
      if (style) {
        patch.style = style;
        changes.push(`风格：${STYLE_LABELS[style]}`);
      }
      const font = readChoice(args.font, FONT_ALIASES);
      if (font) {
        patch.font = font;
        changes.push(`字体：${FONT_LABELS[font]}`);
      }
      const border = readChoice(args.border, BORDER_ALIASES);
      if (border) {
        patch.border = border;
        changes.push(`边框：${BORDER_LABELS[border]}`);
      }
      const radius = readChoice(args.radius, RADIUS_ALIASES);
      if (radius) {
        patch.radius = radius;
        changes.push(`圆角：${RADIUS_LABELS[radius]}`);
      }
      const pattern = readChoice(args.pattern, PATTERN_ALIASES);
      if (pattern) {
        patch.pattern = pattern;
        changes.push(`纹理：${PATTERN_LABELS[pattern]}`);
      }
      const colorValue = readNumber(args.colorDepth);
      if (colorValue !== undefined) {
        const depth = toColorDepth(colorValue);
        patch.colorDepth = depth;
        changes.push(`颜色深度：${depth}%`);
      }
      if (Object.keys(patch).length > 0) context.ui.patchCustomize(patch);

      const backgroundValue = readNumber(args.backgroundOpacity);
      if (backgroundValue !== undefined) {
        const opacity = toBackgroundOpacity(backgroundValue);
        context.ui.setBackgroundOpacity(opacity);
        changes.push(`背景透明度：${Math.round(opacity * 100)}%`);
      }

      if (changes.length === 0) return `当前外观设置。${describeUi(context.ui)}`;
      return `已设置${changes.join('，')}。当前${describeUi(context.ui)}`;
    },
  });

  skillRegistry.register({
    name: 'control_playback',
    description: '控制播放：播放、暂停、切换播放状态、下一首、上一首。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['play', 'pause', 'toggle', 'next', 'previous'],
          description: '要执行的操作',
        },
      },
      required: ['action'],
    },
    execute: (args, context) => {
      switch (args.action) {
        case 'play':
          context.player.setPlaying(true);
          return '已继续播放';
        case 'pause':
          context.player.setPlaying(false);
          return '已暂停';
        case 'toggle':
          context.actions.togglePlay();
          return '已切换播放状态';
        case 'next':
          context.actions.playNext();
          return '已切换下一首';
        case 'previous':
          context.actions.playPrevious();
          return '已切换上一首';
        default:
          return '不支持的操作，可用：play / pause / toggle / next / previous';
      }
    },
  });
}

registerBuiltinSkills();

export function useAgent() {
  const store = useAgentStore();
  const player = usePlayerStore();
  const search = useSearchStore();
  const uiStore = useUIStore();
  const { playFromList, playNext, playPrevious } = useAudio();

  function createContext(): AgentSkillContext {
    return {
      player,
      search: {
        results: search.results,
        filteredResults: search.filteredResults,
        markQueueFromSearch: () => {
          search.queueFromSearch = true;
        },
      },
      actions: {
        searchSongs: (keyword) => search.searchSongs(keyword),
        playFromList,
        playNext,
        playPrevious,
        togglePlay: () => player.togglePlay(),
        revealResults: () => {
          window.dispatchEvent(new Event('agent-show-results'));
        },
      },
      ui: {
        get theme() {
          return uiStore.theme;
        },
        get customize() {
          return uiStore.customize;
        },
        get backgroundOpacity() {
          return uiStore.backgroundOpacity;
        },
        setTheme: (theme) => uiStore.setTheme(theme),
        patchCustomize: (patch) => uiStore.patchCustomize(patch),
        setBackgroundOpacity: (value) => uiStore.setBackgroundOpacity(value),
      },
    };
  }

  async function sendMessage(text: string): Promise<void> {
    if (!store.configured) {
      store.error = '请先在设置中配置模型服务地址、密钥和模型';
      return;
    }
    if (store.busy) return;

    controller = new AbortController();
    store.busy = true;
    store.error = '';

    const history = store.messages.filter((m) => m.role !== 'system');
    const userMessage: AgentMessage = { role: 'user', content: text };
    store.setMessages([...history, userMessage, { role: 'assistant', content: '' }]);

    try {
      const client = new OpenAICompatClient(store.config);
      const agent = new Agent(client, skillRegistry, createContext());
      const result = await agent.run(text, {
        history,
        systemPrompt: store.config.systemPrompt,
        signal: controller.signal,
        onPartial: (message) => store.patchLastAssistant(message),
        onStep: (messages) => store.setMessages(messages),
      });
      store.setMessages(result.messages);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        store.error = (e as Error).message || '请求失败';
      }
    } finally {
      store.busy = false;
      controller = null;
    }
  }

  function abort(): void {
    controller?.abort();
  }

  function clear(): void {
    abort();
    store.clearMessages();
  }

  return { sendMessage, abort, clear };
}
