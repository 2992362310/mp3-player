import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  audioExtensionFromUrl,
  downloadBlob,
  downloadUrl,
  safeFileName,
} from './download';

const OriginalURL = globalThis.URL;

type AnchorStub = {
  href: string;
  download: string;
  rel: string;
  target: string;
  style: { display: string };
  click: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
};

let anchor: AnchorStub;
let createObjectURL: ReturnType<typeof vi.fn>;
let revokeObjectURL: ReturnType<typeof vi.fn>;

describe('download utils', () => {
  beforeEach(() => {
    anchor = {
      href: '',
      download: '',
      rel: '',
      target: '',
      style: { display: '' },
      click: vi.fn(),
      remove: vi.fn(),
    };
    vi.stubGlobal('document', {
      createElement: vi.fn(() => anchor),
      body: { appendChild: vi.fn() },
    });

    createObjectURL = vi.fn(() => 'blob:test');
    revokeObjectURL = vi.fn();
    class MockURL extends OriginalURL {}
    (MockURL as unknown as Record<string, unknown>).createObjectURL = createObjectURL;
    (MockURL as unknown as Record<string, unknown>).revokeObjectURL = revokeObjectURL;
    vi.stubGlobal('URL', MockURL);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('清理文件名中的路径分隔符和非法字符', () => {
    expect(safeFileName('  ..  ')).toBe('music');
    expect(safeFileName('  . 专辑/歌:曲?  ')).toBe('专辑_歌_曲_');
  });

  it('按 URL、MIME、原始文件名顺序推断扩展名', () => {
    expect(audioExtensionFromUrl('https://example.com/a.mp3?token=1')).toBe('mp3');
    expect(audioExtensionFromUrl('https://example.com/download', 'audio/flac')).toBe('flac');
    expect(audioExtensionFromUrl('blob:https://example.com/uuid', '', 'song.WAV')).toBe('wav');
    expect(audioExtensionFromUrl('https://example.com/stream')).toBe('mp3');
  });

  it('保存 Blob 时创建并释放临时链接', () => {
    const blob = new Blob(['audio']);

    downloadBlob(blob, 'song.mp3');

    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(anchor.href).toBe('blob:test');
    expect(anchor.download).toBe('song.mp3');
    expect(anchor.click).toHaveBeenCalledOnce();
    expect(anchor.remove).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test');
  });

  it('远端资源可读时保存为文件', async () => {
    const blob = new Blob(['audio']);
    const blobMock = vi.fn().mockResolvedValue(blob);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: blobMock }));

    await expect(downloadUrl('https://example.com/a.m4a', 'a.m4a')).resolves.toBe('saved');
    expect(anchor.download).toBe('a.m4a');
    expect(anchor.click).toHaveBeenCalledOnce();
  });

  it('跨域不可读时回退为打开链接', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(downloadUrl('https://example.com/a.mp3', 'a.mp3')).resolves.toBe('opened');
    expect(anchor.href).toBe('https://example.com/a.mp3');
    expect(anchor.target).toBe('_blank');
    expect(anchor.rel).toBe('noopener noreferrer');
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('HTTP 明确失败时不静默回退', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));

    await expect(downloadUrl('https://example.com/missing.mp3', 'missing.mp3'))
      .rejects.toThrow('HTTP 404');
    expect(anchor.click).not.toHaveBeenCalled();
  });
});
