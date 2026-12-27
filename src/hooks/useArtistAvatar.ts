import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import api from '../api'

/**
 * 歌手头像缓存与并发控制。
 *
 * 歌手头像来自在线歌手图（后端带磁盘缓存），首次打开歌手页时可能同时有几十张卡片
 * 进入视口：前端把并发限制在 4 个，避免瞬间拉起几十个 curl 进程；同一歌手在
 * 本次会话里只请求一次（失败也记为 null，避免反复重试；调用方回退到专辑封面）。
 */
/** 头像 base64 内存缓存上限：最多保留 200 位歌手，避免长时间浏览大曲库时只增不减 */
export const ARTIST_AVATAR_CACHE_LIMIT = 400
const avatarCache = new Map<string, string | null>()
const pendingRequests = new Map<string, Promise<string | null>>()
const subscribers = new Set<() => void>()
type AvatarWaiter = {
  epoch: number
  grant: (acquired: boolean) => void
}
const waiting: AvatarWaiter[] = []
const MAX_CONCURRENT = 4
let activeCount = 0
/** 后台预取队列：流水线维持 4 个在途请求；命中磁盘缓存的歌手立即完成，不阻塞后续请求 */
const PREFETCH_CONCURRENT = 4
const prefetchQueue: string[] = []
const prefetchQueued = new Set<string>()
let prefetchRunning = false
/** 缓存代际：clearArtistAvatarCache 后递增，旧代际在途结果不得回写缓存/清理新请求登记。 */
let avatarEpoch = 0

function cacheAvatar(key: string, avatar: string | null) {
  if (avatarCache.has(key)) avatarCache.delete(key)
  avatarCache.set(key, avatar)
  while (avatarCache.size > ARTIST_AVATAR_CACHE_LIMIT) {
    const oldest = avatarCache.keys().next().value
    if (oldest === undefined) break
    avatarCache.delete(oldest)
  }
}

function notifySubscribers() {
  for (const callback of subscribers) callback()
}

function subscribe(callback: () => void): () => void {
  subscribers.add(callback)
  return () => {
    subscribers.delete(callback)
  }
}

/** 归一化缓存键：同名歌手不区分大小写与首尾空白 */
function keyOf(artist: string): string {
  return artist.trim().toLowerCase()
}

function shouldSkip(artist: string): boolean {
  const key = keyOf(artist)
  return !key || key === '未知歌手' || key === 'unknown artist'
}

async function acquireSlot(epoch: number): Promise<boolean> {
  if (epoch !== avatarEpoch) return false
  if (activeCount < MAX_CONCURRENT) {
    activeCount += 1
    return true
  }
  return new Promise<boolean>((resolve) => {
    waiting.push({
      epoch,
      grant: (acquired) => {
        if (acquired) activeCount += 1
        resolve(acquired)
      },
    })
  })
}

function releaseSlot(): void {
  activeCount -= 1
  while (waiting.length > 0) {
    const next = waiting.shift()!
    if (next.epoch !== avatarEpoch) {
      next.grant(false)
      continue
    }
    next.grant(true)
    return
  }
}

function requestArtistAvatar(artist: string): Promise<string | null> {
  const key = keyOf(artist)
  if (shouldSkip(artist)) return Promise.resolve(null)

  if (avatarCache.has(key)) {
    return Promise.resolve(avatarCache.get(key) ?? null)
  }
  const existing = pendingRequests.get(key)
  if (existing) return existing

  const requestEpoch = avatarEpoch
  const promise = (async () => {
    const acquired = await acquireSlot(requestEpoch)
    // 等槽位期间缓存被清空：旧代际排队请求直接丢弃，不再发起网络请求。
    if (!acquired) return null
    if (requestEpoch !== avatarEpoch) {
      releaseSlot()
      return null
    }
    let avatar: string | null = null
    try {
      avatar = await api.getArtistAvatar(artist.trim())
    } catch (error) {
      console.error('Failed to load artist avatar:', artist, error)
    } finally {
      releaseSlot()
    }
    // 清空缓存后，旧代际晚到的结果不写回、不通知，也不删除新代际的 in-flight 登记。
    if (requestEpoch === avatarEpoch) {
      cacheAvatar(key, avatar)
      pendingRequests.delete(key)
      notifySubscribers()
    }
    return avatar
  })()

  pendingRequests.set(key, promise)
  return promise
}

