/**
 * 「随机热播」权重规则：
 * - 基础权重 1 份
 * - 播放次数 > 50：权重 2 份
 * - 播放次数 > 200：权重 3 份（封顶）
 */
export const HOT_PLAY_WEIGHT_TIER_1 = 50
export const HOT_PLAY_WEIGHT_TIER_2 = 200
export const HOT_PLAY_WEIGHT_MAX = 3

export type HotPlayWeight = 1 | 2 | 3

export function getHotPlayWeight(playCount: number): HotPlayWeight {
  if (!Number.isFinite(playCount) || playCount <= HOT_PLAY_WEIGHT_TIER_1) return 1
  if (playCount <= HOT_PLAY_WEIGHT_TIER_2) return 2
  return HOT_PLAY_WEIGHT_MAX
}

/**
 * 不放回的加权随机排列（Efraimidis–Spirakis 算法）：
 * 为每首歌生成 key = U^(1 / weight)，按 key 从大到小排序。
 * 权重越大的歌排在越前面的概率越高，同时保持顺序的随机性；
 * 复杂度 O(n log n)，大曲库也不会像逐次轮盘抽签那样出现 O(n²)。
 */
export function weightedShuffle<T>(
  items: T[],
  weightOf: (item: T) => number,
  random: () => number = Math.random
): T[] {
  if (items.length <= 1) return [...items]
  return items
    .map((item) => {
      const weight = Math.max(1, weightOf(item))
      // Math.random() 落在 [0, 1)，限制到正数范围避免 0 参与开方
      const u = Math.min(Math.max(random(), Number.MIN_VALUE), 1)
      return { item, key: Math.pow(u, 1 / weight) }
    })
    .sort((a, b) => b.key - a.key)
    .map((entry) => entry.item)
}
