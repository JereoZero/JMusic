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

/** 只留贴近字形的单层轻投影；不再用大半径双层 drop-shadow，避免小字号中文每个字后面糊出黑色方块 */
const MINI_LYRICS_TEXT_SHADOW = '0 1px 2px rgba(0,0,0,0.55)'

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
          style={{ textShadow: MINI_LYRICS_TEXT_SHADOW }}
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
                style={{ textShadow: MINI_LYRICS_TEXT_SHADOW }}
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
