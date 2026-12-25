import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { LRUCache } from 'lru-cache'
import api from '../api'
import { APP_CONFIG } from '../config'

/**
 * 封面尺寸档位。
 *
 * 后端有四套缩略图：112px（`get_song_cover` / `get_song_covers_batch`）、
 * 200px（`get_song_cover_large`）、256px（`get_song_cover_rail`，左侧封面栏专用）
 * 和 512px（`get_song_cover_xlarge`）。
 * 列表行内图标是 40 CSS px（Retina 2x = 80 物理像素），用 200px 的图会多传 4-8 倍数据、
 * 多解码数倍像素；
 * 专辑 / 歌单卡片会涨到 200px 以上，用 200px 的图则会被放大而发糊。
 */
export type CoverSize = 'small' | 'large' | 'rail' | 'xlarge'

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

/** 仅供测试：模拟 LRU 单条淘汰（不走整体清缓存代际），验证 retained 保留逻辑。 */
export function evictCoverForTests(path: string, size: CoverSize): void {
  coverCache.delete(coverCacheKey(path, size))
}

export function setCachedCover(path: string, size: CoverSize, data: string): void {
  coverCache.set(coverCacheKey(path, size), data)
  // 批量预取会在同一轮同步写入多张封面：合并到微任务里只通知一次，
  // 避免 N 个已挂载列表项每写一张都触发一次全量订阅回调。
  scheduleCoverNotification()
}

/**
 * 封面缓存代际：每次整体清缓存递增。旧代际的在途请求返回后不得写缓存、
 * 不得通知订阅、不得覆盖新代际的 fetched/settled 状态。
 */
let epoch = 0

/** 订阅侧读取的代际修订号：clear 后递增，供 hook 检测「缓存被整体重置」并重取当前封面。 */
let coverRevision = 0

export function getCoverRevision(): number {
  return coverRevision
}

/** 清空封面缓存（扫描 / 换曲库后调用），并通知订阅者刷新 */
export function clearCoverCache(): void {
  epoch += 1
  coverCache.clear()

  // 在途单请求：移除登记（旧 promise 继续自然回落，结果按代际丢弃）；
  // 尚未启动的排队任务直接兑现 null，避免清缓存后 promise 永久悬挂。
  pendingRequests.clear()
  for (const size of Object.keys(requestQueues) as CoverSize[]) {
    for (const queued of requestQueues[size]) queued.resolve(null)
    requestQueues[size] = []
  }

  // 预取定时器与队列：清缓存后不再触发旧路径的批量请求，挂起的预取承诺兑现 null。
  if (prefetchTimer !== null) {
    clearTimeout(prefetchTimer)
    prefetchTimer = null
  }
  for (const entry of prefetchQueue.values()) entry.resolve(null)
  prefetchQueue.clear()

  coverRevision += 1
  notifyCoverSubscribers()
}

// ---- 缓存变更通知（供 useSyncExternalStore 订阅）----
const coverSubscribers = new Set<() => void>()

function notifyCoverSubscribers() {
  for (const cb of coverSubscribers) cb()
}

let coverNotifyScheduled = false

