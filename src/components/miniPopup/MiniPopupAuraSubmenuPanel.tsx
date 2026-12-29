import type { ReactNode } from 'react'
import { Check, Folder, Heart, ListMusic, Plus } from 'lucide-react'
import type { PlaylistSummary, Song } from '../../types'
import type { MiniPopupAction, MiniPopupPayload } from '../../utils/miniPopupProtocol'
import { MENU_ITEM_CLASS } from './miniPopupStyles'

export type MiniPopupAuraSubmenuKind = 'switch-playlist' | 'add-to-playlist' | 'settings'

interface MiniPopupAuraSubmenuPanelProps {
  kind: MiniPopupAuraSubmenuKind
  payload: MiniPopupPayload
  song: Song | null
  playlists: PlaylistSummary[]
  loading: boolean
  loadError: boolean
  t: (zh: string) => string
  onAction: (action: MiniPopupAction) => void
}

interface SubmenuRowProps {
  icon: ReactNode
  label: string
  onClick?: () => void
  disabled?: boolean
  trailing?: ReactNode
}

function SubmenuRow({ icon, label, onClick, disabled, trailing }: SubmenuRowProps) {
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

function PlaylistRows({
  kind,
  path,
  playlists,
  loading,
  loadError,
  t,
  onAction,
}: Pick<
  MiniPopupAuraSubmenuPanelProps,
  'kind' | 'playlists' | 'loading' | 'loadError' | 't' | 'onAction'
> & { path?: string }) {
  if (loading) return <DisabledRow label={t('加载中...')} />
  if (loadError) return <DisabledRow label={t('加载歌单失败')} />
  if (playlists.length === 0) return <DisabledRow label={t('还没有歌单')} />
  return (
    <>
      {playlists.map((playlist) => (
        <SubmenuRow
          key={playlist.id}
          icon={<ListMusic size={15} />}
          label={playlist.name}
          disabled={kind === 'add-to-playlist' && !path}
          onClick={() => {
            if (kind === 'switch-playlist') {
              onAction({
                type: 'switch-playlist',
                kind: 'playlist',
                playlistId: playlist.id,
                playlistName: playlist.name,
              })
            } else if (path) {
              onAction({
                type: 'add-to-playlist',
                playlistId: playlist.id,
                playlistName: playlist.name,
                path,
              })
            }
          }}
        />
      ))}
    </>
  )
}

export function MiniPopupAuraSubmenuPanel({
  kind,
  payload,
  song,
  playlists,
  loading,
  loadError,
  t,
  onAction,
}: MiniPopupAuraSubmenuPanelProps) {
  const label =
    kind === 'switch-playlist'
      ? t('切换歌单')
      : kind === 'add-to-playlist'
        ? t('加入歌单')
        : t('设置')

  if (kind === 'settings') {
    return (
      <div role="menu" aria-label={label} className="p-1.5">
        <SubmenuRow
          icon={<Folder size={15} />}
          label={t('选择文件夹')}
          onClick={() => onAction({ type: 'select-folder' })}
        />
      </div>
    )
  }

  if (kind === 'switch-playlist') {
    return (
      <div role="menu" aria-label={label} className="p-1.5">
        <SubmenuRow
          icon={<Heart size={15} />}
          label={t('我喜欢')}
          onClick={() => onAction({ type: 'switch-playlist', kind: 'liked' })}
        />
        <SubmenuRow
          icon={<Folder size={15} />}
          label={t('本地')}
          onClick={() => onAction({ type: 'switch-playlist', kind: 'local' })}
        />
        <Separator />
        <PlaylistRows
          kind={kind}
          playlists={playlists}
          loading={loading}
          loadError={loadError}
          t={t}
          onAction={onAction}
        />
      </div>
    )
  }

  const liked = payload.liked
  const path = song?.path ?? ''
  return (
    <div role="menu" aria-label={label} className="p-1.5">
      <SubmenuRow
        icon={<Heart size={15} />}
        label={t('我喜欢')}
        disabled={!song || liked}
        trailing={
          liked ? (
            <Check size={15} className="text-[var(--primary-color)] shrink-0" aria-hidden="true" />
          ) : undefined
        }
        onClick={() => {
          if (song) onAction({ type: 'add-liked', path })
        }}
      />
      <Separator />
      <PlaylistRows
        kind={kind}
        path={path}
        playlists={playlists}
        loading={loading}
        loadError={loadError}
        t={t}
        onAction={onAction}
      />
      <Separator />
      <SubmenuRow
        icon={<Plus size={15} />}
        label={t('新建歌单…')}
        disabled={!song}
        onClick={() => {
          if (song) onAction({ type: 'new-playlist', path })
        }}
      />
    </div>
  )
}
