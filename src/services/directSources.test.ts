import { describe, expect, it } from 'vitest';
import {
  parseKugouPlayUrl,
  parseKugouSearch,
  parseQQPlayUrl,
  parseQQSearch,
  qqFilename,
  unwrapJsonp,
} from './directSources';

describe('JSONP 解包', () => {
  it('解出 callback(...) 内的 JSON', () => {
    const raw = 'cb123({"status":1,"data":{"total":9}});';
    expect(unwrapJsonp(raw)).toBe('{"status":1,"data":{"total":9}}');
  });

  it('已是纯 JSON 时原样返回', () => {
    expect(unwrapJsonp('  {"a":1}  ')).toBe('{"a":1}');
  });
});

describe('酷狗直连解析', () => {
  it('解析搜索结果并过滤无 FileHash 的项', () => {
    const result = parseKugouSearch({
      data: {
        total: 2,
        lists: [
          {
            FileHash: 'HASH1',
            SongName: '千山万水',
            SingerName: '周杰伦',
            AlbumName: '测试专辑',
            Duration: 247,
          },
          { SongName: '缺 Hash' },
        ],
      },
    });

    expect(result.total).toBe(2);
    expect(result.songs).toHaveLength(1);
    expect(result.songs[0]).toMatchObject({
      id: 'HASH1',
      title: '千山万水',
      artist: '周杰伦',
      album: '测试专辑',
      duration: 247,
      sourceId: 'kugou-direct',
    });
  });

  it('播放地址：成功时返回 url，失败时返回空串', () => {
    expect(
      parseKugouPlayUrl({ status: 1, errcode: 0, url: 'https://cdn/a.mp3' }),
    ).toBe('https://cdn/a.mp3');
    expect(parseKugouPlayUrl({ status: 0, err_code: 20010, data: [] })).toBe('');
    expect(parseKugouPlayUrl({ status: 1, errcode: -1, url: 'x' })).toBe('');
  });
});

describe('QQ 直连解析', () => {
  const searchPayload = {
    req: {
      code: 0,
      data: {
        body: {
          song: {
            list: [
              {
                mid: '0009Fn7J0J4mWO',
                name: '孤勇者',
                singer: [{ name: '陈奕迅' }, { name: ' somebody' }],
                album: { name: '孤勇者专辑' },
                interval: 240,
              },
              { name: '缺 mid' },
            ],
          },
        },
      },
    },
  };

  it('解析搜索结果：拼接歌手名、过滤无 mid 项', () => {
    const result = parseQQSearch(searchPayload);
    expect(result.songs).toHaveLength(1);
    expect(result.songs[0]).toMatchObject({
      id: '0009Fn7J0J4mWO',
      title: '孤勇者',
      artist: '陈奕迅, somebody',
      album: '孤勇者专辑',
      duration: 240,
      sourceId: 'qq-direct',
    });
  });

  it('播放地址：result=0 时把 purl 拼到 CDN 域名', () => {
    const url = parseQQPlayUrl({
      sip: ['http://aqqmusic.tc.qq.com/', 'http://sjy6.stream.qqmusic.qq.com/'],
      midurlinfo: [
        { result: 0, purl: 'M500abc.mp3?guid=1&vkey=xxx' },
      ],
    });
    expect(url).toBe(
      'http://aqqmusic.tc.qq.com/M500abc.mp3?guid=1&vkey=xxx',
    );
  });

  it('播放地址：优先 https CDN', () => {
    const url = parseQQPlayUrl({
      sip: ['http://a.qq.com/', 'https://b.qq.com/'],
      midurlinfo: [{ result: 0, purl: 'M500abc.mp3' }],
    });
    expect(url).toBe('https://b.qq.com/M500abc.mp3');
  });

  it('播放地址：VIP/下架曲目（result≠0 或空 purl）返回空串', () => {
    expect(
      parseQQPlayUrl({ midurlinfo: [{ result: 104003, purl: '' }] }),
    ).toBe('');
    expect(parseQQPlayUrl({ midurlinfo: [{ result: 0, purl: '' }] })).toBe('');
    expect(parseQQPlayUrl({})).toBe('');
  });

  it('生成 QQ filename：低音质 M500，其余 M800', () => {
    expect(qqFilename('MID', 'low')).toBe('M500MIDMID.mp3');
    expect(qqFilename('MID', 'high')).toBe('M800MIDMID.mp3');
    expect(qqFilename('MID')).toBe('M800MIDMID.mp3');
  });
});
