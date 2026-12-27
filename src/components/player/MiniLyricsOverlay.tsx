import { cn } from '../../utils/cn'

interface MiniLyricsOverlayProps {
  lines: string[]
  activeIndex: number
}

export default function MiniLyricsOverlay({ lines, activeIndex }: MiniLyricsOverlayProps) {
  return (
    <div
      data-mini-lyrics
      className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-4 pt-14 pb-3.5"
      style={{
        // 与 macOS 原生 Mini 一致：透明 → 62% 黑 → 95% 黑
        background:
          'linear-gradient(to top, rgba(0, 0, 0, 0.95) 0%, rgba(0, 0, 0, 0.62) 50%, transparent 100%)',
      }}
    >
      {lines.length === 0 ? (
        <p className="text-center text-[12px] font-medium text-white/[0.92] drop-shadow-[0_1px_4px_rgba(0,0,0,0.98)] drop-shadow-[0_0_12px_rgba(0,0,0,0.85)]">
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
                  'drop-shadow-[0_1px_4px_rgba(0,0,0,0.98)] drop-shadow-[0_0_12px_rgba(0,0,0,0.85)]',
                  active
                    ? 'text-[12.5px] font-semibold text-white'
                    : 'text-[11.5px] font-normal text-white/[0.42]'
                )}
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
