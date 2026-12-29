interface LyricsSkipIconProps {
  direction: 'prev' | 'next'
  size?: number
}

const NEXT_PATHS = ['M2 6.8L11 12L2 17.2Z', 'M13.2 6.8L22.2 12L13.2 17.2Z']
const PREV_PATHS = ['M22 6.8L13 12L22 17.2Z', 'M10.8 6.8L1.8 12L10.8 17.2Z']

/**
 * Apple 原生风格上一首 / 下一首双三角图标（歌词 6/7 与样式 1 共用）。
 * 不用 Lucide SkipBack/SkipForward 的「竖线 + 单三角」，按 Mac Apple Music 的两颗实心近等边三角绘制。
 * 用较粗的同色描边 + round linejoin 做圆角，让三角外角不过分尖锐；两颗三角尖角轻微压角。
 */
export default function LyricsSkipIcon({ direction, size = 27 }: LyricsSkipIconProps) {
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
          strokeWidth={2.5}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
    </svg>
  )
}
