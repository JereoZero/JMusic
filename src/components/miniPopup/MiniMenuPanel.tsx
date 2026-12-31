import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react'
import { ListMusic, ListPlus, MicVocal, Repeat, SlidersVertical } from 'lucide-react'
import type { MiniMainMenuIcon, MiniMenuEntry, MiniMenuModel } from '../../utils/miniMenuModel'
import type {
  MiniPopupAction,
  MiniPopupPayload,
  MiniPopupSubmenuKind,
} from '../../utils/miniPopupProtocol'
import { buildMiniMenuModel } from '../../utils/miniMenuModel'
import { MENU_ITEM_CLASS } from './miniPopupStyles'

interface MiniMenuPanelProps {
  payload: MiniPopupPayload
  t: (zh: string) => string
  onAction: (action: MiniPopupAction) => void
  activeSubmenu: MiniPopupSubmenuKind | null
  onSubmenuIntent: (kind: MiniPopupSubmenuKind, trigger: HTMLElement) => void
  onSubmenuDismiss: () => void
}

const MAIN_MENU_ICONS: Record<MiniMainMenuIcon, ReactNode> = {
  'mic-vocal': <MicVocal size={15} className="text-zinc-400 shrink-0" />,
  'list-music': <ListMusic size={15} className="text-zinc-400 shrink-0" />,
  repeat: <Repeat size={15} />,
  'list-plus': <ListPlus size={15} />,
  'sliders-vertical': <SlidersVertical size={15} />,
}

function CompactSubmenuTrigger({
  kind,
  icon,
  label,
  active,
  onSubmenuIntent,
  onSubmenuDismiss,
}: {
  kind: MiniPopupSubmenuKind
  icon: ReactNode
  label: string
  active: boolean
  onSubmenuIntent: (kind: MiniPopupSubmenuKind, trigger: HTMLElement) => void
  onSubmenuDismiss: () => void
}) {
  return (
    <button
      type="button"
      role="menuitem"
      aria-haspopup="menu"
      aria-expanded={active}
      className={`${MENU_ITEM_CLASS}${active ? ' bg-white/[0.11] text-white' : ''}`}
      onMouseEnter={(e: ReactMouseEvent<HTMLButtonElement>) => {
        onSubmenuIntent(kind, e.currentTarget)
      }}
      onClick={(e: ReactMouseEvent<HTMLButtonElement>) => {
        onSubmenuIntent(kind, e.currentTarget)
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

function renderEntry(
  entry: MiniMenuEntry,
  {
    onAction,
    activeSubmenu,
    onSubmenuIntent,
    onSubmenuDismiss,
  }: Pick<MiniMenuPanelProps, 'onAction' | 'activeSubmenu' | 'onSubmenuIntent' | 'onSubmenuDismiss'>
) {
  if (entry.kind === 'separator') {
    return <div key={entry.id} role="separator" className="my-1 h-px bg-[color:var(--hairline)]" />
  }

  if (entry.kind === 'action') {
    return (
      <button
        key={entry.id}
        type="button"
        role="menuitem"
        className={MENU_ITEM_CLASS}
        onMouseEnter={onSubmenuDismiss}
        onClick={() => onAction(entry.action)}
      >
        {MAIN_MENU_ICONS[entry.icon]}
        <span>{entry.label}</span>
      </button>
    )
  }

  return (
    <CompactSubmenuTrigger
      key={entry.id}
      kind={entry.id}
      icon={MAIN_MENU_ICONS[entry.icon]}
      label={entry.label}
      active={activeSubmenu === entry.id}
      onSubmenuIntent={onSubmenuIntent}
      onSubmenuDismiss={onSubmenuDismiss}
    />
  )
}

/**
 * 统一 Windows Mini 右键主面板：
 * 小窗歌词 / 播放列表 → 分割线 → 切换歌单 ▸ / 加入歌单 ▸ → 分割线 → 设置 ▸。
 * 菜单项由 buildMiniMenuModel 数据源生成，showSettings 能力决定是否显示设置入口。
 */
export function MiniMenuPanel(props: MiniMenuPanelProps) {
  const { payload, t } = props
  const model: MiniMenuModel = buildMiniMenuModel({ payload, t })

  return (
    <div
      role="menu"
      aria-label={model.ariaLabel}
      className="p-1.5"
      onMouseLeave={props.onSubmenuDismiss}
    >
      {model.entries.map((entry) => renderEntry(entry, props))}
    </div>
  )
}
