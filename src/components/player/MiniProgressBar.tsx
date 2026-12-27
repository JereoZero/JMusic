import type { RefObject } from 'react'

interface MiniProgressBarProps {
  progressRef: RefObject<HTMLDivElement | null>
}

/**
 * Mini 进度线只读展示：不允许左键点击 / 拖动跳转。
 * 滚轮调进度由外层专辑框统一接管，整块专辑框内任意位置都生效。
 */
export default function MiniProgressBar({ progressRef }: MiniProgressBarProps) {
  return (
    <div
      data-mini-progress-readonly
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 z-[4] flex h-4 items-end px-3 pb-2"
    >
      {/* 细进度线：常驻，默认压低亮度避免抢封面；鼠标进入专辑框附近时恢复清晰 */}
      <div
        data-mini-progress
        className="relative h-[3px] w-full overflow-hidden rounded-full bg-white/10 opacity-40 transition-opacity duration-200 ease-out group-hover:opacity-100"
      >
        <div
          ref={progressRef}
          className="h-full w-0 rounded-full bg-white/75 group-hover:bg-white/90"
        />
      </div>
    </div>
  )
}