function startAvatarPrefetch(): void {
  if (prefetchRunning || prefetchQueue.length === 0) return
  prefetchRunning = true
  void (async () => {
    const worker = async () => {
      while (prefetchQueue.length > 0) {
        const artist = prefetchQueue.shift()
        if (!artist) continue
        prefetchQueued.delete(keyOf(artist))
        await requestArtistAvatar(artist).catch(() => null)
      }
    }
    await Promise.all(Array.from({ length: PREFETCH_CONCURRENT }, () => worker()))
    prefetchRunning = false
    // 收尾瞬间可能又有新歌手入队：交给下一轮 worker 接着处理
    if (prefetchQueue.length > 0) startAvatarPrefetch()
  })()
}

/**
 * 歌手页后台预取：进入歌手网格后低并发预热缺缓存头像。
 *
 * `prioritize: true` 时把当前可见窗口的歌手移到队首（滚动到下方时优先级最高），
 * 命中内存/磁盘缓存的请求会立刻完成，不会阻断窗口内其他歌手的请求。
 */
export function prefetchArtistAvatars(artists: string[], options?: { prioritize?: boolean }): void {
  if (options?.prioritize) {
    const wanted: string[] = []
    for (const artist of artists) {
      if (shouldSkip(artist)) continue
      const key = keyOf(artist)
      if (avatarCache.has(key) || pendingRequests.has(key)) continue
      wanted.push(artist)
    }
    if (wanted.length > 0) {
      const wantedKeys = new Set(wanted.map(keyOf))
      const remaining = prefetchQueue.filter((artist) => !wantedKeys.has(keyOf(artist)))
      prefetchQueue.length = 0
      prefetchQueue.push(...wanted, ...remaining)
      for (const artist of wanted) prefetchQueued.add(keyOf(artist))
    }
  } else {
    for (const artist of artists) {
      if (shouldSkip(artist)) continue
      const key = keyOf(artist)
      if (avatarCache.has(key) || pendingRequests.has(key) || prefetchQueued.has(key)) continue
      prefetchQueued.add(key)
      prefetchQueue.push(artist)
    }
  }
  startAvatarPrefetch()
}

/** 清空内存里的歌手头像缓存（测试 / 换曲库时使用） */
export function clearArtistAvatarCache(): void {
  avatarEpoch += 1
  avatarCache.clear()
  pendingRequests.clear()
  prefetchQueue.length = 0
  prefetchQueued.clear()
  // 排空旧代际等待队列：唤回队列中的调用方并告知未拿到槽位，避免它们占槽或悬空。
  const staleWaiters = waiting.splice(0, waiting.length)
  for (const waiter of staleWaiters) waiter.grant(false)
  notifySubscribers()
}

/**
 * 订阅某位歌手的头像（base64 JPEG）。
 *
 * @param enabled 为 false 时不发起请求（卡片进入视口后再加载）。
 * @returns avatar 为 null 表示加载失败 / 未匹配 / 正在加载，由调用方回退到专辑封面或占位图标。
 */
export function useArtistAvatar(artist: string | undefined, enabled = true) {
  const key = artist ? keyOf(artist) : ''
  const cachedAvatar = useSyncExternalStore(subscribe, () =>
    key ? avatarCache.get(key) : undefined
  )
  // 缓存代际：clearArtistAvatarCache 后变化，丢弃 retained 旧图并让已挂载卡片重新请求
  const revision = useSyncExternalStore(subscribe, () => avatarEpoch)
  // 与 useSongCover 相同：缓存有限，已挂载的歌手卡片不因 LRU 淘汰而丢失头像 / 闪回默认图
  const retainedRef = useRef<{ key: string; avatar: string | null } | null>(null)
  const generationRef = useRef(revision)
  if (generationRef.current !== revision) {
    generationRef.current = revision
    retainedRef.current = null
  }
  if (key && cachedAvatar !== undefined) {
    retainedRef.current = { key, avatar: cachedAvatar }
  }
  const retainedAvatar = key && retainedRef.current?.key === key ? retainedRef.current.avatar : null
  const avatar = cachedAvatar !== undefined ? cachedAvatar : retainedAvatar
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    if (!artist || !key || !enabled || shouldSkip(artist)) {
      setIsLoading(false)
      return
    }
    if (avatarCache.has(key)) {
      setIsLoading(false)
      return
    }

    let cancelled = false
    setIsLoading(true)
    void requestArtistAvatar(artist).finally(() => {
      if (!cancelled) setIsLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [artist, key, enabled, revision])

  return { avatar: avatar ?? null, isLoading }
}
