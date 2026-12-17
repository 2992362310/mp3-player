/**
 * Agent composable：组装模型客户端、skill 注册表与播放器状态。
 * 后续新增 skill 调用 registerAgentSkill() 即可，无需改动主流程。
 */

import { useAgentStore } from '../stores/agent';
import { usePlayerStore } from '../stores/player';
import { useSearchStore } from '../stores/search';
import { useUIStore } from '../stores/ui';
import { usePlaylistStore } from '../stores/playlist';
import { useSleepTimerStore } from '../stores/sleepTimer';
import { useStatsStore } from '../stores/stats';
import { useAudio } from './useAudio';
import { SkillRegistry } from '../core/ai/SkillRegistry';
import { Agent } from '../core/ai/Agent';
import type { AgentMessage, AgentSkill, AgentSkillContext } from '../core/ai/types';
import type { CustomSourceConfig, Song } from '../core/sources/types';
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
let runId = 0;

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

function songListResult(keyword: string, sourceId: string, songs: Song[], total: number) {
  return {
    type: 'song_list',
    keyword,
    source: sourceId,
    total,
    items: songs.map((song, index) => ({
      index: index + 1,
      id: song.id,
      title: song.title,
      artist: song.artist,
      album: song.album || '',
      sourceId: song.sourceId,
    })),
  };
}

function playResult(keyword: string, song: Song | null, from: 'local' | 'online' = 'online') {
  if (!song) return { type: 'play_result', ok: false, keyword, message: `没有找到「${keyword}」相关的歌曲` };
  return {
    type: 'play_result',
    ok: true,
    keyword,
    from,
    song: {
      id: song.id,
      title: song.title,
      artist: song.artist,
      sourceId: song.sourceId,
    },
  };
}

/** Agent 会裁剪历史，因此按最后一条 user 定位本次运行的消息尾部 */
function agentRunTail(messages: AgentMessage[]): AgentMessage[] {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'user') return messages.slice(i + 1);
  }
  return [];
}

function normalizeText(text: string): string {
  return text.trim().toLowerCase();
}

/**
 * 本地优先匹配：在线搜索 API 有配额限制，优先在
 * 当前歌 / 队列 / 收藏 / 最近播放 / 已有搜索结果里找。
 * 精确匹配（歌名或「歌手 - 歌名」）优先，其次部分匹配。
 */
