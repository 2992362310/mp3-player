/**
 * 配置驱动的 HTTP 音源插件
 * 用户通过 Agent 提供接口模板与字段映射，不执行任何用户代码。
 */

import type {
  CustomSourceConfig,
  ISourcePlugin,
  Lyric,
  PlayUrl,
  SearchParams,
  SearchResult,
  Song,
} from './types';
import { parseLrc } from '../local/parseLrc';

const PLACEHOLDER = /\{(keyword|page|pageSize|id|url|apiKey)\}/g;
const PATH_SEGMENT = /^[A-Za-z0-9_-]+$/;
const DEFAULT_TIMEOUT = 8000;

export function normalizeCustomSourceId(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  if (!slug) throw new Error('音源 ID 不能为空，且需包含字母或数字');
  return slug.startsWith('custom_') ? slug : `custom_${slug}`;
}

function validatePath(value: unknown, label: string, required = true): string {
  if (value === undefined || value === null || value === '') {
    if (required) throw new Error(`${label}不能为空`);
    return '';
  }
  if (typeof value !== 'string') throw new Error(`${label}必须是字符串路径`);
  const parts = value.split('.');
  if (parts.some((part) => !PATH_SEGMENT.test(part))) {
    throw new Error(`${label}只支持普通字段路径，例如 data.items.title`);
  }
  return value;
}

function validateUrlTemplate(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label}不能为空`);
  const sample = value.trim().replace(PLACEHOLDER, (_match, key: string) => (
    key === 'keyword' ? 'test' : key === 'apiKey' ? 'key' : '1'
  ));
  let url: URL;
  try {
    url = new URL(sample);
  } catch {
    throw new Error(`${label}不是合法的 URL`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${label}只支持 http 或 https`);
  }
  if (url.username || url.password) {
    throw new Error(`${label}不能包含用户名和密码`);
  }
  return value.trim();
}

export function validateCustomSourceConfig(input: CustomSourceConfig): CustomSourceConfig {
  if (!input || typeof input !== 'object') throw new Error('音源配置必须是对象');
  const id = normalizeCustomSourceId(String(input.id || ''));
  const name = String(input.name || '').trim();
  if (!name) throw new Error('音源名称不能为空');

  const mapping = input.mapping;
  if (!mapping || typeof mapping !== 'object') throw new Error('字段映射不能为空');
  const normalizedMapping = {
    listPath: validatePath(mapping.listPath, '歌曲列表路径', false),
    idPath: validatePath(mapping.idPath, '歌曲 ID 路径'),
    titlePath: validatePath(mapping.titlePath, '歌名路径'),
    artistPath: validatePath(mapping.artistPath, '歌手路径'),
    ...(mapping.albumPath ? { albumPath: validatePath(mapping.albumPath, '专辑路径', false) } : {}),
    ...(mapping.coverPath ? { coverPath: validatePath(mapping.coverPath, '封面路径', false) } : {}),
    ...(mapping.durationPath ? { durationPath: validatePath(mapping.durationPath, '时长路径', false) } : {}),
    ...(mapping.playUrlPath ? { playUrlPath: validatePath(mapping.playUrlPath, '播放地址路径', false) } : {}),
    ...(mapping.lyricPath ? { lyricPath: validatePath(mapping.lyricPath, '歌词路径', false) } : {}),
    ...(mapping.totalPath ? { totalPath: validatePath(mapping.totalPath, '总数路径', false) } : {}),
  };

  const playUrlPath = normalizedMapping.playUrlPath || '';
  const playUrlTemplate = input.playUrlTemplate?.trim() || '';
  if (!playUrlPath && !playUrlTemplate) {
    throw new Error('需要配置 playUrlPath 或 playUrlTemplate 才能播放');
  }
  if (playUrlTemplate) validateUrlTemplate(playUrlTemplate, '播放地址模板');
  if (input.lyricUrlTemplate) validateUrlTemplate(input.lyricUrlTemplate, '歌词地址模板');

  const headers = input.headers || {};
  if (typeof headers !== 'object' || Array.isArray(headers)) throw new Error('请求头必须是对象');
  for (const [key, value] of Object.entries(headers)) {
    if (!key.trim() || typeof value !== 'string') throw new Error('请求头格式不正确');
  }

  const timeoutMs = Number(input.timeoutMs ?? DEFAULT_TIMEOUT);
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
    throw new Error('超时时间需在 1000 到 30000 毫秒之间');
  }
  const priority = Number(input.priority ?? 20);
  if (!Number.isFinite(priority)) throw new Error('优先级必须是数字');

  const apiKeyIn = input.apiKeyIn === 'query' ? 'query' : 'header';
  return {
    ...input,
    id,
    name,
    searchUrl: validateUrlTemplate(input.searchUrl, '搜索地址'),
    ...(playUrlTemplate ? { playUrlTemplate } : {}),
    ...(input.lyricUrlTemplate ? { lyricUrlTemplate: input.lyricUrlTemplate.trim() } : {}),
    mapping: normalizedMapping,
    headers,
    apiKeyIn,
    apiKeyName: String(input.apiKeyName || (apiKeyIn === 'query' ? 'apiKey' : 'Authorization')),
    apiKeyPrefix: input.apiKeyPrefix === undefined ? 'Bearer ' : input.apiKeyPrefix,
    enabled: input.enabled !== false,
    priority,
    timeoutMs,
  };
}

