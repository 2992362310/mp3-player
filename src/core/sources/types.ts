/**
 * 音源插件类型定义
 * 用于定义音乐源插件的标准接口
 */

/**
 * 歌曲信息
 */
export interface Song {
  /** 歌曲ID */
  id: string | number;
  /** 歌曲名称 */
  title: string;
  /** 歌手名称 */
  artist: string;
  /** 专辑名称 */
  album?: string;
  /** 封面图片 */
  cover?: string;
  /** 时长（秒） */
  duration?: number;
  /** 音源ID */
  sourceId: string;
  /** 原始数据（供插件内部使用） */
  raw?: Record<string, unknown>;
}

/**
 * 歌单信息
 */
export interface Playlist {
  /** 歌单ID */
  id: string | number;
  /** 歌单名称 */
  title: string;
  /** 封面图片 */
  cover?: string;
  /** 描述 */
  description?: string;
  /** 播放量 */
  playCount?: number;
  /** 歌曲数量 */
  trackCount?: number;
  /** 创建者 */
  creator?: string;
  /** 音源ID */
  sourceId: string;
  /** 原始数据 */
  raw?: Record<string, unknown>;
}

/**
 * 歌词信息
 */
export interface Lyric {
  /** 原始歌词文本 */
  text: string;
  /** 翻译歌词 */
  translation?: string;
  /** 解析后的歌词行 [{time: 0, text: "..."}] */
  lines?: LyricLine[];
}

/**
 * 歌词行
 */
export interface LyricLine {
  /** 时间（秒） */
  time: number;
  /** 歌词文本 */
  text: string;
  /** 翻译 */
  translation?: string;
}

/**
 * 播放地址信息
 */
export interface PlayUrl {
  /** 播放地址 */
  url: string;
  /** 音质 */
  quality?: 'low' | 'medium' | 'high' | 'lossless';
  /** 文件大小（字节） */
  size?: number;
  /** 格式 */
  format?: string;
}

/**
 * 搜索结果
 */
export interface SearchResult {
  /** 歌曲列表 */
  songs: Song[];
  /** 是否有更多 */
  hasMore?: boolean;
  /** 总数 */
  total?: number;
}

/**
 * 排行榜
 */
export interface Ranking {
  /** 排行榜ID */
  id: string | number;
  /** 排行榜名称 */
  title: string;
  /** 封面图片 */
  cover?: string;
  /** 描述 */
  description?: string;
  /** 歌曲列表 */
  songs?: Song[];
  /** 音源ID */
  sourceId: string;
}

/**
 * 推荐内容
 */
export interface Recommend {
  /** 推荐歌单 */
  playlists?: Playlist[];
  /** 推荐歌曲 */
  songs?: Song[];
  /** 新歌 */
  newSongs?: Song[];
  /** 排行榜 */
  rankings?: Ranking[];
}

/**
 * 搜索参数
 */
export interface SearchParams {
  /** 关键词 */
  keyword: string;
  /** 页码（从1开始） */
  page?: number;
  /** 每页数量 */
  pageSize?: number;
  /** 搜索类型 */
  type?: 'song' | 'album' | 'artist' | 'playlist';
  /** 取消信号 */
  signal?: AbortSignal;
}

/**
 * 音源插件配置
 */
export interface SourceConfig {
  /** 插件ID（唯一标识） */
  id: string;
  /** 插件名称 */
  name: string;
  /** 插件图标（Iconify图标名或URL） */
  icon: string;
  /** 主题色 */
  color?: string;
  /** 描述 */
  description?: string;
  /** 版本 */
  version?: string;
  /** 作者 */
  author?: string;
  /** 是否启用 */
  enabled?: boolean;
  /** 优先级（数字越大优先级越高） */
  priority?: number;
  /** 是否走 GD 聚合 API（用于套用 GD 的限流策略） */
  usesGdApi?: boolean;
  /** 支持的功能 */
  features?: SourceFeatures;
}

/**
 * 音源支持的功能
 */
