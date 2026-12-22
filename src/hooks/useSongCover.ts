import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { LRUCache } from 'lru-cache'
import api from '../api'
import { APP_CONFIG } from '../config'

/**
 * 封面尺寸档位。
 *
 * 后端有三套缩略图：112px（`get_song_cover` / `get_song_covers_batch`）、
 * 200px（`get_song_cover_large`）和 512px（`get_song_cover_xlarge`）。
 * 列表行内图标是 40 CSS px（Retina 2x = 80 物理像素），用 200px 的图会多传 4-8 倍数据、
 * 多解码数倍像素；
 * 专辑 / 歌单卡片会涨到 200px 以上，用 200px 的图则会被放大而发糊。
 */
export type CoverSize = 'small' | 'large' | 'xlarge'

/**
 * 封面缓存。**同一个 LRU 同时服务两种尺寸**，因此键必须带尺寸前缀
 * （见 [`coverCacheKey`]）——否则播放器背景（large）与列表行内（small）会互相覆盖：
 * 要么播放器拿到模糊的小图，要么列表白白持有大图。
 */
const coverCache = new LRUCache<string, string>({
  max: APP_CONFIG.player.coverCacheSize,
  ttl: APP_CONFIG.player.coverCacheTTL,
})

/** 拼接带尺寸的缓存键。所有读写缓存的入口都必须经过它。 */
function coverCacheKey(path: string, size: CoverSize): string {
  return `${size}:${path}`
}

export function getCachedCover(path: string, size: CoverSize): string | undefined {
  return coverCache.get(coverCacheKey(path, size))
}

export function setCachedCover(path: string, size: CoverSize, data: string): void {
  coverCache.set(coverCacheKey(path, size), data)
  // 通知所有订阅者重新读取缓存 —— 批量预取写入后，已挂载的列表项据此自动显示封面
  notifyCoverSubscribers()
}

/** 清空封面缓存（扫描 / 换曲库后调用），并通知订阅者刷新 */
export function clearCoverCache(): void {
  coverCache.clear()
  notifyCoverSubscribers()
}

// ---- 缓存变更通知（供 useSyncExternalStore 订阅）----
const coverSubscribers = new Set<() => void>()

function notifyCoverSubscribers() {
  for (const cb of coverSubscribers) cb()
}

function subscribeCoverCache(cb: () => void): () => void {
  coverSubscribers.add(cb)
  return () => {
    coverSubscribers.delete(cb)
  }
}

/** in-flight 请求去重，键同样带尺寸（不同尺寸是不同的请求，不能互相复用结果） */
const pendingRequests = new Map<string, Promise<string | null>>()

/**
 * 返回指定 path+size 的 in-flight 请求（若有）。
 * 供 coverStore 与批量预取复用，避免同一张图被重复请求。
 */
export function getPendingCoverRequest(
  path: string,
  size: CoverSize = 'small'
): Promise<string | null> | null {
  return pendingRequests.get(coverCacheKey(path, size)) ?? null
}

/** 登记一个 in-flight 请求（带自动清理），返回该请求 */
function trackPendingRequest(path: string, size: CoverSize, promise: Promise<string | null>) {
  const key = coverCacheKey(path, size)
  pendingRequests.set(key, promise)
  void promise.finally(() => {
    // 只有仍是自己时才删除，避免覆盖后误删新请求
    if (pendingRequests.get(key) === promise) pendingRequests.delete(key)
  })
}

/** 发起单张封面请求（尺寸对应不同后端命令），成功即写缓存 */
function requestCover(path: string, size: CoverSize): Promise<string | null> {
  const key = coverCacheKey(path, size)
  const existing = pendingRequests.get(key)
  if (existing) return existing

  const fetcher =
    size === 'small'
      ? api.getSongCover
      : size === 'large'
        ? api.getSongCoverLarge
        : api.getSongCoverXLarge

  const promise = fetcher(path)
    .then((cover) => {
      if (cover) setCachedCover(path, size, cover)
      return cover
    })
    .catch((e) => {
      console.error('Failed to load song cover:', path, e)
      return null
    })

  trackPendingRequest(path, size, promise)
  return promise
}

/** 后端批量接口的单次上限，与 `MAX_BATCH_SIZE` 保持一致 */
const COVER_BATCH_SIZE = 100

/** 预取调度的合并窗口：滚动过程中最多每 60ms 发一次批量请求 */
const PREFETCH_DEBOUNCE_MS = 60

let prefetchTimer: ReturnType<typeof setTimeout> | null = null
const prefetchQueue = new Set<string>()

/**
 * 批量预取小缩略图（列表滚动时调用）。
 *
 * 逐行各自请求会为每一行发一次 IPC；这里把短时间内的可见行合并成一次
 * `get_song_covers_batch`，把「每屏 N 次往返」降到「1 次」。
 *
 * 已在缓存中、或已有 in-flight 请求的路径会被跳过 —— 因此 `SongItem` 里
 * 各自的单张请求也不会与预取重复发同一个文件。
 */