/** 备份导出时移除密钥，避免自定义音源凭据随文件泄露 */
export function sanitizeCustomSourceForBackup(config: CustomSourceConfig): CustomSourceConfig {
  return { ...config, apiKey: '' };
}

function getPath(value: unknown, path: string): unknown {
  if (!path) return value;
  return path.split('.').reduce<unknown>((current, segment) => {
    if (!current || typeof current !== 'object') return undefined;
    return (current as Record<string, unknown>)[segment];
  }, value);
}

function readText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function readNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

/** 把用户填写的 JSON 配置转成标准 ISourcePlugin */
export class GenericHttpSource implements ISourcePlugin {
  readonly id: string;
  readonly name: string;
  readonly icon = 'music';
  readonly color = '#7c6cf0';
  readonly description: string;
  readonly version = '1.0';
  readonly author = '用户自定义';
  readonly usesGdApi = false;
  readonly priority: number;
  readonly enabled: boolean;
  readonly features = {
    search: true,
    playUrl: true,
    lyric: false,
  };

  private readonly config: CustomSourceConfig;

  constructor(config: CustomSourceConfig) {
    this.config = validateCustomSourceConfig(config);
    this.id = this.config.id;
    this.name = this.config.name;
    this.description = `自定义 HTTP 音源：${this.config.searchUrl}`;
    this.priority = this.config.priority ?? 20;
    this.enabled = this.config.enabled !== false;
    this.features.lyric = Boolean(this.config.lyricUrlTemplate || this.config.mapping.lyricPath);
  }

  private buildUrl(template: string, values: Record<string, string | number>): string {
    const usesApiKeyPlaceholder = template.includes('{apiKey}');
    const replacements: Record<string, string | number> = {
      ...values,
      apiKey: usesApiKeyPlaceholder ? this.config.apiKey || '' : '',
    };
    let url = template.replace(PLACEHOLDER, (_match, key: string) => (
      encodeURIComponent(String(replacements[key] ?? ''))
    ));
    if (
      !usesApiKeyPlaceholder
      && this.config.apiKey
      && this.config.apiKeyIn === 'query'
    ) {
      const name = encodeURIComponent(this.config.apiKeyName || 'apiKey');
      const separator = url.includes('?') ? '&' : '?';
      url = `${url}${separator}${name}=${encodeURIComponent(this.config.apiKey)}`;
    }
    return url;
  }

