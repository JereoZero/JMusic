import type { RefObject } from 'react'
import { cn } from '../../utils/cn'

interface MiniProgressBarProps {
  progressRef: RefObject<HTMLDivElement | null>
}

export default function MiniProgressBar({ progressRef }: MiniProgressBarProps) {
  // 细进度线：常驻，默认压低亮度避免抢封面；鼠标进入专辑框附近时恢复清晰
  return (
    <div
      data-mini-progress
      className={cn(
        'pointer-events-none absolute inset-x-3 bottom-2 z-20 h-[3px] overflow-hidden rounded-full bg-white/10',
        'opacity-40 transition-opacity duration-300 ease-out group-hover:opacity-100'
      )}
    >
      <div
        ref={progressRef}
        className="h-full w-full origin-left scale-x-0 rounded-full bg-white/75 group-hover:bg-white/90"
      />
    </div>
  )
}
