import { FolderOpen, ListMusic, Maximize2, MicVocal, Minus, Plus } from 'lucide-react'
import type { Song } from '../../types'
import type { MiniPopupAction, MiniPopupPayload } from '../../utils/miniPopupProtocol'
import { MENU_ITEM_CLASS } from './miniPopupStyles'

interface MiniPopupMenuPanelProps {
  payload: MiniPopupPayload
  song: Song | null
  t: (zh: string) => string
  onAction: (action: MiniPopupAction) => void
  onOpenPlaylist: () => void
}

export function MiniPopupMenuPanel({
  payload,
  song,
  t,
  onAction,
  onOpenPlaylist,
}: MiniPopupMenuPanelProps) {
  const hasLowerMenuItems = Boolean(song || payload.canMinimize || payload.canBackToMain)
  return (
    <div role="menu" aria-label={t('mini 播放器操作')} className="p-1.5">
      <button
        type="button"
        role="menuitem"
        className={MENU_ITEM_CLASS}
        onClick={() => onAction({ type: 'toggle-lyrics' })}
      >
        <MicVocal size={15} className="text-zinc-400 flex-shrink-0" />
        <span>{payload.lyricsOpen ? t('关闭歌词') : t('显示歌词')}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={MENU_ITEM_CLASS}
        onClick={() => onAction({ type: 'toggle-queue' })}
      >
        <ListMusic size={15} className="text-zinc-400 flex-shrink-0" />
        <span>{payload.queueOpen ? t('隐藏播放列表') : t('显示播放列表')}</span>
      </button>

      {hasLowerMenuItems && (
        <div role="separator" className="my-1 h-px bg-[color:var(--hairline)]" />
      )}

      {song && (
        <button type="button" role="menuitem" className={MENU_ITEM_CLASS} onClick={onOpenPlaylist}>
          <Plus size={15} className="text-zinc-400 flex-shrink-0" />
          <span>{t('加入歌单…')}</span>
        </button>
      )}
      {song && (
        <button
          type="button"
          role="menuitem"
          className={MENU_ITEM_CLASS}
          onClick={() => onAction({ type: 'reveal' })}
        >
          <FolderOpen size={15} className="text-zinc-400 flex-shrink-0" />
          <span>{t('在资源管理器中显示')}</span>
        </button>
      )}
      {payload.canMinimize && (
        <button
          type="button"
          role="menuitem"
          className={MENU_ITEM_CLASS}
          onClick={() => onAction({ type: 'minimize' })}
        >
          <Minus size={15} className="text-zinc-400 flex-shrink-0" />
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
          <Maximize2 size={15} className="text-zinc-400 flex-shrink-0" />
          <span>{t('返回主界面')}</span>
        </button>
      )}
    </div>
  )
}
