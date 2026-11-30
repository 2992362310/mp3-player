/**
 * 每日推荐核心逻辑（纯函数，便于测试）。
 *
 * 目标：根据用户的听歌口味，确定性地挑出当天要搜索的关键词。
 * 同一天（同一日期 + 同一口味池）结果稳定；换一天或手动「换一批」则换一组。
 */

/** 听歌口味画像 */
export interface TasteProfile {
  /** 常听歌手（已按播放次数降序） */
  topArtists: string[];
  /** 收藏歌曲的歌手 */
  favoriteArtists: string[];
  /** 最近播放的歌手 */
  recentArtists: string[];
  /** 搜索历史关键词 */
  searchKeywords: string[];
}

/** 当天推荐计划 */
export interface DailyPlan {
  /** YYYY-MM-DD */
  date: string;
  /** 要搜索的关键词（已按权重与当天随机排布） */
  keywords: string[];
  /** 口味来源：taste = 有个人口味；hot = 用热门词兜底 */
  source: 'taste' | 'hot';
}

/** 生成 YYYY-MM-DD 日期键 */
export function dateKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** FNV-1a 字符串哈希，作为伪随机数种子 */
export function hashString(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32：小巧、确定性的伪随机数发生器 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 确定性洗牌，不修改原数组 */
export function seededShuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function pushUnique(list: string[], seen: Set<string>, value: string) {
  const v = normalize(value);
  if (!v) return;
  const key = v.toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  list.push(v);
}

/**
 * 构建口味关键词候选池，按权重排序：
 * 常听歌手 > 收藏歌手 > 最近播放歌手 > 搜索历史。
 */
export function buildTastePool(profile: TasteProfile): string[] {
  const pool: string[] = [];
  const seen = new Set<string>();
  profile.topArtists.forEach((a) => pushUnique(pool, seen, a));
  profile.favoriteArtists.forEach((a) => pushUnique(pool, seen, a));
  profile.recentArtists.forEach((a) => pushUnique(pool, seen, a));
  profile.searchKeywords.forEach((k) => pushUnique(pool, seen, k));
  return pool;
}

/**
 * 生成当天的推荐计划。
 *
 * - 有个人口味时：约 70% 关键词来自口味池，其余用热门词做探索，避免天天重复。
 * - 无个人口味时：全部使用热门词兜底，保证冷启动也有内容。
 * - salt 用于「换一批」：同一天不同 salt 得到不同结果。
 */
export function buildDailyPlan(
  profile: TasteProfile,
  fallbackKeywords: readonly string[],
  count: number,
  now = new Date(),
  salt = 0,
): DailyPlan {
  const date = dateKey(now);
  const random = mulberry32(hashString(`${date}:${salt}`));
  const tastePool = buildTastePool(profile);
  const hotPool = fallbackKeywords.filter(
    (k) => !tastePool.some((t) => t.toLowerCase() === k.toLowerCase()),
  );
  const source: 'taste' | 'hot' = tastePool.length > 0 ? 'taste' : 'hot';

  const tasteQuota = source === 'taste' ? Math.max(1, Math.ceil(count * 0.7)) : 0;
  const tastePick = seededShuffle(tastePool, random).slice(0, tasteQuota);
  const hotPick = seededShuffle(hotPool, random).slice(0, count - tastePick.length);
  const keywords = seededShuffle([...tastePick, ...hotPick], random);

  return { date, keywords, source };
}
