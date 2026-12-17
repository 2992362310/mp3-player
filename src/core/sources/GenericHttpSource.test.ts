import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CustomSourceConfig, Song } from './types';
import {
  GenericHttpSource,
  normalizeCustomSourceId,
  sanitizeCustomSourceForBackup,
  validateCustomSourceConfig,
} from './GenericHttpSource';

function baseConfig(): CustomSourceConfig {
  return {
    id: 'my-source',
    name: '我的音源',
    searchUrl: 'https://example.com/search?q={keyword}&page={page}',
    mapping: {
      listPath: 'data.items',
      idPath: 'id',
      titlePath: 'title',
      artistPath: 'artist',
      playUrlPath: 'url',
      totalPath: 'data.total',
    },
  };
}

describe('GenericHttpSource 配置校验', () => {
  it('统一为 custom_ 前缀并拒绝空 ID', () => {
    expect(normalizeCustomSourceId('My Source')).toBe('custom_my-source');
    expect(normalizeCustomSourceId('custom_abc')).toBe('custom_abc');
    expect(() => normalizeCustomSourceId('  ')).toThrow('音源 ID 不能为空');
  });

  it('拒绝非 http(s) 地址和表达式式字段路径', () => {
    expect(() => validateCustomSourceConfig({
      ...baseConfig(),
      searchUrl: 'javascript:alert(1)',
    })).toThrow('只支持 http 或 https');
    expect(() => validateCustomSourceConfig({
      ...baseConfig(),
      mapping: { ...baseConfig().mapping, idPath: 'items[0].id' },
    })).toThrow('普通字段路径');
  });

  it('要求配置播放地址来源', () => {
    const config = baseConfig();
    delete config.mapping.playUrlPath;
    expect(() => validateCustomSourceConfig(config)).toThrow('playUrlTemplate');
  });

  it('备份导出会移除 apiKey', () => {
    const config = { ...baseConfig(), apiKey: 'secret' };
    expect(sanitizeCustomSourceForBackup(config).apiKey).toBe('');
    expect(config.apiKey).toBe('secret');
  });
});

describe('GenericHttpSource 请求链路', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('按字段映射解析搜索结果，并把 apiKey 放进请求头', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          items: [{ id: '1', title: '稻香', artist: '周杰伦', url: 'https://cdn.example/1.mp3' }],
          total: 12,
        },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const source = new GenericHttpSource({ ...baseConfig(), apiKey: 'secret' });
    const result = await source.search({ keyword: '周杰伦', page: 2, pageSize: 5 });

    expect(result.songs).toHaveLength(1);
    expect(result.songs[0]).toMatchObject({
      id: '1',
      title: '稻香',
      artist: '周杰伦',
      sourceId: 'custom_my-source',
    });
    expect(result.hasMore).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://example.com/search?q=%E5%91%A8%E6%9D%B0%E4%BC%A6&page=2');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret');
  });

  it('支持把 apiKey 放进查询参数', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => ({
      ok: true,
      status: 200,
      json: async () => ({ data: { items: [] } }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const source = new GenericHttpSource({
      ...baseConfig(),
      searchUrl: 'https://example.com/search?q={keyword}',
      apiKey: 'secret',
      apiKeyIn: 'query',
      apiKeyName: 'token',
    });
    await source.search({ keyword: 'test' });

    expect(fetchMock.mock.calls[0][0]).toBe('https://example.com/search?q=test&token=secret');
  });

  it('播放地址优先用映射字段，缺失时回退 URL 模板', async () => {
    const config = baseConfig();
    const source = new GenericHttpSource({
      ...config,
      playUrlTemplate: 'https://example.com/stream/{id}',
    });
    const mapped: Song = {
      id: '1',
      title: '稻香',
      artist: '周杰伦',
      sourceId: source.id,
      raw: { url: 'https://cdn.example/1.mp3' },
    };
    const fallback: Song = {
      id: '2',
      title: '晴天',
      artist: '周杰伦',
      sourceId: source.id,
    };

    await expect(source.getPlayUrl(mapped, 'high')).resolves.toEqual({
      url: 'https://cdn.example/1.mp3',
      quality: 'high',
    });
    await expect(source.getPlayUrl(fallback, 'low')).resolves.toEqual({
      url: 'https://example.com/stream/2',
      quality: 'low',
    });
  });

  it('歌词字段可解析成时间轴', async () => {
    const config = baseConfig();
    config.mapping.lyricPath = 'lrc';
    const source = new GenericHttpSource(config);
    const song: Song = {
      id: '1',
      title: '稻香',
      artist: '周杰伦',
      sourceId: source.id,
      raw: { lrc: '[00:12.00]小时候\n[00:20.00]听着歌' },
    };

    const lyric = await source.getLyric(song);
    expect(lyric.lines?.[0]).toMatchObject({ time: 12, text: '小时候' });
  });
});
