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

const ALL_COVER_SIZES: readonly CoverSize[] = ['small', 'large', 'rail', 'xlarge']

/**
 * 封面缓存。**同一个 LRU 同时服务两种尺寸**，因此键必须带尺寸前缀
 * （见 [`coverCacheKey`]）——否则播放器背景（large）与列表行内（small）会互相覆盖：
 * 要么播放器拿到模糊的小图，要么列表白白持有大图。
 */
const coverCache = new LRUCache<string, string>({
  maxSize: APP_CONFIG.player.coverCacheMaxBytes,
  // base64 为单字节 ASCII；按字符串长度计预算，避免 xlarge 大图与 small 小图按同一条目数互相挤占
  sizeCalculation: (value) => Math.max(1, value.length),
  ttl: APP_CONFIG.player.coverCacheTTL,
  // 正在浏览/滚动的封面持续续期，不因「插入满 1 小时」在回滚时突然失效重载
  updateAgeOnGet: true,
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
/** 按路径的修订号：精确失效某路径的封面后递增，只让该路径的 hook 重取。 */
const pathRevisions = new Map<string, number>()

export function getCoverRevision(): number {
  return coverRevision
}

/** 路径级订阅快照：整体清缓存或该路径失效时都会变化 */
export function getCoverRevisionForPath(path: string): string {
  return `${coverRevision}:${pathRevisions.get(path) ?? 0}`
}

function getPathRevision(path: string): number {
  return pathRevisions.get(path) ?? 0
}

/** 清空封面缓存（扫描 / 换曲库后调用），并通知订阅者刷新 */
export function clearCoverCache(): void {
  epoch += 1
  coverCache.clear()

  // 在途单请求：移除登记（旧 promise 继续自然回落，结果按代际丢弃）；
  // 尚未启动的排队任务直接兑现 null，避免清缓存后 promise 永久悬挂。
  pendingRequests.clear()
  backgroundPendingKeys.clear()
  for (const size of Object.keys(requestQueues) as CoverSize[]) {
    for (const queued of requestQueues[size]) queued.resolve(null)
    requestQueues[size] = []
  }

  // 预取定时器与队列：清缓存后不再触发旧路径的批量请求，挂起的预取承诺兑现 null。
  for (const timer of Object.values(prefetchTimers)) {
    if (timer) clearTimeout(timer)
  }
  prefetchTimers = {}
  for (const entry of prefetchQueue.values()) entry.resolve(null)
  prefetchQueue.clear()
  pathRevisions.clear()

  coverRevision += 1
  notifyCoverSubscribers()
  notifyCoverCacheInvalidation(null)
}

/** 封面缓存被整体清空（null）或按路径精确失效时通知预热层重排受影响目标 */
export type CoverCacheInvalidationListener = (paths: readonly string[] | null) => void
const coverCacheInvalidationListeners = new Set<CoverCacheInvalidationListener>()

export function subscribeCoverCacheInvalidation(
  listener: CoverCacheInvalidationListener
): () => void {
  coverCacheInvalidationListeners.add(listener)
  return () => {
    coverCacheInvalidationListeners.delete(listener)
  }
}

function notifyCoverCacheInvalidation(paths: readonly string[] | null): void {
  for (const listener of Array.from(coverCacheInvalidationListeners)) {
    listener(paths)
  }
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
 * 当前正在执行的后台全库预热批次覆盖的 key 集合。
 * 可见卡片或前景窗口命中这些 key 时不等待整批后台结果，而是另发前景请求抢在它前面显示。
 */
const backgroundPendingKeys = new Set<string>()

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
  small: 8,
  large: 3,
  rail: 4,
  xlarge: 8,
}
const activeRequests: Record<CoverSize, number> = { small: 0, large: 0, rail: 0, xlarge: 0 }
interface QueuedCoverRequest {
  path: string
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
  // 后台整批预热可能包含几十张封面：可见卡片命中时不能被整批结果拖住，直接另发前景单张请求。
  if (existing) {
    if (!backgroundPendingKeys.has(key)) return existing
    // 该路径已转为前景单张请求在途，后续同路径请求复用新的前景 promise，不再重复绕过。
    backgroundPendingKeys.delete(key)
  }

  const fetcher =
    size === 'small'
      ? api.getSongCover
      : size === 'large'
        ? api.getSongCoverLarge
        : size === 'rail'
          ? api.getSongCoverRail
          : api.getSongCoverXLarge

  // 发起时记录全局与路径代际：清缓存/精确失效后旧代际晚到结果不写缓存、不覆盖新代际状态
  const requestEpoch = epoch
  const requestPathRevision = getPathRevision(path)
  const promise = new Promise<string | null>((resolve) => {
    const run = () => {
      activeRequests[size] += 1
      Promise.resolve()
        .then(() => fetcher(path))
        .then((cover) => {
          if (epoch === requestEpoch && getPathRevision(path) === requestPathRevision) {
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
      queue.push({ path, run, resolve })
    }
  })

  trackPendingRequest(path, size, promise)
  return promise
}

/**
 * 供 coverStore 等非 hook 调用方复用的单张封面请求入口：
 * 与 useSongCover 共享 pending 去重、并发队列与缓存写入，避免当前歌曲的 512px 封面被重复请求。
 */
export function requestSongCover(path: string, size: CoverSize = 'small'): Promise<string | null> {
  return requestCover(path, size)
}

/** 后端批量接口的单次上限，与 `MAX_BATCH_SIZE` 保持一致 */
const COVER_BATCH_SIZE = 100

/**
 * 单次实际发出的批量大小：小图载荷小、一次合并更快；512px 单张约 100KB+ base64，
 * 一屏网格窗口若整批等 40~50 张才返回，首张可见封面要等 300ms+。拆成小批并发请求，
 * 首批（含第一行可见卡片）先返回先显示，其余批次随后补齐。
 */
const PREFETCH_BATCH_SIZE: Record<CoverSize, number> = {
  small: COVER_BATCH_SIZE,
  large: 16,
  rail: 16,
  xlarge: 12,
}

/** 预取合批窗口：约一帧内到达的滚动事件合并为一批，首屏不再额外白等 24ms */
const PREFETCH_DEBOUNCE_MS = 8
/** 专辑 / 歌手网格 xlarge 预取窗口与列表共用一帧合批窗口 */
const GRID_PREFETCH_DEBOUNCE_MS = 8

let prefetchTimers: Partial<Record<CoverSize, ReturnType<typeof setTimeout>>> = {}
/** 前景窗口同时在途批量上限：当前可见窗口拆小批并发先返回，同时避免快速拖动时每帧堆积一批 */
const MAX_CONCURRENT_BATCHES: Record<CoverSize, number> = {
  small: 2,
  large: 2,
  rail: 2,
  xlarge: 2,
}
/** 后台整库预热最多 1 批在途，且前景有活时暂停发新批，保证显示任务始终有执行余量 */
const MAX_CONCURRENT_BACKGROUND_BATCHES = 1
const activeForegroundBatches: Record<CoverSize, number> = {
  small: 0,
  large: 0,
  rail: 0,
  xlarge: 0,
}
const activeBackgroundBatches: Record<CoverSize, number> = {
  small: 0,
  large: 0,
  rail: 0,
  xlarge: 0,
}
/** 在途批次满额时，剩余排队条目稍后自动补位；期间滚动 replacePending 仍可取消过时前景条目 */
const BATCH_FOLLOWUP_DELAY_MS = 16
/** `${size}:${path}` -> 挂起 promise 与 resolver；挂起期间让卡片的单张请求复用它 */
interface PrefetchEntry {
  size: CoverSize
  path: string
  promise: Promise<string | null>
  resolve: (value: string | null) => void
  /** 已被当前挂载的行 / 卡片复用：可见窗口切换时不得取消，否则会被打散成单张请求 */
  adopted?: boolean
  /** 后台低优先级预热：可见窗口切换时也不得取消，但批次刷新排在可见窗口与已挂载项之后 */
  background?: boolean
  /** 最近一次前景请求（可见窗口 / 挂载项）是否仍需要它；后台条目失宠后只降级不取消 */
  foreground?: boolean
  /** 后台全库预热批次允许后端做文件夹/同专辑封面回退，避免纯 cover.jpg 曲库预热拿不到图 */
  includeFallback?: boolean
  /** 冷启动首屏预载：按批量接口单次上限合批，避免 xlarge 被滚动窗口小批拆成多轮串行等待 */
  bulk?: boolean
}
const prefetchQueue = new Map<string, PrefetchEntry>()

/** 批次刷新优先级：当前可见窗口 > 已挂载复用 > 后台全库预热 */
function prefetchEntryPriority(entry: PrefetchEntry): number {
  if (entry.foreground) return 2
  return entry.adopted ? 1 : 0
}

/** 前景请求（可见窗口 / 侧栏悬停 / 挂载项）命中预热条目时提升本批优先级 */
function promotePrefetchEntry(entry: PrefetchEntry | undefined): void {
  if (!entry) return
  entry.foreground = true
}

/**
 * 按路径精确失效封面缓存（用于刷新选中歌曲、删除歌曲、路径迁移）：
 * - 仅删除给定路径在全部尺寸下的缓存、在途请求登记、排队任务与预取任务；
 * - 递增该路径的修订号，旧在途请求晚到后不得回写缓存；
 * - 订阅通知只让对应路径的 hook 重取，其他歌曲缓存保持有效。
 */
export function invalidateCachedCovers(paths: Iterable<string>): void {
  const targets = new Set<string>()
  for (const path of paths) {
    if (path) targets.add(path)
  }
  if (targets.size === 0) return

  for (const path of targets) {
    pathRevisions.set(path, getPathRevision(path) + 1)
    for (const size of ALL_COVER_SIZES) {
      const key = coverCacheKey(path, size)
      coverCache.delete(key)
      pendingRequests.delete(key)
      const queue = requestQueues[size]
      for (let i = queue.length - 1; i >= 0; i -= 1) {
        if (queue[i].path !== path) continue
        const [removed] = queue.splice(i, 1)
        removed.resolve(null)
      }
      const prefetchEntry = prefetchQueue.get(key)
      if (prefetchEntry) {
        prefetchQueue.delete(key)
        prefetchEntry.resolve(null)
      }
    }
  }
  notifyCoverSubscribers()
  notifyCoverCacheInvalidation(Array.from(targets))
}

/**
 * 批量预取封面（歌曲列表小缩略图 / 专辑与歌手网格 xlarge 封面共用）。
 *
 * 逐行各自请求会为每一行发一次 IPC；这里把短时间内的可见行合并成一次
 * `get_song_covers_batch` / `get_song_covers_batch_at_size`，把「每屏 N 次往返」
 * 降到「1 次」，并在后端用 rayon 并行生成缺失缩略图。
 *
 * 关键：入队时立刻登记 pending promise。SongList / 网格卡片在渲染后发起单张请求时，
 * 会直接等待合并后的批量结果，而不是先发出 N 个单张请求把 IPC 队列堵住。
 */
export function prefetchCovers(
  paths: string[],
  options?: {
    replacePending?: boolean
    size?: CoverSize
    background?: boolean
    fallback?: boolean
    /** 冷启动首屏预载：按后端批量接口上限（100）合批，而不是按滚动窗口小批串行 */
    bulk?: boolean
  }
): Promise<void> {
  const size = options?.size ?? 'small'
  const background = options?.background === true
  const includeFallback = options?.fallback === true
  const bulk = options?.bulk === true
  const wanted = options?.replacePending ? new Set(paths.filter(Boolean)) : null
  // 快速滚动：新一次可见集合到达时，丢弃上一次尚未发出的陈旧路径，
  // 避免把拖拽途中扫过的几百首歌全部送给后端批量生成缩略图；
  // 已挂载项采用的条目与后台预热批次保留，前者避免退化成单张 IPC，后者避免大曲库预热被滚动打断。
  if (wanted) {
    for (const [key, entry] of prefetchQueue) {
      if (entry.size !== size) continue
      if (wanted.has(entry.path)) {
        // 当前可见窗口命中后台预热条目：保留后台归属，只提升本批优先级
        if (entry.background) entry.foreground = true
        continue
      }
      if (entry.adopted || entry.background) {
        // 已挂载项与后台预热批次不取消；若之前被前景提升过，现在退回自身优先级
        entry.foreground = false
        continue
      }
      prefetchQueue.delete(key)
      if (pendingRequests.get(key) === entry.promise) pendingRequests.delete(key)
      entry.resolve(null)
    }
  }

  const waits: Array<Promise<string | null>> = []
  let added = false
  for (const path of paths) {
    if (!path) continue
    const key = coverCacheKey(path, size)
    if (coverCache.has(key)) continue
    const pending = pendingRequests.get(key)
    if (pending) {
      const queuedEntry = prefetchQueue.get(key)
      // 命中仍在途的后台整批预热：前景请求不能等整批返回，另建独立前景任务抢跑。
      const bypassBackgroundPending = backgroundPendingKeys.has(key) && !background && !queuedEntry
      if (!bypassBackgroundPending) {
        // 命中挂起/已排队的后台预热：前景请求（非 background）提升为高优先级
        if (!background) promotePrefetchEntry(queuedEntry)
        waits.push(pending)
        continue
      }
      // 该路径改由独立前景任务接管；后续同路径请求直接复用前景 promise，避免重复入队。
      backgroundPendingKeys.delete(key)
    }
    let resolve!: (value: string | null) => void
    const promise = new Promise<string | null>((r) => {
      resolve = r
    })
    prefetchQueue.set(key, {
      size,
      path,
      promise,
      resolve,
      background,
      foreground: !background,
      includeFallback,
      bulk,
    })
    trackPendingRequest(path, size, promise)
    waits.push(promise)
    added = true
  }

  if (added) {
    // 节流式合批（固定间隔）：滚动期间不清计时器，每隔约 8ms 就把当前最新可见集合发一批，
    // 而不是等滚动完全停下才发；持续滚动时 prefetchQueue 已被 replacePending 裁剪为最新集合，不会积压。
    schedulePrefetchFlush(size, size === 'small' ? PREFETCH_DEBOUNCE_MS : GRID_PREFETCH_DEBOUNCE_MS)
  }

  // 所有被请求路径（缓存命中/已挂起/新入队）都落定后返回，供首屏后的渐进预热按批控速，
  // 避免上一批尚未返回就继续塞入下一批导致后端并行池与 IPC 洪峰。
  return waits.length > 0 ? Promise.allSettled(waits).then(() => undefined) : Promise.resolve()
}

function schedulePrefetchFlush(size: CoverSize, delay: number): void {
  if (prefetchTimers[size]) return
  prefetchTimers[size] = setTimeout(() => {
    prefetchTimers[size] = undefined
    flushPrefetchQueue(size)
  }, delay)
}

function isForegroundPrefetchEntry(entry: PrefetchEntry): boolean {
  return entry.foreground === true || entry.adopted === true
}

function flushPrefetchQueue(size: CoverSize): void {
  const queuedEntries = Array.from(prefetchQueue.values()).filter((entry) => entry.size === size)
  if (queuedEntries.length === 0) return

  // 同一次刷新中先发当前可见窗口/已挂载项，再发后台全库预热；
  // 前台与后台使用独立并发槽位（后端后台批次走 4 路私有线程池），
  // 前台永远不会被后台挡住，后台也不会因持续滚动/切换而长期饿死导致未扫过的位置冷封面缺图。
  const ordered = queuedEntries
    .map((entry, index) => ({ entry, index }))
    .sort(
      (a, b) => prefetchEntryPriority(b.entry) - prefetchEntryPriority(a.entry) || a.index - b.index
    )
    .map(({ entry }) => entry)
  const foregroundEntries = ordered.filter(isForegroundPrefetchEntry)
  const backgroundEntries = ordered.filter((entry) => !isForegroundPrefetchEntry(entry))

  const foregroundSlots = MAX_CONCURRENT_BATCHES[size] - activeForegroundBatches[size]
  const backgroundSlots = MAX_CONCURRENT_BACKGROUND_BATCHES - activeBackgroundBatches[size]

  const buildChunks = (entries: PrefetchEntry[], slotLimit: number): PrefetchEntry[][] => {
    if (slotLimit <= 0) return []
    // 只在同一 fallback / 合批模式内合批：开启 fallback 的批次不与轻量批次混发，
    // 冷启动 bulk 批次不与滚动窗口小批混发，避免慢路径拆散首屏合批。
    const chunks: PrefetchEntry[][] = []
    let cursor = 0
    while (cursor < entries.length && chunks.length < slotLimit) {
      const first = entries[cursor]
      const fallbackFlag = first.includeFallback === true
      const bulkFlag = first.bulk === true
      const maxChunk = bulkFlag
        ? COVER_BATCH_SIZE
        : Math.min(COVER_BATCH_SIZE, PREFETCH_BATCH_SIZE[size])
      const chunkEntries: PrefetchEntry[] = []
      while (
        cursor < entries.length &&
        chunkEntries.length < maxChunk &&
        (entries[cursor].includeFallback === true) === fallbackFlag &&
        (entries[cursor].bulk === true) === bulkFlag
      ) {
        chunkEntries.push(entries[cursor])
        cursor += 1
      }
      chunks.push(chunkEntries)
    }
    return chunks
  }

  const foregroundChunks = buildChunks(foregroundEntries, foregroundSlots)
  const backgroundChunks = buildChunks(backgroundEntries, backgroundSlots)
  if (foregroundChunks.length === 0 && backgroundChunks.length === 0) return
  const launchChunks = (chunks: PrefetchEntry[][], background: boolean): PrefetchEntry[] => {
    const launched: PrefetchEntry[] = []
    for (const chunkEntries of chunks) {
      for (const entry of chunkEntries) {
        const key = coverCacheKey(entry.path, entry.size)
        if (prefetchQueue.get(key) === entry) prefetchQueue.delete(key)
      }
      if (background) activeBackgroundBatches[size] += 1
      else activeForegroundBatches[size] += 1
      const chunk = chunkEntries.map((entry) => entry.path)
      const includeFallback = chunkEntries[0]?.includeFallback === true
      void fetchCoverBatch(chunk, size, includeFallback, background)
        .catch((e) => {
          // 批次失败也必须走完收尾，避免条目 Promise 悬空或产生未处理拒绝
          console.error('Failed to prefetch song covers:', e)
        })
        .finally(() => {
          for (const entry of chunkEntries) {
            entry.resolve(getCachedCover(entry.path, size) ?? null)
          }
          if (background) activeBackgroundBatches[size] -= 1
          else activeForegroundBatches[size] -= 1
          if (prefetchQueue.size > 0) schedulePrefetchFlush(size, 0)
        })
      launched.push(...chunkEntries)
    }
    return launched
  }

  const launchedEntries = [
    ...launchChunks(foregroundChunks, false),
    ...launchChunks(backgroundChunks, true),
  ]
  if (ordered.length > launchedEntries.length && launchedEntries.length > 0) {
    schedulePrefetchFlush(size, BATCH_FOLLOWUP_DELAY_MS)
  }
}

async function fetchCoverBatch(
  paths: string[],
  size: CoverSize = 'small',
  includeFallback = false,
  background = false
): Promise<void> {
  if (paths.length === 0) return
  const batchKeys = paths.map((path) => coverCacheKey(path, size))
  if (background) {
    for (const key of batchKeys) backgroundPendingKeys.add(key)
  }

  // 批量请求发起时记录全局代际与各路径代际：清缓存/精确失效后旧批次晚到结果不写缓存
  const batchEpoch = epoch
  const batchPathRevisions = new Map(paths.map((path) => [path, getPathRevision(path)]))
  // 统一走按尺寸批量接口：缺失项的 fallback 由可见行单张请求与前景窗口补全；
  // 仅后台全库预热批次显式开启 includeFallback + background，让纯文件夹封面曲库也能被提前预热，
  // 且后端会把后台任务限制在小线程池内，不阻塞前景显示任务。
  const request = includeFallback
    ? api.getSongCoversBatchAtSize(paths, size, {
        includeFallback: true,
        ...(background ? { background: true } : {}),
      })
    : background
      ? api.getSongCoversBatchAtSize(paths, size, { background: true })
      : api.getSongCoversBatchAtSize(paths, size)
  const batchPromise = request
    .then((covers) => {
      if (epoch === batchEpoch) {
        for (const [path, cover] of Object.entries(covers)) {
          if (getPathRevision(path) !== batchPathRevisions.get(path)) continue
          setCachedCover(path, size, cover)
        }
      }
      return null
    })
    .catch((e) => {
      console.error('Failed to prefetch song covers:', e)
      return null
    })

  // 批量请求在途期间，新挂载的卡片也直接等这批结果（已有占位 promise 不覆盖）
  for (const path of paths) {
    const key = coverCacheKey(path, size)
    if (!pendingRequests.has(key)) {
      trackPendingRequest(path, size, batchPromise)
    }
  }

  try {
    await batchPromise
  } finally {
    if (background) {
      for (const key of batchKeys) backgroundPendingKeys.delete(key)
    }
  }
}

/** 标记该封面已被挂载的可见项复用；后续滚动窗口 replacePending 不会取消它 */
function retainPendingPrefetch(path: string, size: CoverSize): void {
  const entry = prefetchQueue.get(coverCacheKey(path, size))
  if (!entry) return
  entry.adopted = true
  // 已挂载可见项同样属于前景：命中后台预热条目时一并提升本批优先级
  promotePrefetchEntry(entry)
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
  // 路径级代际修订号：整体清缓存或该路径精确失效后变化，用来丢弃 retained 旧图并重新请求
  const revision = useSyncExternalStore(subscribeCoverCache, () =>
    path ? getCoverRevisionForPath(path) : '0'
  )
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
    // 如果复用的是批量预取挂起的 promise，它可能因快速滚动裁剪队列而返回 null（不代表真的没有封面），
    // 此时兜底改走单张请求，避免已挂载卡片被永久判成“无封面”。
    const adoptedPrefetch = getPendingCoverRequest(path, size) != null
    // 已挂载的可见项需要这张图：先标记为采用，防止下一次可见集合变更把它从预取队列裁掉后
    // 退化成单张 IPC（快速拖动时会把每帧可见的封面全部打散，反而更慢）。
    if (adoptedPrefetch) retainPendingPrefetch(path, size)
    setIsLoading(true)
    void (async () => {
      const first = await requestCover(path, size)
      if (cancelled || generation !== revision) return
      if (first == null && adoptedPrefetch && !getCachedCover(path, size)) {
        await requestCover(path, size)
      }
      // 旧代际晚到结果不提交新代际状态（避免清缓存后旧请求把 isLoading/isSettled 写成旧结论）
      if (!cancelled && generation === revision) {
        setIsLoading(false)
        setSettledKey(key)
      }
    })()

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
