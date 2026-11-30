/**
 * 轻量 JSONP 请求
 *
 * listen1 直连音源用 JSONP 绕过平台接口的 CORS 限制：
 * 动态插入 <script>，服务端把 JSON 包在 callback(...) 里返回。
 *
 * 约束：
 * - 只能发 GET
 * - 依赖服务端支持 callback 参数（QQ musicu.fcg / 酷狗 songsearch 已实测支持）
 * - 无法自定义 Referer，因此歌词接口（需 y.qq.com Referer）不可用
 */

/** JSONP 全局回调挂载点 */
const JSONP_ROOT = globalThis as unknown as Record<string, unknown>;

let callbackSeq = 0;

function nextCallbackName(): string {
  callbackSeq += 1;
  return `__moyun_jsonp_${Date.now()}_${callbackSeq}`;
}

export interface JsonpOptions {
  /** 回调参数名，默认 callback */
  callbackParam?: string;
  /** 额外的 query 参数（如 QQ 的 data JSON 字符串） */
  extraParams?: Record<string, string>;
  /** 超时毫秒，默认 10000 */
  timeout?: number;
  /** 取消信号 */
  signal?: AbortSignal;
  /** script 的 referrerPolicy，默认 no-referrer（避免泄露本页地址） */
  referrerPolicy?: ReferrerPolicy;
}

/** 构造带 JSONP 回调参数的 URL（便于测试） */
export function buildJsonpUrl(
  base: string,
  params: Record<string, string>,
  callbackName: string,
  callbackParam = 'callback',
): string {
  const url = new URL(base);
  Object.entries(params).forEach(([key, value]) => {
    url.searchParams.set(key, value);
  });
  url.searchParams.set(callbackParam, callbackName);
  return url.toString();
}

/**
 * 发起 JSONP 请求，返回服务端回调里携带的数据。
 * 超时、脚本加载失败、取消都会 reject，并清理 DOM/全局回调。
 */
export function jsonp<T>(url: string, options: JsonpOptions = {}): Promise<T> {
  const {
    callbackParam = 'callback',
    extraParams,
    timeout = 10000,
    signal,
    referrerPolicy = 'no-referrer',
  } = options;

  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('请求已取消', 'AbortError'));
      return;
    }

    const callbackName = nextCallbackName();
    const script = document.createElement('script');
    const timer = { id: 0 };
    let settled = false;

    const cleanup = () => {
      if (timer.id) window.clearTimeout(timer.id);
      delete JSONP_ROOT[callbackName];
      script.remove();
      signal?.removeEventListener('abort', onAbort);
    };

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn();
    };

    function onAbort() {
      finish(() => reject(new DOMException('请求已取消', 'AbortError')));
    }

    JSONP_ROOT[callbackName] = (data: T) => {
      finish(() => resolve(data));
    };

    script.onerror = () => {
      finish(() => reject(new Error('JSONP 请求失败')));
    };

    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    timer.id = window.setTimeout(() => {
      finish(() => reject(new Error('JSONP 请求超时')));
    }, timeout);

    // 追加额外参数与回调参数：支持已有的 query string
    const target = new URL(url, window.location.href);
    Object.entries(extraParams || {}).forEach(([key, value]) => {
      target.searchParams.set(key, value);
    });
    target.searchParams.set(callbackParam, callbackName);
    script.src = target.toString();
    script.async = true;
    script.referrerPolicy = referrerPolicy;
    document.head.appendChild(script);
  });
}
