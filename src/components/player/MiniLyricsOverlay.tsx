import { cn } from '../../utils/cn'

interface MiniLyricsOverlayProps {
  lines: string[]
  activeIndex: number
}

const MINI_LYRICS_BACKGROUND =
  'linear-gradient(to top, rgba(0,0,0,0.44) 0%, rgba(0,0,0,0.38) 14%, rgba(0,0,0,0.27) 32%, rgba(0,0,0,0.15) 52%, rgba(0,0,0,0.055) 74%, rgba(0,0,0,0.015) 90%, transparent 100%)'
const MINI_LYRICS_TEXT_SHADOW =
  'drop-shadow(0 1px 3px rgba(0,0,0,0.72)) drop-shadow(0 0 9px rgba(0,0,0,0.44))'

export default function MiniLyricsOverlay({ lines, activeIndex }: MiniLyricsOverlayProps) {
  return (
    <div
      data-mini-lyrics
      className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-4 pt-14 pb-3.5"
      style={{
        // 贴边柔和渐变：底部峰值 44% 向上连续渐淡，避免整块压黑
        background: MINI_LYRICS_BACKGROUND,
      }}
    >
      {lines.length === 0 ? (
        <p
          className="text-center text-[12px] font-medium text-white/[0.92]"
          style={{ filter: MINI_LYRICS_TEXT_SHADOW }}
        >
          暂无歌词
        </p>
      ) : (
        <div role="list" aria-label="歌词" className="flex flex-col items-center gap-1">
          {lines.map((line, i) => {
            const active = i === activeIndex
            return (
              <p
                key={`${i}-${line}`}
                role="listitem"
                className={cn(
                  'line-clamp-2 max-w-full whitespace-normal break-words text-center leading-snug [text-wrap:balance]',
                  active
                    ? 'text-[12.5px] font-semibold text-white'
                    : 'text-[11.5px] font-normal text-white/[0.42]'
                )}
                style={{ filter: MINI_LYRICS_TEXT_SHADOW }}
              >
                {line}
              </p>
            )
          })}
        </div>
      )}
    </div>
  )
}
