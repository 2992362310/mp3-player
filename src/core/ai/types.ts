/**
 * AI Agent 核心类型
 * 后续新增能力时，按 AgentSkill 接口实现并注册到 SkillRegistry 即可，
 * 不需要改动 agent 主流程。
 */

import type { CustomSourceConfig, Song } from '../sources/types';
import type { AppTheme, ThemeCustomize } from '../theme';

/** OpenAI 兼容的 function tool 定义 */
export interface AgentToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

/** 模型返回的 tool call */
export interface AgentToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

/** 对话消息（OpenAI chat completions 格式） */
export interface AgentMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: AgentToolCall[];
  tool_call_id?: string;
  /** 工具消息对应的 skill 名称，便于界面展示 */
  name?: string;
  /** UI 层稳定标识，不发送给模型 */
  id?: string;
  /** 所属运行批次，不发送给模型 */
  runId?: string;
  /** 流式生成中的占位消息，不发送给模型 */
  streaming?: boolean;
}

/** 去掉仅供 UI 使用的字段，避免把运行态元数据发给模型 */
export function toWireMessage(message: AgentMessage): AgentMessage {
  const wire: AgentMessage = { role: message.role, content: message.content };
  if (message.tool_calls?.length) wire.tool_calls = message.tool_calls;
  if (message.tool_call_id) wire.tool_call_id = message.tool_call_id;
  if (message.name) wire.name = message.name;
  return wire;
}

/** 一次模型调用的结果 */
export interface ChatCompletionResult {
  message: AgentMessage;
  finishReason: string | null;
}

/** 流式返回时回调当前已累计的完整消息快照 */
export type AgentPartialCallback = (message: AgentMessage) => void;

/** 模型客户端抽象：便于替换实现与单元测试 */
export interface AgentChatClient {
  chat(
    messages: AgentMessage[],
    tools: AgentToolDefinition[],
    signal?: AbortSignal,
    onPartial?: AgentPartialCallback,
  ): Promise<ChatCompletionResult>;
}

export interface AgentPlaylistSummary {
  id: string;
  name: string;
  count: number;
}

export interface AgentSongStat {
  title: string;
  artist: string;
  count: number;
}

export interface AgentArtistStat {
  name: string;
  count: number;
}

export interface AgentLyricLine {
  time: number;
  text: string;
  translation?: string;
}

/** skill 执行时可访问的播放器能力 */
export interface AgentSkillContext {
  /** 当前运行取消信号，skill 内发起的副作用应尊重该信号 */
  signal?: AbortSignal;
  player: {
    currentSong: Song | null;
    isPlaying: boolean;
    queue: Song[];
    favorites: Song[];
    recentPlays: Song[];
    setPlaying(playing: boolean): void;
    toggleFavorite(song: Song): void;
  };
  search: {
    keyword: string;
    sourceId: string;
    results: Song[];
    filteredResults: Song[];
    /** 标记当前播放队列来自搜索结果，触底加载的新歌才会接进去 */
    markQueueFromSearch(): void;
  };
  actions: {
    /** 只读检查：本次运行是否还能发起在线搜索，或该关键词是否已搜索过 */
    canSearch(keyword?: string): boolean;
    /** 返回 false 表示本次运行的搜索预算已用完或请求已取消 */
    searchSongs(keyword: string, signal?: AbortSignal): Promise<boolean>;
    /**
     * 在线搜索前请求用户确认（在线 API 有配额限制）。
     * 返回 true 表示用户允许，false 表示拒绝或已取消。
     */
    confirmOnlineSearch(keyword: string): Promise<boolean>;
    /** 通用二次确认：用于测试自定义音源等真实网络副作用 */
    confirmAction(title: string, message: string): Promise<boolean>;
    playFromList(songs: Song[], song: Song): void;
    playNext(): void;
    playPrevious(): void;
    togglePlay(): void;
    /** 搜索后切到发现页展示结果 */
    revealResults(): void;
  };
  /** 自定义音源管理能力（运行时配置，不执行用户代码） */
  sources: {
    list(): CustomSourceConfig[];
    add(config: CustomSourceConfig): CustomSourceConfig;
    update(id: string, patch: Partial<CustomSourceConfig>): CustomSourceConfig;
    remove(id: string): boolean;
    enable(id: string, enabled: boolean): boolean;
    test(id: string, signal?: AbortSignal): Promise<{ count: number; total?: number; sample: string }>;
  };
  playlists: {
    items: AgentPlaylistSummary[];
    create(name: string): string | null;
    addCurrentSong(playlistId: string): boolean;
    play(playlistId: string): boolean;
  };
  sleepTimer: {
    active: boolean;
    formattedRemaining: string;
    start(minutes: number): void;
    stop(): void;
  };
  stats: {
    totalPlays: number;
    totalHours: number;
    uniqueSongs: number;
    uniqueArtists: number;
    topSongs: AgentSongStat[];
    topArtists: AgentArtistStat[];
  };
  lyrics: {
    currentIndex: number;
    lines: AgentLyricLine[];
  };
  /** skill 执行时可访问的界面与主题能力 */
  ui: {
    theme: AppTheme;
    customize: ThemeCustomize;
    backgroundOpacity: number;
    setTheme(theme: AppTheme): void;
    patchCustomize(patch: Partial<ThemeCustomize>): void;
    setBackgroundOpacity(value: number): void;
  };
}

/** 可被 agent 调用的 skill */
export interface AgentSkill {
  name: string;
  description: string;
  /** JSON Schema，按 OpenAI function calling 格式填写 */
  parameters: Record<string, unknown>;
  /** 查询类工具可开启同轮同参复用；控制类工具必须保持 false */
  dedupe?: boolean;
  execute(args: Record<string, unknown>, context: AgentSkillContext): Promise<string> | string;
}
