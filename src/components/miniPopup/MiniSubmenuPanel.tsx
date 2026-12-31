import type { ReactNode } from 'react'
import { Check, Folder, Heart, ListMusic, Plus } from 'lucide-react'
import type { PlaylistSummary } from '../../types'
import type { MiniSubmenuIcon, MiniSubmenuModel } from '../../utils/miniMenuModel'
import type {
  MiniPopupAction,
  MiniPopupPayload,
  MiniPopupSubmenuKind,
} from '../../utils/miniPopupProtocol'
import { buildMiniSubmenuModel } from '../../utils/miniMenuModel'
import { MENU_ITEM_CLASS } from './miniPopupStyles'

interface MiniSubmenuPanelProps {
  kind: MiniPopupSubmenuKind
  payload: MiniPopupPayload
  playlists: PlaylistSummary[]
  loading: boolean
  loadError: boolean
  t: (zh: string) => string
  onAction: (action: MiniPopupAction) => void
}

const SUBMENU_ICONS: Record<MiniSubmenuIcon, ReactNode> = {
  heart: <Heart size={15} />,
  folder: <Folder size={15} />,
  'list-music': <ListMusic size={15} />,
  plus: <Plus size={15} />,
}

function SubmenuRow({
  icon,
  label,
  onClick,
  disabled,
  trailing,
}: {
  icon: ReactNode
  label: string
  onClick?: () => void
  disabled?: boolean
  trailing?: ReactNode
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`${MENU_ITEM_CLASS}${disabled ? ' opacity-45 pointer-events-none' : ''}`}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="text-zinc-400 shrink-0 flex items-center" aria-hidden="true">
        {icon}
      </span>
      <span className="flex-1 min-w-0 truncate">{label}</span>
      {trailing}
    </button>
  )
}

function DisabledRow({ label }: { label: string }) {
  return (
    <div
      role="menuitem"
      aria-disabled="true"
      className={`${MENU_ITEM_CLASS} opacity-45 pointer-events-none`}
    >
      <span className="w-[15px] shrink-0" aria-hidden="true" />
      <span className="flex-1 min-w-0 truncate">{label}</span>
    </div>
  )
}

function Separator() {
  return <div role="separator" className="my-1 mx-0.5 h-px bg-[color:var(--hairline)]" />
}

/**
 * 统一 Windows Mini 右键二级面板（切换歌单 / 加入歌单 / 设置）。
 * 行数据由 buildMiniSubmenuModel 生成；按钮/占位/勾选 DOM 与迁移前 Aura 面板一致。
 */
export function MiniSubmenuPanel({
  kind,
  payload,
  playlists,
  loading,
  loadError,
  t,
  onAction,
}: MiniSubmenuPanelProps) {
  const model: MiniSubmenuModel = buildMiniSubmenuModel({
    kind,
    payload,
    playlists,
    loading,
    loadError,
    t,
  })

  return (
    <div role="menu" aria-label={model.ariaLabel} className="p-1.5">
      {model.entries.map((entry) => {
        if (entry.kind === 'separator') {
          return <Separator key={entry.id} />
        }
        if (entry.placeholder) {
          return <DisabledRow key={entry.id} label={entry.label} />
        }
        return (
          <SubmenuRow
            key={entry.id}
            icon={entry.icon ? SUBMENU_ICONS[entry.icon] : null}
            label={entry.label}
            disabled={entry.disabled}
            trailing={
              entry.checked ? (
                <Check
                  size={15}
                  className="text-[var(--primary-color)] shrink-0"
                  aria-hidden="true"
                />
              ) : undefined
            }
            onClick={entry.action ? () => onAction(entry.action!) : undefined}
          />
        )
      })}
    </div>
  )
}
