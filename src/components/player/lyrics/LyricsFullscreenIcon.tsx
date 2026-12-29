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
  strokeWidth = 2.2,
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
          <path d="M14.2 9.8L21.2 2.8" />
          <path d="M21.2 8.8V2.8H15.2" />
          <path d="M9.8 14.2L2.8 21.2" />
          <path d="M2.8 15.2V21.2H8.8" />
        </>
      ) : (
        <>
          <path d="M2.8 21.2L9.8 14.2" />
          <path d="M9.8 20.2V14.2H3.8" />
          <path d="M21.2 2.8L14.2 9.8" />
          <path d="M14.2 3.8V9.8H20.2" />
        </>
      )}
    </svg>
  )
}
