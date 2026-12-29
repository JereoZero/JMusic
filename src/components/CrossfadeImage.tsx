import { useEffect, useLayoutEffect, useRef, useState, type ImgHTMLAttributes } from 'react'
import { cn } from '../utils/cn'
import { useReducedMotionPreference } from '../hooks/useAccessibilityPreferences'

type CrossfadeImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  src: string
  /** 单层图片切换时的淡入时长；与 index.css 中 .crossfade-image-enter 保持一致 */
  fadeMs?: number
  /**
   * 切换 src 时直接替换为最新图层，不做淡入/保留旧层。
   * 用于共享封面转场或封面降级图升级高清图的阶段：避免落地瞬间再叠一次 460ms 淡入造成「加载一下」的观感。
   */
  disableFade?: boolean
}

interface Layer {
  id: number
  src: string
}

/**
 * 切歌时封面不消失、不硬切：旧图留在底层，新图在上层淡入，淡入结束后移除旧层。
 * 所有图层保持调用方传入的定位 / 尺寸 class，旧图层标记 aria-hidden 避免无障碍重复朗读。
 */
export default function CrossfadeImage({
  src,
  className,
  alt = '',
  fadeMs = 460,
  disableFade = false,
  draggable,
  ...rest
}: CrossfadeImageProps) {
  const [layers, setLayers] = useState<Layer[]>([{ id: 0, src }])
  const nextIdRef = useRef(1)
  const reducedMotion = useReducedMotionPreference()

  useLayoutEffect(() => {
    setLayers((prev) => {
      const active = prev[prev.length - 1]
      if (active?.src === src) {
        // 从淡入模式切到立即替换模式时，收敛掉还没淡完的旧图层
        if (disableFade && prev.length > 1) return [active]
        return prev
      }
      const next: Layer = { id: nextIdRef.current++, src }
      // 减少动态效果或转场/高清图升级阶段：不做淡入，直接替换
      if (reducedMotion || disableFade) return [next]
      // 最多保留上一层作为底图，快速连续切歌也不会堆积图层
      return [...prev.slice(-1), next]
    })
  }, [src, reducedMotion, disableFade])

  // 运行中开启减少动态效果：立即移除淡入中的旧图层，不等淡入计时器结束
  useEffect(() => {
    if (!reducedMotion) return
    setLayers((prev) => (prev.length <= 1 ? prev : prev.slice(-1)))
  }, [reducedMotion])

  // 动画事件可能被跳过（页面不可见 / 动画未执行），定时器兜底清理旧层
  useEffect(() => {
    if (layers.length <= 1) return
    const timer = window.setTimeout(() => {
      setLayers((prev) => prev.slice(-1))
    }, fadeMs + 80)
    return () => window.clearTimeout(timer)
  }, [layers, fadeMs])

  return (
    <>
      {layers.map((layer, index) => {
        const active = index === layers.length - 1
        const ariaHidden = active ? rest['aria-hidden'] : true
        return (
          <img
            key={layer.id}
            {...rest}
            src={layer.src}
            alt={active ? alt : ''}
            aria-hidden={ariaHidden}
            draggable={draggable}
            data-crossfade-active={active ? 'true' : 'false'}
            className={cn(
              className,
              !active && 'pointer-events-none',
              active && layers.length > 1 && 'crossfade-image-enter'
            )}
          />
        )
      })}
    </>
  )
}
