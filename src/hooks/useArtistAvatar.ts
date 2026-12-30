import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  getArtistAvatarRevision,
  getCachedArtistAvatarByKey,
  hasCachedArtistAvatarByKey,
  normalizeArtistAvatarKey,
  requestArtistAvatar,
  shouldSkipArtistAvatar,
  subscribeArtistAvatarCache,
} from '../utils/artistAvatarCache'

// 兼容旧调用路径：缓存、并发控制与预取已抽到 utils/artistAvatarCache，这里继续重导出。
export {
  ARTIST_AVATAR_CACHE_LIMIT,
  clearArtistAvatarCache,
  prefetchArtistAvatars,
} from '../utils/artistAvatarCache'

/**
 * 订阅某位歌手的头像（base64 JPEG）。
 *
 * @param enabled 为 false 时不发起请求（卡片进入视口后再加载）。
 * @returns avatar 为 null 表示加载失败 / 未匹配 / 正在加载，由调用方回退到专辑封面或占位图标。
 */
export function useArtistAvatar(artist: string | undefined, enabled = true) {
  const key = artist ? normalizeArtistAvatarKey(artist) : ''
  const cachedAvatar = useSyncExternalStore(subscribeArtistAvatarCache, () =>
    key ? getCachedArtistAvatarByKey(key) : undefined
  )
  // 缓存代际：clearArtistAvatarCache 后变化，丢弃 retained 旧图并让已挂载卡片重新请求
  const revision = useSyncExternalStore(subscribeArtistAvatarCache, getArtistAvatarRevision)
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
    if (!artist || !key || !enabled || shouldSkipArtistAvatar(artist)) {
      setIsLoading(false)
      return
    }
    if (hasCachedArtistAvatarByKey(key)) {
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
