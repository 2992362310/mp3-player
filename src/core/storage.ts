/**
 * 本地存储统一封装
 * 提供类型安全的 localStorage 读写，支持 JSON 序列化
 */

const PREFIX = 'tingge_';

export const storage = {
  get<T>(key: string, defaultValue: T): T {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      if (raw === null) return defaultValue;
      return JSON.parse(raw) as T;
    } catch {
      return defaultValue;
    }
  },

  set<T>(key: string, value: T): void {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch (e) {
      console.error(`[Storage] 保存 ${key} 失败:`, e);
    }
  },

  remove(key: string): void {
    try {
      localStorage.removeItem(PREFIX + key);
    } catch (e) {
      console.error(`[Storage] 删除 ${key} 失败:`, e);
    }
  },

  clear(): void {
    try {
      const keys = Object.keys(localStorage);
      keys.forEach((k) => {
        if (k.startsWith(PREFIX)) localStorage.removeItem(k);
      });
    } catch (e) {
      console.error('[Storage] 清空失败:', e);
    }
  },
};

export default storage;
