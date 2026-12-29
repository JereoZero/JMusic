import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react'
import {
  ListMusic,
  ListPlus,
  Maximize2,
  MicVocal,
  Minus,
  Plus,
  Repeat,
  SlidersVertical,
} from 'lucide-react'
import type { Song } from '../../types'
import type { MiniPopupAction, MiniPopupPayload } from '../../utils/miniPopupProtocol'
import { MENU_ITEM_CLASS } from './miniPopupStyles'
import type { MiniPopupAuraSubmenuKind } from './MiniPopupAuraSubmenuPanel'

interface MiniPopupMenuPanelProps {
  payload: MiniPopupPayload
  song: Song | null
  t: (zh: string) => string
  onAction: (action: MiniPopupAction) => void
  onOpenPlaylist: () => void
  /** Aura compact：当前展开的二级菜单 */
  activeSubmenu?: MiniPopupAuraSubmenuKind | null
  /** Aura compact：鼠标进入/点击带二级菜单的父项 */
  onSubmenuIntent?: (kind: MiniPopupAuraSubmenuKind, trigger: HTMLElement) => void
  /** Aura compact：鼠标离开父项或主菜单，安排收起二级菜单 */
  onSubmenuDismiss?: () => void
}

function CompactSubmenuTrigger({
  kind,
  icon,
  label,
  active,
  onSubmenuIntent,
  onSubmenuDismiss,
}: {
  kind: MiniPopupAuraSubmenuKind
  icon: ReactNode
  label: string
  active: boolean
  onSubmenuIntent?: (kind: MiniPopupAuraSubmenuKind, trigger: HTMLElement) => void
  onSubmenuDismiss?: () => void
}) {
  return (
    <button
      type="button"
      role="menuitem"
      aria-haspopup="menu"
      aria-expanded={active}
      className={`${MENU_ITEM_CLASS}${active ? ' bg-white/[0.11] text-white' : ''}`}
      onMouseEnter={(e: ReactMouseEvent<HTMLButtonElement>) => {
        onSubmenuIntent?.(kind, e.currentTarget)
      }}
      onClick={(e: ReactMouseEvent<HTMLButtonElement>) => {
        onSubmenuIntent?.(kind, e.currentTarget)
      }}
      onMouseLeave={onSubmenuDismiss}
    >
      <span
        className={`shrink-0 flex items-center ${active ? 'text-white' : 'text-zinc-400'}`}
        aria-hidden="true"
      >
        {icon}
      </span>
      <span className="flex-1 min-w-0 truncate">{label}</span>
      <svg
        viewBox="0 0 24 24"
        width={13}
        height={13}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`shrink-0 ${active ? 'text-white' : 'text-zinc-400'}`}
        aria-hidden="true"
      >
        <path d="m9 18 6-6-6-6" />
      </svg>
    </button>
  )
}

/**
 * Windows mini 右键主菜单面板。
 * 标准版沿用原顺序；Aura compact 为两级菜单主面板：
 * 小窗歌词 / 播放列表 → 分割线 → 切换歌单 ▸ / 加入歌单 ▸ → 分割线 → 设置 ▸。
 */
export function MiniPopupMenuPanel({
  payload,
  song,
  t,
  onAction,
  onOpenPlaylist,
  activeSubmenu = null,
  onSubmenuIntent,
  onSubmenuDismiss,
}: MiniPopupMenuPanelProps) {
  const compact = payload.variant === 'compact'
  const lyricsLabel = compact
    ? payload.lyricsOpen
      ? t('隐藏小窗歌词')
      : t('显示小窗歌词')
    : payload.lyricsOpen
      ? t('关闭歌词')
      : t('显示歌词')

  if (compact) {
    return (
      <div
        role="menu"
        aria-label={t('mini 播放器操作')}
        className="p-1.5"
        onMouseLeave={onSubmenuDismiss}
      >
        <button
          type="button"
          role="menuitem"
          className={MENU_ITEM_CLASS}
          onMouseEnter={onSubmenuDismiss}
          onClick={() => onAction({ type: 'toggle-lyrics' })}
        >
          <MicVocal size={15} className="text-zinc-400 shrink-0" />
          <span>{lyricsLabel}</span>
        </button>
        <button
          type="button"
          role="menuitem"
          className={MENU_ITEM_CLASS}
          onMouseEnter={onSubmenuDismiss}
          onClick={() => onAction({ type: 'toggle-queue' })}
        >
          <ListMusic size={15} className="text-zinc-400 shrink-0" />
          <span>{payload.queueOpen ? t('隐藏播放列表') : t('显示播放列表')}</span>
        </button>

        <div role="separator" className="my-1 h-px bg-[color:var(--hairline)]" />

        <CompactSubmenuTrigger
          kind="switch-playlist"
          icon={<Repeat size={15} />}
          label={t('切换歌单')}
          active={activeSubmenu === 'switch-playlist'}
          onSubmenuIntent={onSubmenuIntent}
          onSubmenuDismiss={onSubmenuDismiss}
        />
        {song && (
          <CompactSubmenuTrigger
            kind="add-to-playlist"
            icon={<ListPlus size={15} />}
            label={t('加入歌单')}
            active={activeSubmenu === 'add-to-playlist'}
            onSubmenuIntent={onSubmenuIntent}
            onSubmenuDismiss={onSubmenuDismiss}
          />
        )}

        <div role="separator" className="my-1 h-px bg-[color:var(--hairline)]" />

        <CompactSubmenuTrigger
          kind="settings"
          icon={<SlidersVertical size={15} />}
          label={t('设置')}
          active={activeSubmenu === 'settings'}
          onSubmenuIntent={onSubmenuIntent}
          onSubmenuDismiss={onSubmenuDismiss}
        />
      </div>
    )
  }

  const hasLowerMenuItems = Boolean(song || payload.canMinimize || payload.canBackToMain)
  return (
    <div role="menu" aria-label={t('mini 播放器操作')} className="p-1.5">
      <button
        type="button"
        role="menuitem"
        className={MENU_ITEM_CLASS}
        onClick={() => onAction({ type: 'toggle-lyrics' })}
      >
        <MicVocal size={15} className="text-zinc-400 shrink-0" />
        <span>{lyricsLabel}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={MENU_ITEM_CLASS}
        onClick={() => onAction({ type: 'toggle-queue' })}
      >
        <ListMusic size={15} className="text-zinc-400 shrink-0" />
        <span>{payload.queueOpen ? t('隐藏播放列表') : t('显示播放列表')}</span>
      </button>

      {hasLowerMenuItems && (
        <div role="separator" className="my-1 h-px bg-[color:var(--hairline)]" />
      )}

      {song && (
        <button type="button" role="menuitem" className={MENU_ITEM_CLASS} onClick={onOpenPlaylist}>
          <Plus size={15} className="text-zinc-400 shrink-0" />
          <span>{t('加入歌单…')}</span>
        </button>
      )}
      {payload.canMinimize && (
        <button
          type="button"
          role="menuitem"
          className={MENU_ITEM_CLASS}
          onClick={() => onAction({ type: 'minimize' })}
        >
          <Minus size={15} className="text-zinc-400 shrink-0" />
          <span>{t('最小化')}</span>
        </button>
      )}
      {payload.canBackToMain && (
        <button
          type="button"
          role="menuitem"
          className={MENU_ITEM_CLASS}
          onClick={() => onAction({ type: 'back-to-main' })}
        >
          <Maximize2 size={15} className="text-zinc-400 shrink-0" />
          <span>{t('返回主界面')}</span>
        </button>
      )}
    </div>
  )
}