export interface SourceFeatures {
  /** 搜索歌曲 */
  search?: boolean;
  /** 获取播放地址 */
  playUrl?: boolean;
  /** 获取歌词 */
  lyric?: boolean;
  /** 获取推荐 */
  recommend?: boolean;
  /** 获取排行榜 */
  ranking?: boolean;
  /** 获取歌单详情 */
  playlistDetail?: boolean;
  /** 获取歌手信息 */
  artistInfo?: boolean;
  /** 获取专辑信息 */
  albumInfo?: boolean;
  /** 搜索歌手 */
  searchArtist?: boolean;
  /** 搜索专辑 */
  searchAlbum?: boolean;
  /** 搜索歌单 */
  searchPlaylist?: boolean;
}

/** 自定义音源字段映射：只支持普通点号路径，不允许表达式或代码 */
export interface CustomSourceMapping {
  /** 歌曲数组在响应中的路径，空字符串表示响应本身是数组 */
  listPath: string;
  /** 歌曲 ID 在单项中的路径 */
  idPath: string;
  /** 歌名在单项中的路径 */
  titlePath: string;
  /** 歌手在单项中的路径 */
  artistPath: string;
  /** 专辑在单项中的路径 */
  albumPath?: string;
  /** 封面在单项中的路径 */
  coverPath?: string;
  /** 时长（秒）在单项中的路径 */
  durationPath?: string;
  /** 播放地址在单项中的路径 */
  playUrlPath?: string;
  /** 歌词文本在单项中的路径 */
  lyricPath?: string;
  /** 总数在响应中的路径 */
  totalPath?: string;
}

/** 用户通过 Agent 添加的声明式 HTTP 音源配置（纯 JSON，不含函数） */
export interface CustomSourceConfig {
  /** 实际音源 id，统一以 custom_ 开头，避免覆盖内置音源 */
  id: string;
  /** 展示名称 */
  name: string;
  /** 搜索地址模板，支持 {keyword} / {page} / {pageSize} / {apiKey} */
  searchUrl: string;
  /** 播放地址模板，支持 {id} / {url} / {apiKey}；playUrlPath 优先 */
  playUrlTemplate?: string;
  /** 歌词地址模板，支持 {id} / {apiKey} */
  lyricUrlTemplate?: string;
  /** 字段映射 */
  mapping: CustomSourceMapping;
  /** 附加请求头 */
  headers?: Record<string, string>;
  /** API Key：备份时不导出，导入时保留本机值 */
  apiKey?: string;
  /** API Key 放在 header 还是 query，默认 header */
  apiKeyIn?: 'header' | 'query';
  /** header 名或 query 参数名，默认 Authorization / apiKey */
  apiKeyName?: string;
  /** header 值前缀，默认 Bearer ；传空字符串表示原样发送 */
  apiKeyPrefix?: string;
  /** 是否启用 */
  enabled?: boolean;
  /** 优先级，默认 20 */
  priority?: number;
  /** 单次请求超时毫秒，默认 8000 */
  timeoutMs?: number;
}

/**
 * 音源插件接口
 * 所有音源插件必须实现此接口
 */
export interface ISourcePlugin extends SourceConfig {
  /**
   * 搜索
   * @param params 搜索参数
   */
  search(params: SearchParams): Promise<SearchResult>;

  /**
   * 获取播放地址
   * @param song 歌曲信息
   * @param quality 音质
   */
  getPlayUrl(song: Song, quality?: string): Promise<PlayUrl>;

  /**
   * 获取歌词
   * @param song 歌曲信息
   */
  getLyric?(song: Song): Promise<Lyric>;

  /**
   * 获取推荐内容
   */
  getRecommend?(): Promise<Recommend>;

  /**
   * 获取专辑歌曲
   * @param albumId 专辑ID
   */
  getAlbumSongs?(albumId: string | number): Promise<Song[]>;

  /**
   * 初始化插件（可选）
   */
  init?(): Promise<void>;

  /**
   * 销毁插件（可选）
   */
  destroy?(): Promise<void>;
}

/**
 * 音源插件构造器类型
 */
export type SourcePluginConstructor = new () => ISourcePlugin;
