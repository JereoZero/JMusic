interface AppleSkipIconProps {
  direction: 'prev' | 'next'
  size?: number
}

const NEXT_PATHS = ['M0.6 5.85L12 12L0.6 18.15Z', 'M12 5.85L23.4 12L12 18.15Z']
const PREV_PATHS = ['M23.4 5.85L12 12L23.4 18.15Z', 'M12 5.85L0.6 12L12 18.15Z']

/**
 * Apple 原生风格上一首 / 下一首双三角图标。
 * 不用 Lucide SkipBack/SkipForward 的「竖线 + 单三角」，按 Mac Apple Music 的两颗实心近等边三角绘制，
 * 两颗三角仅以尖角极小压角，避免被误看成裁切了一半的图标。
 */
export default function AppleSkipIcon({ direction, size = 27 }: AppleSkipIconProps) {
  const paths = direction === 'prev' ? PREV_PATHS : NEXT_PATHS
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      data-apple-skip-icon={direction}
      className="lyrics-apple-skip-icon"
    >
      {paths.map((d) => (
        <path
          key={d}
          d={d}
          fill="currentColor"
          stroke="currentColor"
          strokeWidth={1.2}
          strokeLinejoin="round"
        />
      ))}
    </svg>
  )
}