export function prefetchCovers(paths: string[]): void {
  for (const path of paths) {
    if (!path) continue
    if (coverCache.has(coverCacheKey(path, 'small'))) continue
    if (pendingRequests.has(coverCacheKey(path, 'small'))) continue
    prefetchQueue.add(path)
  }

  if (prefetchQueue.size === 0 || prefetchTimer) return

  prefetchTimer = setTimeout(() => {
    prefetchTimer = null
    const batch = Array.from(prefetchQueue)
    prefetchQueue.clear()
    for (let i = 0; i < batch.length; i += COVER_BATCH_SIZE) {
      void fetchCoverBatch(batch.slice(i, i + COVER_BATCH_SIZE))
    }
  }, PREFETCH_DEBOUNCE_MS)
}

async function fetchCoverBatch(paths: string[]): Promise<void> {
  if (paths.length === 0) return

  // 先占位 pending：让这期间 SongItem 的单张请求直接复用这次批量结果，
  // 而不是各自再发一次 IPC
  const batchPromise = api
    .getSongCoversBatch(paths)
    .then((covers) => {
      for (const [path, cover] of Object.entries(covers)) {
        setCachedCover(path, 'small', cover)
      }
      return null
    })
    .catch((e) => {
      console.error('Failed to prefetch song covers:', e)
      return null
    })

  for (const path of paths) {
    trackPendingRequest(path, 'small', batchPromise)
  }

  await batchPromise
}

/**
 * 订阅某首歌的封面（默认 112px 小图，供列表行内使用）。
 *
 * 用 `useSyncExternalStore` 订阅缓存：批量预取写入缓存后，已经挂载的行会自动
 * 重新读取并显示封面 —— 不需要"预取完成事件"这类广播机制。
 * 由于 snapshot 是「该 path 的缓存值」，缓存中其他 path 变化不会让本行重渲染。
 *
 * 播放器大图/背景请走 `coverStore`（它请求 200px 并做取色）。
 *
 * @param enabled 为 false 时不发起请求（已缓存的封面仍会直接返回）。
 *   网格卡片用它做「进入视口才加载」，避免一次性为全部专辑生成高清缩略图。
 */
export function useSongCover(path: string | undefined, size: CoverSize = 'small', enabled = true) {
  const cacheKey = path ? coverCacheKey(path, size) : null
  const cachedCover = useSyncExternalStore(subscribeCoverCache, () =>
    path ? getCachedCover(path, size) : undefined
  )
  // 全局 LRU 的容量有限：浏览大量专辑 / 歌单时，早先加载过的封面会被淘汰。
  // 已挂载的卡片必须继续显示自己已经拿到的封面，否则缓存淘汰会触发重渲染，
  // 图片瞬间掉回占位图；而加载 effect 的依赖没变又不会重新请求，看起来就像
  // “上下滚几次后专辑图再也出不来，只能重新打开页面”。这里为当前挂载实例
  // 保留最近一次成功拿到的同 path+size 封面，缓存淘汰不影响显示；重新挂载
  // 时仍会正常回源请求。
  const retainedRef = useRef<{ key: string; cover: string } | null>(null)
  if (cacheKey && cachedCover) {
    retainedRef.current = { key: cacheKey, cover: cachedCover }
  }
  const retainedCover =
    cacheKey && retainedRef.current?.key === cacheKey ? retainedRef.current.cover : undefined
  const cover = cachedCover ?? retainedCover
  const [isLoading, setIsLoading] = useState(false)
  // 记录「哪个 path+size 已经得到确定结果（有封面或确认无封面）」。
  // 切歌后的首帧里 isLoading 仍可能是上一首的 false；调用方必须用 isSettled
  // 判断当前歌曲是否真的加载完毕，避免把上一首的完成状态当成新歌无封面。
  const [settledKey, setSettledKey] = useState<string | null>(() =>
    cacheKey && cover ? cacheKey : null
  )

  useEffect(() => {
    if (!path || !enabled) {
      setIsLoading(false)
      if (!path) setSettledKey(null)
      return
    }
    const key = coverCacheKey(path, size)
    // 已缓存：无需请求（也不显示 loading）
    if (getCachedCover(path, size)) {
      setIsLoading(false)
      setSettledKey(key)
      return
    }

    let cancelled = false
    setIsLoading(true)
    void requestCover(path, size).finally(() => {
      if (!cancelled) {
        setIsLoading(false)
        setSettledKey(key)
      }
    })

    return () => {
      cancelled = true
    }
  }, [path, size, enabled])

  return { cover: cover ?? null, isLoading, isSettled: cacheKey != null && settledKey === cacheKey }
}

/**
 * 播放器 / mini 用的封面：切歌时在新歌封面加载完成前保留上一张，
 * 避免中间闪一下「无专辑图」占位图标；只有当前歌曲加载完毕且确实没有封面时，
 * 才返回 null 让调用方显示占位图。
 */
export function useRetainedSongCover(
  path: string | undefined,
  size: CoverSize = 'small',
  enabled = true
) {
  const { cover, isLoading, isSettled } = useSongCover(path, size, enabled)
  const lastCoverRef = useRef<string | null>(null)
  const currentPath = path ?? null

  if (!currentPath) {
    lastCoverRef.current = null
  } else if (cover) {
    lastCoverRef.current = cover
  } else if (isSettled) {
    lastCoverRef.current = null
  }

  return {
    cover: currentPath ? (cover ?? lastCoverRef.current) : null,
    isLoading,
    isSettled,
  }
}
