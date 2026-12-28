interface LyricsFullscreenIconProps {
  /** enter：进入全屏（沿 “/” 对角线，左下 ↔ 右上向外展开） */
  direction: 'enter' | 'exit'
  size?: number
  strokeWidth?: number
  className?: string
}

/**
 * 歌词全屏 / 退出全屏图标：统一绘制在 “/” 对角线上（左下 ↔ 右上）。
 * - enter：两枚箭头 tip 朝右上 / 左下向外展开
 * - exit：两枚箭头 tip 朝中间向内收拢
 * 主界面全屏按钮与所有歌词沉浸界面的右上角退出按钮共用，避免各样式箭头方向不一致。
 */
export default function LyricsFullscreenIcon({
  direction,
  size = 16,
  strokeWidth = 2.4,
  className,
}: LyricsFullscreenIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      data-lyrics-fullscreen-icon={direction}
      style={{ display: 'block', flexShrink: 0 }}
    >
      {direction === 'enter' ? (
        <>
          <path d="M14.2 9.8L20.4 3.6" />
          <path d="M20.4 8.8V3.6H15.2" />
          <path d="M9.8 14.2L3.6 20.4" />
          <path d="M3.6 15.2V20.4H8.8" />
        </>
      ) : (
        <>
          <path d="M3.6 20.4L9.8 14.2" />
          <path d="M9.8 19.4V14.2H4.6" />
          <path d="M20.4 3.6L14.2 9.8" />
          <path d="M14.2 4.6V9.8H19.4" />
        </>
      )}
    </svg>
  )
}
