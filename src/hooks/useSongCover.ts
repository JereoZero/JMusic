import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  type CoverSize,
  coverCacheKey,
  getCachedCover,
  getCoverRevisionForPath,
  getPendingCoverRequest,
  requestSongCover,
  retainPendingPrefetch,
  subscribeCoverCache,
} from '../utils/songCoverCache'

// 兼容旧调用路径：非 hook 的缓存/请求函数已抽到 utils/songCoverCache，这里继续重导出。
export * from '../utils/songCoverCache'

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
      const first = await requestSongCover(path, size)
      if (cancelled || generation !== revision) return
      if (first == null && adoptedPrefetch && !getCachedCover(path, size)) {
        await requestSongCover(path, size)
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