export function matchLocalSongs(keyword: string, context: AgentSkillContext, limit = 10): Song[] {
  const kw = normalizeText(keyword);
  if (!kw) return [];

  const pools: Song[] = [];
  if (context.player.currentSong) pools.push(context.player.currentSong);
  pools.push(...context.player.queue, ...context.player.favorites, ...context.player.recentPlays);
  pools.push(...context.search.results);

  const seen = new Set<string>();
  const exact: Song[] = [];
  const partial: Song[] = [];
  for (const song of pools) {
    const key = `${song.sourceId}:${song.id}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const title = normalizeText(song.title);
    const artist = normalizeText(song.artist);
    if (title === kw || artist === kw || `${artist} - ${title}` === kw || `${artist}${title}` === kw) {
      exact.push(song);
    } else if (title.includes(kw) || kw.includes(title) || artist.includes(kw)) {
      partial.push(song);
    }
  }
  return [...exact, ...partial].slice(0, limit);
}

function optionalString(args: Record<string, unknown>, key: string): string | undefined {
  if (!(key in args) || args[key] === undefined || args[key] === null) return undefined;
  return String(args[key]);
}

function readHeaders(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const headers: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string') headers[key] = item;
  }
  return headers;
}

function readMapping(value: unknown): CustomSourceConfig['mapping'] {
  const mapping = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    listPath: String(mapping.listPath || ''),
    idPath: String(mapping.idPath || ''),
    titlePath: String(mapping.titlePath || ''),
    artistPath: String(mapping.artistPath || ''),
    ...(optionalString(mapping, 'albumPath') ? { albumPath: String(mapping.albumPath) } : {}),
    ...(optionalString(mapping, 'coverPath') ? { coverPath: String(mapping.coverPath) } : {}),
    ...(optionalString(mapping, 'durationPath') ? { durationPath: String(mapping.durationPath) } : {}),
    ...(optionalString(mapping, 'playUrlPath') ? { playUrlPath: String(mapping.playUrlPath) } : {}),
    ...(optionalString(mapping, 'lyricPath') ? { lyricPath: String(mapping.lyricPath) } : {}),
    ...(optionalString(mapping, 'totalPath') ? { totalPath: String(mapping.totalPath) } : {}),
  };
}

function readSourceConfig(args: Record<string, unknown>): CustomSourceConfig {
  const headers = readHeaders(args.headers);
  return {
    id: String(args.id || args.name || ''),
    name: String(args.name || args.id || ''),
    searchUrl: String(args.searchUrl || ''),
    ...(optionalString(args, 'playUrlTemplate') ? { playUrlTemplate: String(args.playUrlTemplate) } : {}),
    ...(optionalString(args, 'lyricUrlTemplate') ? { lyricUrlTemplate: String(args.lyricUrlTemplate) } : {}),
    mapping: readMapping(args.mapping),
    ...(headers ? { headers } : {}),
    ...(optionalString(args, 'apiKey') !== undefined ? { apiKey: String(args.apiKey) } : {}),
    apiKeyIn: args.apiKeyIn === 'query' ? 'query' : 'header',
    ...(optionalString(args, 'apiKeyName') ? { apiKeyName: String(args.apiKeyName) } : {}),
    ...(optionalString(args, 'apiKeyPrefix') !== undefined
      ? { apiKeyPrefix: String(args.apiKeyPrefix) }
      : {}),
    enabled: args.enabled !== false,
    ...(args.priority !== undefined ? { priority: Number(args.priority) } : {}),
    ...(args.timeoutMs !== undefined ? { timeoutMs: Number(args.timeoutMs) } : {}),
  };
}

function readSourcePatch(args: Record<string, unknown>): Partial<CustomSourceConfig> {
  const patch: Partial<CustomSourceConfig> = {};
  const name = optionalString(args, 'name');
  if (name !== undefined) patch.name = name;
  const searchUrl = optionalString(args, 'searchUrl');
  if (searchUrl !== undefined) patch.searchUrl = searchUrl;
  const playUrlTemplate = optionalString(args, 'playUrlTemplate');
  if (playUrlTemplate !== undefined) patch.playUrlTemplate = playUrlTemplate;
  const lyricUrlTemplate = optionalString(args, 'lyricUrlTemplate');
  if (lyricUrlTemplate !== undefined) patch.lyricUrlTemplate = lyricUrlTemplate;
  const apiKey = optionalString(args, 'apiKey');
  if (apiKey !== undefined) patch.apiKey = apiKey;
  const apiKeyName = optionalString(args, 'apiKeyName');
  if (apiKeyName !== undefined) patch.apiKeyName = apiKeyName;
  const apiKeyPrefix = optionalString(args, 'apiKeyPrefix');
  if (apiKeyPrefix !== undefined) patch.apiKeyPrefix = apiKeyPrefix;
  if (args.apiKeyIn === 'header' || args.apiKeyIn === 'query') patch.apiKeyIn = args.apiKeyIn;
  if (args.enabled !== undefined) patch.enabled = args.enabled !== false;
  if (args.priority !== undefined) patch.priority = Number(args.priority);
  if (args.timeoutMs !== undefined) patch.timeoutMs = Number(args.timeoutMs);
  if (args.mapping) {
    const mapping: Partial<CustomSourceConfig['mapping']> = readMapping(args.mapping);
    for (const key of ['listPath', 'idPath', 'titlePath', 'artistPath'] as const) {
      if (!mapping[key]) delete mapping[key];
    }
    if (Object.keys(mapping).length > 0) patch.mapping = mapping as CustomSourceConfig['mapping'];
  }
  const headers = readHeaders(args.headers);
  if (headers) patch.headers = headers;
  return patch;
}

function sourceSummary(config: CustomSourceConfig) {
  return {
    id: config.id,
    name: config.name,
    searchUrl: config.searchUrl,
    enabled: config.enabled !== false,
    hasApiKey: Boolean(config.apiKey),
    hasLyric: Boolean(config.lyricUrlTemplate || config.mapping.lyricPath),
  };
}

function registerBuiltinSkills() {
  skillRegistry.register({
    name: 'search_songs',
    description: '按关键词查找歌曲。本地命中只给简要提示、不生成列表；本地没有时请求用户确认后在线搜索。在线搜索完成后，返回与发现页共用同一份数据的 JSON 歌曲列表（type=song_list，items 是歌曲数组）。用户想找歌、查歌、看列表时调用；同一轮对话最多调用一次。',
    dedupe: true,
    parameters: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '歌名或歌手名' },
      },
      required: ['keyword'],
    },
    execute: async (args, context) => {
      const keyword = String(args.keyword || '').trim();
      if (!keyword) return JSON.stringify({ type: 'error', message: '关键词不能为空' });

      // 本地优先：仅给简要提示，不生成列表，也不改动搜索页数据
      const localSongs = matchLocalSongs(keyword, context, 5);
      if (localSongs.length > 0) {
        const brief = localSongs
          .map((song) => `${song.title} - ${song.artist}`)
          .join('；');
        return JSON.stringify({
          type: 'local_match',
          count: localSongs.length,
          message: `本地已有 ${localSongs.length} 首匹配：${brief}。未请求在线搜索，搜索列表保持不变；可直接播放其中一首。`,
        });
      }

      if (!context.actions.canSearch(keyword)) {
        return JSON.stringify({
          type: 'error',
          message: '本次对话的在线搜索次数已用完，请基于本地数据回答或换一个说法再试。',
        });
      }

      // 在线搜索消耗 GD API 配额，需用户确认后才会发起
      const allowed = await context.actions.confirmOnlineSearch(keyword);
      if (!allowed) {
        return JSON.stringify({
          type: 'error',
          message: '用户拒绝了本次在线搜索，请基于本地数据回答或告知用户无法在线搜索，不要重试。',
        });
      }

      const searched = await context.actions.searchSongs(keyword, context.signal);
      if (!searched) {
        return JSON.stringify({
          type: 'error',
          message: '本次对话的在线搜索次数已用完，请基于本地数据回答或换一个说法再试。',
        });
      }
      context.actions.revealResults();
      const songs = context.search.filteredResults.slice(0, 10);
      return JSON.stringify(
        songListResult(keyword, context.search.sourceId, songs, context.search.filteredResults.length),
      );
    },
  });

  skillRegistry.register({
    name: 'play_song',
    description: '播放最匹配的一首歌：优先在本地（收藏、最近播放、队列）匹配，本地没有才在线搜索。返回 JSON 播放结果（from=local 表示本地命中）。用户说“播放某某歌”时调用；不要同时调用 search_songs。',
    parameters: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '歌名或歌手名' },
      },
      required: ['keyword'],
    },
    execute: async (args, context) => {
      const keyword = String(args.keyword || '').trim();
      if (!keyword) return JSON.stringify({ type: 'error', message: '关键词不能为空' });

      // 本地优先：本地命中直接播放，不消耗在线搜索配额
      const localSong = matchLocalSongs(keyword, context, 1)[0];
      if (localSong) {
        context.actions.playFromList([localSong], localSong);
        return JSON.stringify(playResult(keyword, localSong, 'local'));
      }

      if (!context.actions.canSearch(keyword)) {
        return JSON.stringify({
          type: 'error',
          message: '本次对话的在线搜索次数已用完，请基于本地数据回答或换一个说法再试。',
        });
      }

      // 在线搜索消耗 GD API 配额，需用户确认后才会发起
      const allowed = await context.actions.confirmOnlineSearch(keyword);
      if (!allowed) {
        return JSON.stringify({
          type: 'error',
          message: '用户拒绝了本次在线搜索，请基于本地数据回答或告知用户无法在线搜索，不要重试。',
        });
      }

      const searched = await context.actions.searchSongs(keyword, context.signal);
      if (!searched) {
        return JSON.stringify({
          type: 'error',
          message: '本次对话的在线搜索次数已用完，无法继续在线找歌；请基于本地数据回答或稍后再试。',
        });
      }
      context.actions.revealResults();
      const song = context.search.filteredResults[0];
      if (song) {
        context.search.markQueueFromSearch();
        context.actions.playFromList(context.search.filteredResults, song);
      }
      return JSON.stringify(playResult(keyword, song));
    },
  });

  skillRegistry.register({
    name: 'manage_sources',
    description: '添加和管理用户自定义 HTTP JSON 音源。用户说“添加音源”“配置自己的音乐接口”“列出自定义音源”“测试某音源”“删除某音源”时调用。只接受接口地址与字段映射，不执行代码；测试连接前必须请求用户确认。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'add', 'update', 'remove', 'enable', 'test'],
          description: 'list 列出；add 新增；update 修改；remove 删除；enable 启用/停用；test 测试连接',
        },
        id: { type: 'string', description: '音源 ID；添加时可省略，由名称生成并自动加 custom_ 前缀' },
        name: { type: 'string', description: '音源展示名称' },
        searchUrl: {
          type: 'string',
          description: '搜索接口 URL 模板，支持 {keyword}、{page}、{pageSize}、{apiKey} 占位符',
        },
        playUrlTemplate: {
          type: 'string',
          description: '播放地址模板，支持 {id}、{url}、{apiKey}；若映射里已有 playUrlPath 可不填',
        },
        lyricUrlTemplate: { type: 'string', description: '歌词接口模板，支持 {id}、{apiKey}' },
        mapping: {
          type: 'object',
          description: 'JSON 字段路径映射，例如 data.items / id / title / artist',
          properties: {
            listPath: { type: 'string', description: '歌曲数组路径，空字符串表示响应本身是数组' },
            idPath: { type: 'string' },
            titlePath: { type: 'string' },
            artistPath: { type: 'string' },
            albumPath: { type: 'string' },
            coverPath: { type: 'string' },
            durationPath: { type: 'string' },
            playUrlPath: { type: 'string' },
            lyricPath: { type: 'string' },
            totalPath: { type: 'string' },
          },
          required: ['listPath', 'idPath', 'titlePath', 'artistPath'],
        },
        headers: { type: 'object', description: '附加请求头，值是字符串' },
        apiKey: { type: 'string', description: 'API Key；不会写入备份导出' },
        apiKeyIn: { type: 'string', enum: ['header', 'query'], description: '默认 header' },
        apiKeyName: { type: 'string', description: 'header 名或 query 参数名' },
        apiKeyPrefix: { type: 'string', description: 'header 值前缀，默认 Bearer ，空字符串表示原样发送' },
        enabled: { type: 'boolean' },
        priority: { type: 'number' },
        timeoutMs: { type: 'number', description: '请求超时，1000 到 30000 毫秒，默认 8000' },
      },
      required: ['action'],
    },
    execute: async (args, context) => {
      const action = String(args.action || '');
      try {
        if (action === 'list') {
          return JSON.stringify({
            type: 'source_result',
            action,
            ok: true,
            sources: context.sources.list().map(sourceSummary),
          });
        }

        if (action === 'add') {
          const saved = context.sources.add(readSourceConfig(args));
          return JSON.stringify({
            type: 'source_result',
            action,
            ok: true,
            source: sourceSummary(saved),
            message: `已添加音源「${saved.name}」，可立即在发现页切换使用。`,
          });
        }

        if (action === 'update') {
          const id = String(args.id || '').trim();
          if (!id) throw new Error('请提供要修改的音源 ID');
          const saved = context.sources.update(id, readSourcePatch(args));
          return JSON.stringify({
            type: 'source_result',
            action,
            ok: true,
            source: sourceSummary(saved),
            message: `已更新音源「${saved.name}」。`,
          });
        }

        if (action === 'remove') {
          const id = String(args.id || '').trim();
          if (!id) throw new Error('请提供要删除的音源 ID');
          const ok = context.sources.remove(id);
          return JSON.stringify({
            type: 'source_result',
            action,
            ok,
            message: ok ? `已删除音源「${id}」。` : `音源「${id}」不存在。`,
          });
        }

        if (action === 'enable') {
          const id = String(args.id || '').trim();
          if (!id) throw new Error('请提供音源 ID');
          const enabled = args.enabled !== false;
          const ok = context.sources.enable(id, enabled);
          return JSON.stringify({
            type: 'source_result',
            action,
            ok,
            message: ok ? `已${enabled ? '启用' : '停用'}音源「${id}」。` : `音源「${id}」不存在。`,
          });
        }

        if (action === 'test') {
          const id = String(args.id || '').trim();
          const current = context.sources.list().find((item) => item.id === id);
          if (!current) throw new Error('请提供已存在的音源 ID');
          const allowed = await context.actions.confirmAction(
            `测试音源「${current.name}」`,
            '将向这个自定义音源发起一次真实网络搜索请求，仅返回少量测试歌曲，允许吗？',
          );
          if (!allowed) {
            return JSON.stringify({
              type: 'error',
              message: '用户拒绝了本次音源测试，请不要重试，可说明需要用户确认后才能测试。',
            });
          }
          const result = await context.sources.test(id, context.signal);
          return JSON.stringify({
            type: 'source_result',
            action,
            ok: true,
            ...result,
            message: result.count > 0
              ? `测试成功，返回 ${result.count} 首：${result.sample}`
              : '测试成功，但接口没有返回歌曲。',
          });
        }

        return JSON.stringify({
          type: 'error',
          message: '不支持的音源操作，可用：list / add / update / remove / enable / test',
        });
      } catch (error) {
        return JSON.stringify({
          type: 'error',
          message: `音源操作失败：${(error as Error).message || '未知错误'}`,
        });
      }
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
    name: 'list_favorites',
    description: '列出用户收藏的歌曲。用户说“我收藏了什么”“列出收藏”时调用。',
    parameters: { type: 'object', properties: {} },
    dedupe: true,
    execute: (_args, context) => {
      const songs = context.player.favorites.slice(0, 10);
      return JSON.stringify(songListResult('我的收藏', context.search.sourceId, songs, context.player.favorites.length));
    },
  });

  skillRegistry.register({
    name: 'list_recent_plays',
    description: '列出最近播放过的歌曲。用户说“最近听了什么”“播放历史”时调用。',
    parameters: { type: 'object', properties: {} },
    dedupe: true,
    execute: (_args, context) => {
      const songs = context.player.recentPlays.slice(0, 10);
      return JSON.stringify(songListResult('最近播放', context.search.sourceId, songs, context.player.recentPlays.length));
    },
  });

  skillRegistry.register({
    name: 'manage_playlist',
    description: '查看、创建歌单，把当前歌曲加入歌单，或播放指定歌单。用户说“我的歌单”“新建歌单”“把这首歌加入某某歌单”时调用。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'create', 'add_current', 'play'],
          description: '要执行的操作',
        },
        name: { type: 'string', description: 'create 时的歌单名称' },
        playlistId: { type: 'string', description: 'add_current / play 时的歌单 ID' },
      },
      required: ['action'],
    },
    execute: (args, context) => {
      const action = String(args.action || '');
      if (action === 'list') {
        return JSON.stringify({ type: 'playlist_list', items: context.playlists.items });
      }
      if (action === 'create') {
        const name = String(args.name || '').trim();
        if (!name) return JSON.stringify({ type: 'error', message: '歌单名称不能为空' });
        const id = context.playlists.create(name);
        return JSON.stringify(id
          ? { type: 'playlist_result', ok: true, action, id, name }
          : { type: 'error', message: '创建歌单失败' });
      }
      const playlistId = String(args.playlistId || '').trim();
      if (!playlistId) return JSON.stringify({ type: 'error', message: '请提供歌单 ID' });
      if (action === 'add_current') {
        return JSON.stringify({
          type: 'playlist_result',
          ok: context.playlists.addCurrentSong(playlistId),
          action,
          playlistId,
        });
      }
      if (action === 'play') {
        return JSON.stringify({
          type: 'playlist_result',
          ok: context.playlists.play(playlistId),
          action,
          playlistId,
        });
      }
      return JSON.stringify({ type: 'error', message: '不支持的操作，可用：list / create / add_current / play' });
    },
  });

  skillRegistry.register({
    name: 'set_sleep_timer',
    description: '设置、关闭或查询睡眠定时。用户说“30 分钟后停止播放”“取消定时”时调用。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['start', 'stop', 'status'],
          description: '要执行的操作',
        },
        minutes: { type: 'number', enum: [15, 30, 60, 90], description: '定时分钟数' },
      },
      required: ['action'],
    },
    execute: (args, context) => {
      const action = String(args.action || '');
      if (action === 'start') {
        const minutes = Number(args.minutes);
        if (![15, 30, 60, 90].includes(minutes)) {
          return JSON.stringify({ type: 'error', message: '请选择 15 / 30 / 60 / 90 分钟' });
        }
        context.sleepTimer.start(minutes);
        return JSON.stringify({ type: 'sleep_timer', ok: true, minutes, remaining: context.sleepTimer.formattedRemaining });
      }
      if (action === 'stop') {
        context.sleepTimer.stop();
        return JSON.stringify({ type: 'sleep_timer', ok: true, stopped: true });
      }
      return JSON.stringify({
        type: 'sleep_timer',
        active: context.sleepTimer.active,
        remaining: context.sleepTimer.formattedRemaining,
      });
    },
  });

  skillRegistry.register({
    name: 'get_stats',
    description: '查询听歌统计。用户说“我听了多少歌”“最近最常听谁”时调用。',
    parameters: { type: 'object', properties: {} },
    dedupe: true,
    execute: (_args, context) => JSON.stringify({
      type: 'stats',
      ...context.stats,
    }),
  });

  skillRegistry.register({
    name: 'get_lyrics',
    description: '获取当前歌曲附近的歌词。用户说“现在唱到哪句”“看看歌词”时调用。',
    parameters: {
      type: 'object',
      properties: {
        lines: { type: 'number', description: '返回当前行前后各多少行，默认 4' },
      },
    },
    dedupe: true,
    execute: (args, context) => {
      const around = Math.max(1, Math.min(10, Number(args.lines) || 4));
      const lines = context.lyrics.lines;
      const currentIndex = context.lyrics.currentIndex;
      const start = Math.max(0, currentIndex - around);
      const slice = lines
        .slice(start, start + around * 2 + 1)
        .map((line, idx) => ({ index: start + idx + 1, ...line }));
      return JSON.stringify({ type: 'lyrics', currentIndex: currentIndex + 1, total: lines.length, lines: slice });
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
  const playlistStore = usePlaylistStore();
  const sleepTimer = useSleepTimerStore();
  const stats = useStatsStore();
  const { playFromList, playNext, playPrevious } = useAudio();

  function createContext(): AgentSkillContext {
    const ONLINE_SEARCH_BUDGET_PER_RUN = 1;
    const searchedKeywords = new Set<string>();
    let onlineSearches = 0;
    const signal = controller?.signal ?? undefined;
    let revealed = false;

    return {
      signal,
      player,
      search: {
        // 必须现读现取：搜索会替换 store 里的数组引用，快照会拿到过期数据
        get keyword() { return search.keyword; },
        get sourceId() { return search.currentSource; },
        get results() { return search.results; },
        get filteredResults() { return search.filteredResults; },
        markQueueFromSearch: () => {
          search.queueFromSearch = true;
        },
      },
      actions: {
        canSearch: (keyword) => {
          const normalized = keyword?.trim().toLowerCase();
          if (normalized && searchedKeywords.has(normalized)) return true;
          return onlineSearches < ONLINE_SEARCH_BUDGET_PER_RUN;
        },
        searchSongs: async (keyword, requestSignal) => {
          const activeSignal = requestSignal ?? signal;
          if (activeSignal?.aborted) return false;
          const normalized = keyword.trim().toLowerCase();
          if (!normalized) return false;
          // 同一关键词只算一次预算，避免模型重复确认同一首歌
          if (searchedKeywords.has(normalized)) return true;
          if (search.keyword.trim().toLowerCase() === normalized && search.results.length > 0) {
            searchedKeywords.add(normalized);
            return true;
          }
          if (onlineSearches >= ONLINE_SEARCH_BUDGET_PER_RUN) return false;
          onlineSearches += 1;
          searchedKeywords.add(normalized);
          if (activeSignal) {
            activeSignal.addEventListener('abort', () => search.cancelActive(), { once: true });
          }
          await search.searchSongs(keyword);
          return true;
        },
        confirmOnlineSearch: (keyword) => store.requestSearchConfirm(keyword),
        confirmAction: (title, message) => store.requestSearchConfirm(title, { title, message }),
        playFromList,
        playNext,
        playPrevious,
        togglePlay: () => player.togglePlay(),
        revealResults: () => {
          if (revealed || signal?.aborted) return;
          revealed = true;
          window.dispatchEvent(new Event('agent-show-results'));
        },
      },
      sources: {
        list: () => search.customSources,
        add: (config) => search.addCustomSource(config),
        update: (id, patch) => search.updateCustomSource(id, patch),
        remove: (id) => search.removeCustomSource(id),
        enable: (id, enabled) => search.setCustomSourceEnabled(id, enabled),
        test: (id, requestSignal) => search.testCustomSource(id, requestSignal ?? signal),
      },
      playlists: {
        items: playlistStore.playlists.map((item) => ({
          id: item.id,
          name: item.name,
          count: item.songs.length,
        })),
        create: (name) => playlistStore.createPlaylist(name)?.id ?? null,
        addCurrentSong: (playlistId) => {
          const song = player.currentSong;
          return song ? playlistStore.addSongToPlaylist(playlistId, song) : false;
        },
        play: (playlistId) => {
          const target = playlistStore.playlists.find((item) => item.id === playlistId);
          if (!target || target.songs.length === 0) return false;
          playlistStore.openPlaylist(playlistId);
          playFromList(target.songs, target.songs[0]);
          return true;
        },
      },
      sleepTimer: {
        get active() {
          return sleepTimer.active;
        },
        get formattedRemaining() {
          return sleepTimer.formattedRemaining;
        },
        start: (minutes) => sleepTimer.start(minutes),
        stop: () => sleepTimer.stop(),
      },
      stats: {
        get totalPlays() {
          return stats.totalPlays;
        },
        get totalHours() {
          return stats.totalHours;
        },
        get uniqueSongs() {
          return stats.uniqueSongs;
        },
        get uniqueArtists() {
          return stats.uniqueArtists;
        },
        get topSongs() {
          return stats.topSongs.map((item) => ({
            title: item.title,
            artist: item.artist,
            count: item.count,
          }));
        },
        get topArtists() {
          return stats.topArtists.map((item) => ({ name: item.name, count: item.count }));
        },
      },
      lyrics: {
        get currentIndex() {
          return player.currentLyricIndex;
        },
        get lines() {
          return (player.lyric?.lines ?? []).map((line) => ({
            time: line.time,
            text: line.text,
            ...(line.translation ? { translation: line.translation } : {}),
          }));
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

    const currentRun = ++runId;
    const runKey = String(currentRun);
    controller = new AbortController();
    const signal = controller.signal;
    store.busy = true;
    store.error = '';

    const history = store.beginRun({ role: 'user', content: text }, runKey);

    try {
      const client = new OpenAICompatClient(store.config);
      const agent = new Agent(client, skillRegistry, createContext());
      const result = await agent.run(text, {
        history,
        systemPrompt: store.config.systemPrompt,
        signal,
        onPartial: (message) => {
          if (currentRun === runId) store.patchStreamingAssistant(runKey, message);
        },
        onStep: (messages) => {
          if (currentRun === runId) store.syncRunMessages(runKey, agentRunTail(messages));
        },
      });
      if (currentRun === runId) {
        store.finishRun(runKey, agentRunTail(result.messages));
      }
    } catch (e) {
      if (currentRun === runId && (e as Error).name !== 'AbortError') {
        store.rollbackRun(runKey);
        store.error = (e as Error).message || '请求失败';
      }
    } finally {
      if (currentRun === runId) {
        store.busy = false;
        controller = null;
      }
    }
  }

  function abort(): void {
    const stoppedRun = runId;
    runId += 1;
    controller?.abort();
    controller = null;
    store.rollbackRun(String(stoppedRun), '已停止生成');
    store.error = '';
    store.busy = false;
    // 卡在“等待用户确认搜索”的流程也要放行，避免 Promise 悬挂
    store.cancelSearchConfirms();
  }

  function clear(): void {
    abort();
    store.clearMessages();
  }

  return { sendMessage, abort, clear };
}
