import { useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { cn } from '../../utils/cn'

interface MiniProgressBarProps {
  progressRef: RefObject<HTMLDivElement | null>
  /** 与 macOS 原生 Mini 一致：底部 16px 细条可点击 / 拖动跳转（0~1 比例） */
  onSeek?: (fraction: number) => void
}

export default function MiniProgressBar({ progressRef, onSeek }: MiniProgressBarProps) {
  const activePointerRef = useRef<number | null>(null)

  const seekAt = (clientX: number, el: HTMLElement) => {
    if (!onSeek) return
    const rect = el.getBoundingClientRect()
    if (!(rect.width > 0)) return
    const fraction = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    onSeek(fraction)
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!onSeek || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    activePointerRef.current = event.pointerId
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // 某些环境不支持 pointer capture，仍可在目标内松手完成跳转
    }
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!onSeek || activePointerRef.current !== event.pointerId) return
    activePointerRef.current = null
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch {
      // 忽略释放失败
    }
    seekAt(event.clientX, event.currentTarget)
  }

  const handlePointerCancel = () => {
    activePointerRef.current = null
  }

  return (
    <div
      data-mini-progress-hit={onSeek ? 'true' : undefined}
      data-no-drag={onSeek ? '' : undefined}
      aria-hidden="true"
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      className={cn(
        'absolute inset-x-0 bottom-0 z-[4] flex h-4 items-end px-3 pb-2',
        onSeek ? 'pointer-events-auto cursor-pointer touch-none' : 'pointer-events-none'
      )}
    >
      {/* 细进度线：常驻，默认压低亮度避免抢封面；鼠标进入专辑框附近时恢复清晰 */}
      <div
        data-mini-progress
        className={cn(
          'pointer-events-none relative h-[3px] w-full overflow-hidden rounded-full bg-white/10',
          'opacity-40 transition-opacity duration-200 ease-out group-hover:opacity-100'
        )}
      >
        <div
          ref={progressRef}
          className="h-full w-0 rounded-full bg-white/75 group-hover:bg-white/90"
        />
      </div>
    </div>
  )
}