function scheduleCoverNotification() {
  if (coverNotifyScheduled) return
  coverNotifyScheduled = true
  queueMicrotask(() => {
    coverNotifyScheduled = false
    notifyCoverSubscribers()
  })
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

/**
 * 单张封面请求并发上限：低性能笔记本上一次性并发过多 512px 解码会阻塞主线程，
 * 限制在 4 路（网格虚拟化后本来也只挂载视口附近卡片）。
 */
const MAX_CONCURRENT_REQUESTS: Record<CoverSize, number> = {
  small: 6,
  large: 3,
  rail: 4,
  xlarge: 4,
}
const activeRequests: Record<CoverSize, number> = { small: 0, large: 0, rail: 0, xlarge: 0 }
interface QueuedCoverRequest {
  run: () => void
  resolve: (value: string | null) => void
}
/** 单尺寸排队上限：快速滚过大量卡片时丢弃最旧的未开始请求，避免陈旧任务堆积 */
const MAX_QUEUED_REQUESTS = 32
const requestQueues: Record<CoverSize, QueuedCoverRequest[]> = {
  small: [],
  large: [],
  rail: [],
  xlarge: [],
}

function pumpRequestQueue(size: CoverSize): void {
  while (activeRequests[size] < MAX_CONCURRENT_REQUESTS[size] && requestQueues[size].length > 0) {
    // 后进先出：快速滚动时优先服务当前视口最新挂载的卡片，旧卡片排队任务随后被上限淘汰
    const queued = requestQueues[size].pop()
    queued?.run()
  }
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
        : size === 'rail'
          ? api.getSongCoverRail
          : api.getSongCoverXLarge

  // 发起时记录代际：清缓存后旧代际晚到结果不写缓存、不覆盖新代际状态
  const requestEpoch = epoch
  const promise = new Promise<string | null>((resolve) => {
    const run = () => {
      activeRequests[size] += 1
      Promise.resolve()
        .then(() => fetcher(path))
        .then((cover) => {
          if (epoch === requestEpoch) {
            if (cover) setCachedCover(path, size, cover)
          }
          resolve(cover)
        })
        .catch((e) => {
          console.error('Failed to load song cover:', path, e)
          resolve(null)
        })
        .finally(() => {
          activeRequests[size] -= 1
          pumpRequestQueue(size)
        })
    }
    if (activeRequests[size] < MAX_CONCURRENT_REQUESTS[size]) run()
    else {
      const queue = requestQueues[size]
      if (queue.length >= MAX_QUEUED_REQUESTS) {
        const dropped = queue.shift()
        dropped?.resolve(null)
      }
      queue.push({ run, resolve })
    }
  })

  trackPendingRequest(path, size, promise)
  return promise
}

/** 后端批量接口的单次上限，与 `MAX_BATCH_SIZE` 保持一致 */
const COVER_BATCH_SIZE = 100

/** 预取调度的收尾防抖窗口：滚动停顿约 70ms 后只为最终可见行发一次批量请求 */
const PREFETCH_DEBOUNCE_MS = 70

let prefetchTimer: ReturnType<typeof setTimeout> | null = null
/** path -> 挂起 promise 与 resolver；挂起期间让 SongItem 的单张请求复用它 */
interface PrefetchEntry {
  promise: Promise<string | null>
  resolve: (value: string | null) => void
}
const prefetchQueue = new Map<string, PrefetchEntry>()

/**
 * 批量预取小缩略图（列表滚动时调用）。
 *
 * 逐行各自请求会为每一行发一次 IPC；这里把短时间内的可见行合并成一次
 * `get_song_covers_batch`，把「每屏 N 次往返」降到「1 次」。
 *
 * 关键：入队时立刻登记 pending promise。SongList 在 useLayoutEffect 里调用本函数，
 * 早于 SongItem 的 useEffect 单张请求，因此刚滚入视口的行会直接等待合并后的批量结果，
 * 而不是先发出 N 个单张请求把 IPC 队列堵住（快速滚动时缩略图迟迟不补齐的根因）。
 */
export function prefetchCovers(paths: string[], options?: { replacePending?: boolean }): void {
  const wanted = options?.replacePending ? new Set(paths.filter(Boolean)) : null
  // 列表快速滚动：新一次可见集合到达时，丢弃上一次尚未发出的陈旧路径，
  // 避免把拖拽途中扫过的几百首歌全部送给后端批量生成缩略图。
  if (wanted) {
    for (const [path, entry] of prefetchQueue) {
      if (wanted.has(path)) continue
      prefetchQueue.delete(path)
      const pendingKey = coverCacheKey(path, 'small')
      if (pendingRequests.get(pendingKey) === entry.promise) pendingRequests.delete(pendingKey)
      entry.resolve(null)
    }
  }

  let added = false
  for (const path of paths) {
    if (!path) continue
    if (coverCache.has(coverCacheKey(path, 'small'))) continue
    if (pendingRequests.has(coverCacheKey(path, 'small'))) continue
    if (prefetchQueue.has(path)) continue
    let resolve!: (value: string | null) => void
    const promise = new Promise<string | null>((r) => {
      resolve = r
    })
    prefetchQueue.set(path, { promise, resolve })
    trackPendingRequest(path, 'small', promise)
    added = true
  }

  if (!added) return
  // 纯 trailing 防抖：每次新的可见集合都重置计时器，滚动停下后才发请求；
  // 若持续滚动，prefetchQueue 已被 replacePending 裁剪为最新可见集合，不会积压。
  if (prefetchTimer !== null) clearTimeout(prefetchTimer)
  prefetchTimer = setTimeout(() => {
    prefetchTimer = null
    const entries = Array.from(prefetchQueue.entries())
    prefetchQueue.clear()
    if (entries.length === 0) return
    const batch = entries.map(([path]) => path)
    for (let i = 0; i < batch.length; i += COVER_BATCH_SIZE) {
      const chunk = batch.slice(i, i + COVER_BATCH_SIZE)
      const chunkEntries = entries.slice(i, i + COVER_BATCH_SIZE)
      void fetchCoverBatch(chunk).finally(() => {
        for (const [path, entry] of chunkEntries) {
          entry.resolve(getCachedCover(path, 'small') ?? null)
        }
      })
    }
  }, PREFETCH_DEBOUNCE_MS)
}

async function fetchCoverBatch(paths: string[]): Promise<void> {
  if (paths.length === 0) return

  // 批量请求发起时记录代际：清缓存后旧批次晚到结果不写缓存
  const batchEpoch = epoch
  const batchPromise = api
    .getSongCoversBatch(paths)
    .then((covers) => {
      if (epoch === batchEpoch) {
        for (const [path, cover] of Object.entries(covers)) {
          setCachedCover(path, 'small', cover)
        }
      }
      return null
    })
    .catch((e) => {
      console.error('Failed to prefetch song covers:', e)
      return null
    })

  // 批量请求在途期间，新挂载的行也直接等这批结果（已有占位 promise 不覆盖）
  for (const path of paths) {
    if (!pendingRequests.has(coverCacheKey(path, 'small'))) {
      trackPendingRequest(path, 'small', batchPromise)
    }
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
  // 代际修订号：clearCoverCache 后递增，用来判断「缓存被整体重置」并丢弃 retained 旧图重取
  const revision = useSyncExternalStore(subscribeCoverCache, getCoverRevision)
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
  const generationRef = useRef(revision)
  // 代际变化（整体清缓存 / 换曲库）：丢弃 retained 旧图，不把上一代封面继续当最终结果
  if (generationRef.current !== revision) {
    generationRef.current = revision
    retainedRef.current = null
  }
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
  const [generation, setGeneration] = useState(revision)

  // 代际变化：清掉旧的 settled 结论，触发下面的加载 effect 按新代际重新请求
  useEffect(() => {
    if (generation !== revision) {
      setGeneration(revision)
      setSettledKey(null)
    }
  }, [revision, generation])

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
      // 旧代际晚到结果不提交新代际状态（避免清缓存后旧请求把 isLoading/isSettled 写成旧结论）
      if (!cancelled && generation === revision) {
        setIsLoading(false)
        setSettledKey(key)
      }
    })

    return () => {
      cancelled = true
    }
  }, [path, size, enabled, generation, revision])

  return {
    cover: cover ?? null,
    isLoading,
    isSettled: cacheKey != null && settledKey === cacheKey,
    revision,
  }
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
  const { cover, isLoading, isSettled, revision } = useSongCover(path, size, enabled)
  const lastCoverRef = useRef<string | null>(null)
  const revisionRef = useRef(revision)
  // 代际变化（整体清缓存）：同样丢弃保留的上一张，不卡住旧图
  if (revisionRef.current !== revision) {
    revisionRef.current = revision
    lastCoverRef.current = null
  }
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
