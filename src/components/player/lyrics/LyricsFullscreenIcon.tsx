interface LyricsFullscreenIconProps {
  /** enter：进入全屏（SF Symbols arrow.up.left.and.arrow.down.right，沿 “\” 向外） */
  direction: 'enter' | 'exit'
  size?: number
  strokeWidth?: number
  className?: string
}

/**
 * 歌词全屏 / 退出全屏图标：按 Apple SF Symbols 的箭头语义绘制在 “\” 对角线上。
 * - enter：两枚箭头 tip 朝左上 / 右下向外（arrow.up.left.and.arrow.down.right）
 * - exit：两枚箭头 tip 朝中间向内（arrow.down.right.and.arrow.up.left）
 * 原 Lucide Minimize2 / Maximize2 的箭头在 “/” 对角线上，方向与 Apple 原生相反。
 */
export default function LyricsFullscreenIcon({
  direction,
  size = 16,
  strokeWidth = 2,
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
          <path d="M10.6 10.6L3.6 3.6" />
          <path d="M3.6 8.8V3.6H8.8" />
          <path d="M13.4 13.4L20.4 20.4" />
          <path d="M20.4 15.2V20.4H15.2" />
        </>
      ) : (
        <>
          <path d="M3.6 3.6L10.6 10.6" />
          <path d="M10.6 5.4V10.6H5.4" />
          <path d="M20.4 20.4L13.4 13.4" />
          <path d="M13.4 18.6V13.4H18.6" />
        </>
      )}
    </svg>
  )
}
