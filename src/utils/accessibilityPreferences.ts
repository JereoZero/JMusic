export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'
export const REDUCED_TRANSPARENCY_QUERY = '(prefers-reduced-transparency: reduce)'

function getMediaQueryList(query: string): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null
  try {
    return window.matchMedia(query)
  } catch {
    return null
  }
}

/** 当前是否开启「减少动态效果」（每次都读实时媒体查询，不缓存） */
export function prefersReducedMotionNow(): boolean {
  return getMediaQueryList(REDUCED_MOTION_QUERY)?.matches === true
}

/** 当前是否开启「降低透明度」（每次都读实时媒体查询，不缓存） */
export function prefersReducedTransparencyNow(): boolean {
  return getMediaQueryList(REDUCED_TRANSPARENCY_QUERY)?.matches === true
}

export function getReducedMotionPreference(): boolean {
  return prefersReducedMotionNow()
}

export function getReducedTransparencyPreference(): boolean {
  return prefersReducedTransparencyNow()
}

/**
 * 订阅任意媒体查询变化：
 * - 优先标准 addEventListener('change', ...)
 * - 旧 WebKit / WebView 缺少 addEventListener 时回退废弃但可用的 addListener
 * - 不支持媒体查询的环境返回 noop 清理函数
 */
export function subscribeMediaQuery(
  query: string,
  listener: (matches: boolean) => void
): () => void {
  const mql = getMediaQueryList(query)
  if (!mql) return () => {}

  if (typeof mql.addEventListener === 'function') {
    const handler = (event: MediaQueryListEvent) => {
      listener(typeof event?.matches === 'boolean' ? event.matches : mql.matches)
    }
    mql.addEventListener('change', handler)
    return () => {
      if (typeof mql.removeEventListener === 'function') {
        mql.removeEventListener('change', handler)
      }
    }
  }

  if (typeof mql.addListener === 'function') {
    const legacyHandler = () => listener(mql.matches)
    mql.addListener(legacyHandler)
    return () => {
      if (typeof mql.removeListener === 'function') {
        mql.removeListener(legacyHandler)
      }
    }
  }

  return () => {}
}

export function subscribeReducedMotionChange(listener: (matches: boolean) => void): () => void {
  return subscribeMediaQuery(REDUCED_MOTION_QUERY, listener)
}

export function subscribeReducedTransparencyChange(
  listener: (matches: boolean) => void
): () => void {
  return subscribeMediaQuery(REDUCED_TRANSPARENCY_QUERY, listener)
}

/** 供 React useSyncExternalStore 使用的无参订阅包装 */
export function subscribeReducedMotion(listener: () => void): () => void {
  return subscribeReducedMotionChange(() => listener())
}

export function subscribeReducedTransparency(listener: () => void): () => void {
  return subscribeReducedTransparencyChange(() => listener())
}
