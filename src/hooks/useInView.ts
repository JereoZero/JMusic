import { useEffect, useRef, useState } from 'react'

/**
 * 元素进入视口（含 rootMargin 预加载余量）后返回 true，且只触发一次。
 *
 * 专辑 / 歌单网格用它做封面懒加载：高清缩略图（512px）要解码 + 编码 + 传 base64，
 * 一次性给几百张专辑卡片全量请求会明显卡顿，进入视口再请求即可。
 */
export function useInView<T extends HTMLElement = HTMLDivElement>(rootMargin = '320px') {
  const ref = useRef<T | null>(null)
  const [inView, setInView] = useState(false)

  useEffect(() => {
    if (inView) return
    const el = ref.current
    if (!el) return

    // 环境不支持（极老的 webview / 测试环境）时直接放行，避免封面永远空白
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true)
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true)
          observer.disconnect()
        }
      },
      { rootMargin }
    )
    observer.observe(el)

    return () => observer.disconnect()
  }, [inView, rootMargin])

  return { ref, inView }
}
