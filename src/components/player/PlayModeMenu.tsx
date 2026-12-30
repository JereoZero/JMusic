import type { CSSProperties } from 'react'
import { Check, Flame, List, Repeat1, Shuffle, Sparkles } from 'lucide-react'
import type { PlayMode } from '../../types'
import { IS_PRO_EDITION } from '../../config/edition'
import { PRIMARY_COLOR_CSS_VAR } from '../../config/themes'
import { useAnchoredOverlay } from '../../hooks/useAnchoredOverlay'
import { useOverlayPresence } from '../../hooks/useOverlayPresence'
import OverlayShell from '../OverlayShell'
import { cn } from '../../utils/cn'

interface PlayModeMenuProps {
  /** 右键光标位置；null 表示关闭 */
  point: { x: number; y: number } | null
  playMode: PlayMode
  producerMode: boolean
  onClose: () => void
  onSelectMode: (mode: PlayMode) => void
  onToggleProducerMode: () => void
}

const MODE_OPTIONS: Array<{
  mode: PlayMode
  label: string
  icon: typeof List
}> = [
  { mode: 'list', label: '顺序播放', icon: List },
  { mode: 'loop', label: '单曲循环', icon: Repeat1 },
  { mode: 'shuffle', label: '随机播放', icon: Shuffle },
  { mode: 'hot', label: '随机热播', icon: Flame },
]

const MENU_CLASS =
  'theme-overlay z-[120] w-60 p-1.5 rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none animate-menu-in'

const MODE_ITEM_CLASS =
  'm3-state gravity-press-soft w-full flex items-center gap-2.5 px-3 h-9 rounded-full text-[13px] text-left text-zinc-200 hover:text-white'

/**
 * 播放模式右键菜单：
 * - 四个现有播放模式直接切换（不新增档位/常驻按钮）；
 * - Pro 版额外提供「制作人模式」入口，仅改写随机热播的下一首选曲。
 */
export default function PlayModeMenu({
  point,
  playMode,
  producerMode,
  onClose,
  onSelectMode,
  onToggleProducerMode,
}: PlayModeMenuProps) {
  const { value: activePoint, leaving } = useOverlayPresence(point)
  const { ref, position } = useAnchoredOverlay({
    open: Boolean(point),
    point,
    onClose,
    estimate: { width: 240, height: 320 },
    closeOnScroll: 'outside',
  })

  if (!activePoint) return null

  const menuStyle: CSSProperties = {
    left: position?.left ?? activePoint.x,
    top: position?.top ?? activePoint.y,
    maxHeight: 'calc(100vh - 16px)',
    visibility: position ? 'visible' : 'hidden',
  }

  return (
    <OverlayShell
      ref={ref}
      role="menu"
      ariaLabel="播放模式"
      className={MENU_CLASS}
      leaving={leaving}
      style={menuStyle}
    >
      {MODE_OPTIONS.map(({ mode, label, icon: Icon }) => {
        const active = playMode === mode
        return (
          <button
            key={mode}
            type="button"
            role="menuitemradio"
            aria-checked={active}
            onClick={() => onSelectMode(mode)}
            className={MODE_ITEM_CLASS}
          >
            <Icon size={15} className="shrink-0 text-zinc-400" />
            <span className="min-w-0 flex-1">{label}</span>
            {active && (
              <Check size={14} className="shrink-0" style={{ color: PRIMARY_COLOR_CSS_VAR }} />
            )}
          </button>
        )
      })}

      {IS_PRO_EDITION && (
        <>
          <div role="separator" className="my-1 h-px bg-[color:var(--hairline)]" />
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={producerMode}
            onClick={onToggleProducerMode}
            className={cn(
              'm3-state gravity-press-soft w-full flex items-start gap-2.5 px-3 py-2 rounded-[14px] text-[13px] text-left text-zinc-200 hover:text-white'
            )}
          >
            <Sparkles
              size={15}
              className="mt-0.5 shrink-0"
              style={{ color: producerMode ? PRIMARY_COLOR_CSS_VAR : undefined }}
            />
            <span className="min-w-0 flex-1">
              <span className="block">制作人模式</span>
              <span className="mt-0.5 block text-[11px] leading-snug text-zinc-500">
                随机热播：按 BPM 与和声选下一首
              </span>
            </span>
            {producerMode && (
              <Check
                size={14}
                className="mt-0.5 shrink-0"
                style={{ color: PRIMARY_COLOR_CSS_VAR }}
              />
            )}
          </button>
          {producerMode && playMode !== 'hot' && (
            <p className="px-3 pb-1 pt-0.5 text-[11px] leading-snug text-zinc-500">
              当前不是随机热播，切到随机热播后生效
            </p>
          )}
        </>
      )}
    </OverlayShell>
  )
}
