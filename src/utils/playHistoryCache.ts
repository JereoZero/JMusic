import type { PlayHistory } from '../api'

/**
 * 播放历史视图的模块级缓存：切走再切回时先用上次结果渲染，后台静默刷新，避免每次挂载都闪骨架。
 * 通过代际号防止清空历史 / 恢复备份后，还在途的旧请求把过期列表写回缓存。
 */
let cachedPlayHistory: PlayHistory[] | null = null
let cacheRevision = 0

export function getCachedPlayHistory(): PlayHistory[] | null {
  return cachedPlayHistory
}

export function getPlayHistoryCacheRevision(): number {
  return cacheRevision
}

/**
 * 写入缓存；expectedRevision 与当前代际不一致时丢弃（缓存已被重置）。
 * @returns 是否写入成功
 */
export function writePlayHistoryCache(
  data: PlayHistory[],
  expectedRevision: number = cacheRevision
): boolean {
  if (expectedRevision !== cacheRevision) return false
  cachedPlayHistory = data
  return true
}

/** 显式失效入口：清空历史、恢复曲库备份或需要强制重新拉取时调用 */
export function resetPlayHistoryCache(): void {
  cachedPlayHistory = null
  cacheRevision += 1
}
