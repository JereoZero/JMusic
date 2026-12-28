import { cn } from '../utils/cn'

interface ExpressiveProgressProps {
  /** 0~100 的确定进度；不传（或非法值）时渲染 M3 Expressive 风格的波形不确定进度 */
  percent?: number | null
  className?: string
}

// 波形：每 30 个用户单位为 1 个周期，首尾各多画一段，平移 30px 后首尾无缝衔接
function buildWavePath(): string {
  const y = 4
  const amp = 2.4
  const wavelength = 30
  const start = -30
  const end = 360
  let d = `M ${start} ${y}`
  for (let x = start; x < end; x += wavelength) {
    const half = wavelength / 2
    d += ` Q ${x + half / 2} ${y - amp} ${x + half} ${y} T ${x + wavelength} ${y}`
  }
  return d
}

const WAVE_PATH = buildWavePath()

/**
 * M3 Expressive 进度指示器。
 * - 确定进度：圆角胶囊进度条，宽度用 emphasized 曲线缓动
 * - 不确定进度：波形流动（Expressive 的标志性进度形态，用于目录遍历等无总量阶段）
 */
export default function ExpressiveProgress({ percent, className }: ExpressiveProgressProps) {
  const isDeterminate = typeof percent === 'number' && Number.isFinite(percent)

  if (isDeterminate) {
    const clamped = Math.max(0, Math.min(100, percent))
    return (
      <div
        className={cn('w-full h-1.5 rounded-full overflow-hidden bg-white/10', className)}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clamped)}
      >
        <div
          className="h-full rounded-full transition-[width] duration-500"
          style={{
            width: `${clamped}%`,
            minWidth: clamped > 0 ? 6 : 0,
            backgroundColor: 'var(--primary-color)',
            transitionTimingFunction: 'var(--md-ease-emphasized)',
          }}
        />
      </div>
    )
  }

  return (
    <div
      className={cn('w-full h-2 overflow-hidden', className)}
      role="progressbar"
      aria-valuetext="进行中"
    >
      <svg
        className="w-full h-full"
        viewBox="0 0 300 8"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          d={WAVE_PATH}
          className="m3-wave"
          fill="none"
          stroke="var(--primary-color)"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </svg>
    </div>
  )
}