  private requestHeaders(accept: string): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: accept,
      ...(this.config.headers || {}),
    };
    if (this.config.apiKey && this.config.apiKeyIn !== 'query') {
      const prefix = this.config.apiKeyPrefix ?? 'Bearer ';
      headers[this.config.apiKeyName || 'Authorization'] = `${prefix}${this.config.apiKey}`;
    }
    return headers;
  }

  private async fetchResponse(
    url: string,
    signal: AbortSignal | undefined,
    accept: string,
  ): Promise<Response> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.config.timeoutMs ?? DEFAULT_TIMEOUT);
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      const response = await fetch(url, {
        headers: this.requestHeaders(accept),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`音源请求失败（HTTP ${response.status}）`);
      return response;
    } catch (error) {
      if (timedOut) throw new Error(`音源请求超时（${this.config.timeoutMs ?? DEFAULT_TIMEOUT}ms）`);
      throw error;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  private async fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
    const response = await this.fetchResponse(url, signal, 'application/json');
    try {
      return await response.json();
    } catch {
      throw new Error('音源返回了无法解析的 JSON');
    }
  }

  private toSong(raw: unknown): Song | null {
    if (!raw || typeof raw !== 'object') return null;
    const mapping = this.config.mapping;
    const id = readText(getPath(raw, mapping.idPath));
    const title = readText(getPath(raw, mapping.titlePath));
    if (!id || !title) return null;
    return {
      id,
      title,
      artist: readText(getPath(raw, mapping.artistPath)) || '未知歌手',
      ...(mapping.albumPath ? { album: readText(getPath(raw, mapping.albumPath)) } : {}),
      ...(mapping.coverPath ? { cover: readText(getPath(raw, mapping.coverPath)) } : {}),
      ...(mapping.durationPath
        ? { duration: readNumber(getPath(raw, mapping.durationPath)) }
        : {}),
      sourceId: this.id,
      raw: raw as Record<string, unknown>,
    };
  }

  async search(params: SearchParams): Promise<SearchResult> {
    const page = params.page || 1;
    const pageSize = params.pageSize || 20;
    const url = this.buildUrl(this.config.searchUrl, {
      keyword: params.keyword,
      page,
      pageSize,
    });
    const data = await this.fetchJson(url, params.signal);
    const rawList = getPath(data, this.config.mapping.listPath);
    const list = Array.isArray(rawList) ? rawList : [];
    const songs = list
      .map((item) => this.toSong(item))
      .filter((song): song is Song => Boolean(song));
    const total = this.config.mapping.totalPath
      ? readNumber(getPath(data, this.config.mapping.totalPath))
      : undefined;
    return {
      songs,
      ...(total !== undefined ? { total } : {}),
      ...(total !== undefined ? { hasMore: page * pageSize < total } : {}),
    };
  }

  async getPlayUrl(song: Song, quality?: string): Promise<PlayUrl> {
    const path = this.config.mapping.playUrlPath;
    const rawUrl = path ? readText(getPath(song.raw || {}, path)) : '';
    if (rawUrl) {
      return { url: rawUrl, quality: quality as PlayUrl['quality'] };
    }
    if (this.config.playUrlTemplate) {
      const url = this.buildUrl(this.config.playUrlTemplate, {
        id: song.id,
        url: rawUrl,
      });
      return { url, quality: quality as PlayUrl['quality'] };
    }
    throw new Error(`自定义音源「${this.name}」缺少播放地址`);
  }

  async getLyric(song: Song): Promise<Lyric> {
    const path = this.config.mapping.lyricPath;
    let text = path ? readText(getPath(song.raw || {}, path)) : '';
    if (!text && this.config.lyricUrlTemplate) {
      const url = this.buildUrl(this.config.lyricUrlTemplate, { id: song.id });
      const response = await this.fetchResponse(url, undefined, 'text/plain');
      text = await response.text();
    }
    if (!text) throw new Error(`自定义音源「${this.name}」没有返回歌词`);
    const lines = parseLrc(text);
    return {
      text,
      lines: lines.length > 0 ? lines : [{ time: 0, text }],
    };
  }
}

export default GenericHttpSource;
