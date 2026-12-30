import { cn } from '../../utils/cn'
import { useMiniScrimTestStore } from '../../stores/miniScrimTestStore'
import {
  buildMiniScrimGradients,
  getDefaultMiniScrimGradients,
  resolveMiniScrimConfig,
} from '../../utils/miniScrim'

interface MiniLyricsOverlayProps {
  lines: string[]
  activeIndex: number
}

const MINI_LYRICS_TEXT_SHADOW =
  'drop-shadow(0 1px 3px rgba(0,0,0,0.72)) drop-shadow(0 0 9px rgba(0,0,0,0.44))'

export default function MiniLyricsOverlay({ lines, activeIndex }: MiniLyricsOverlayProps) {
  const scrimTestEnabled = useMiniScrimTestStore((s) => s.enabled)
  const levelIndex = useMiniScrimTestStore((s) => s.levelIndex)
  const customLyricsPeak = useMiniScrimTestStore((s) => s.customLyricsPeak)
  const background = scrimTestEnabled
    ? buildMiniScrimGradients(
        resolveMiniScrimConfig(levelIndex, {
          topPeak: 0,
          bottomPeak: 0,
          lyricsPeak: customLyricsPeak,
        })
      ).lyrics
    : getDefaultMiniScrimGradients().lyrics

  return (
    <div
      data-mini-lyrics
      className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-4 pt-14 pb-3.5"
      style={{
        // 贴边柔和渐变：按当前遮罩档位底部峰值向上连续渐淡，避免整块压黑
        background,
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
                    : 'text-[11.5px] font-normal text-white/[0.58]'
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
