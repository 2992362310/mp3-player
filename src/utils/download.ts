/** 浏览器文件下载工具：本地 Blob 直接保存，远端优先保存，失败时回退打开链接 */

export type DownloadOutcome = 'saved' | 'opened';

const EXTENSION_MAP: Record<string, string> = {
  mp4: 'm4a',
  mpeg: 'mp3',
  'x-m4a': 'm4a',
  'x-wav': 'wav',
  'x-flac': 'flac',
  wave: 'wav',
};

const MIME_MAP: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/opus': 'opus',
};

class DownloadHttpError extends Error {
  constructor(public readonly status: number) {
    super(`HTTP ${status}`);
    this.name = 'DownloadHttpError';
  }
}

function stripControlChars(value: string): string {
  return Array.from(value)
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code > 31 && code !== 127;
    })
    .join('');
}

/** 清洗跨平台文件名，避免路径分隔符和控制字符 */
export function safeFileName(value: string, fallback = 'music'): string {
  let cleaned = stripControlChars(String(value || ''))
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .trim();

  if (cleaned.length > 100) cleaned = cleaned.slice(0, 100).trimEnd();
  return cleaned || fallback;
}

function normalizeExtension(value: string): string {
  const ext = value.toLowerCase().replace(/[^a-z0-9]/g, '');
  return EXTENSION_MAP[ext] || ext;
}

/** 推断下载音频扩展名，优先 URL 后缀，其次 MIME 和原始文件名 */
export function audioExtensionFromUrl(
  url: string,
  mimeType = '',
  originalFileName = '',
): string {
  const path = String(url || '').split(/[?#]/)[0];
  const fromUrl = normalizeExtension(path.split('.').pop() || '');
  if (/^[a-z0-9]{2,5}$/.test(fromUrl)) return fromUrl;

  const mime = MIME_MAP[String(mimeType || '').toLowerCase()];
  if (mime) return mime;

  const fromName = normalizeExtension(String(originalFileName || '').split('.').pop() || '');
  if (/^[a-z0-9]{2,5}$/.test(fromName)) return fromName;

  return 'mp3';
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body?.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function downloadText(text: string, fileName: string, mimeType = 'text/plain;charset=utf-8'): void {
  downloadBlob(new Blob([text], { type: mimeType }), fileName);
}

function openInNewTab(url: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.click();
}

/**
 * 下载远端资源。能读取为 Blob 时直接保存；跨域 CORS 拒绝读取时回退打开链接，
 * 让用户用浏览器菜单另存为 HTTP 服务端明确报错时不静默回退。
 */
export async function downloadUrl(url: string, fileName: string): Promise<DownloadOutcome> {
  try {
    const response = await fetch(url, { credentials: 'omit' });
    if (!response.ok) throw new DownloadHttpError(response.status);
    const blob = await response.blob();
    downloadBlob(blob, fileName);
    return 'saved';
  } catch (error) {
    if (error instanceof DownloadHttpError) throw error;
    openInNewTab(url);
    return 'opened';
  }
}
