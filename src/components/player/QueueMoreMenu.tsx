import type { RefObject } from 'react'
import { MoreHorizontal } from 'lucide-react'
import Tooltip from '../Tooltip'
import { useOverlayPresence } from '../../hooks/useOverlayPresence'

interface QueueMoreMenuProps {
  /** 菜单是否展开；状态与 Esc 分层登记仍由 QueuePanel 持有 */
  open: boolean
  /** 外部点击关闭的容器引用，由 QueuePanel 持有并传入 */
  containerRef: RefObject<HTMLDivElement | null>
  onToggle: () => void
  onClearUpcoming: () => void
  onKeepCurrentOnly: () => void
  disabledClearUpcoming: boolean
  disabledKeepCurrentOnly: boolean
}

/** 队列头部「更多队列操作」按钮 + 下拉菜单（清空接下来 / 仅保留当前播放） */
export function QueueMoreMenu({
  open,
  containerRef,
  onToggle,
  onClearUpcoming,
  onKeepCurrentOnly,
  disabledClearUpcoming,
  disabledKeepCurrentOnly,
}: QueueMoreMenuProps) {
  const { value: menuVisible, leaving } = useOverlayPresence(open ? true : null)

  return (
    <div ref={containerRef} className="relative">
      <Tooltip label="更多队列操作" align="right">
        <button
          type="button"
          onClick={onToggle}
          aria-label="更多队列操作"
          aria-haspopup="menu"
          aria-expanded={open}
          className="hit-expand [--hit-expand:4px] m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] p-2 rounded-full text-zinc-400 hover:text-white"
        >
          <MoreHorizontal size={16} />
        </button>
      </Tooltip>
      {menuVisible && (
        <div
          role="menu"
          aria-label="队列操作"
          data-state={leaving ? 'closing' : 'open'}
          className="theme-overlay animate-menu-in absolute right-0 top-[calc(100%+6px)] z-30 w-48 p-1.5 rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none"
        >
          <button
            type="button"
            role="menuitem"
            disabled={disabledClearUpcoming}
            onClick={onClearUpcoming}
            className="m3-state w-full flex items-center h-9 px-3 rounded-full text-[13px] text-left text-zinc-200 hover:text-white disabled:opacity-35 disabled:pointer-events-none"
          >
            清空接下来
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={disabledKeepCurrentOnly}
            onClick={onKeepCurrentOnly}
            className="m3-state w-full flex items-center h-9 px-3 rounded-full text-[13px] text-left text-zinc-200 hover:text-white disabled:opacity-35 disabled:pointer-events-none"
          >
            仅保留当前播放
          </button>
        </div>
      )}
    </div>
  )
}

export default QueueMoreMenu
