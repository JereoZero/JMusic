import type { FormEvent } from 'react'
import { PRIMARY_COLOR_CSS_VAR } from '../../config/themes'
import { Check, Heart, Plus, X } from 'lucide-react'
import { getOnPrimary } from '../../config/themes'
import { getLanguage } from '../../stores/languageStore'
import type { PlaylistSummary, Song } from '../../types'
import type { MiniPopupPayload } from '../../utils/miniPopupProtocol'
import { INPUT_CLASS, ROW_CLASS } from './miniPopupStyles'
import { PopupPlaylistCover } from './PopupPlaylistCover'

interface MiniPopupPlaylistPanelProps {
  payload: MiniPopupPayload
  song: Song | null
  playlists: PlaylistSummary[]
  likedCount: number
  loading: boolean
  loadError: boolean
  creating: boolean
  newName: string
  busy: boolean
  t: (zh: string) => string
  onClose: () => void
  onSubmitCreate: (event: FormEvent) => void
  onNewNameChange: (value: string) => void
  onBackToCreateList: () => void
  onEnterCreate: () => void
  onAddLiked: () => void
  onAddToPlaylist: (playlist: PlaylistSummary) => void
}

export function MiniPopupPlaylistPanel({
  payload,
  song,
  playlists,
  likedCount,
  loading,
  loadError,
  creating,
  newName,
  busy,
  t,
  onClose,
  onSubmitCreate,
  onNewNameChange,
  onBackToCreateList,
  onEnterCreate,
  onAddLiked,
  onAddToPlaylist,
}: MiniPopupPlaylistPanelProps) {
  // 语言直接走既有 i18n store 读取，不再由上层把 lang 一路透传进来
  const lang = getLanguage()
  const compact = payload.variant === 'compact'
  const likedDisabled = compact && payload.liked
  const countLabel = (count: number) =>
    lang === 'en' ? (count === 1 ? '1 song' : `${count} songs`) : `${count} 首`

  return (
    <div role="dialog" aria-label={t('添加到歌单')} className="p-2.5">
      <div className="flex items-center justify-between gap-3 px-1 pb-1.5">
        <span className="text-[13px] font-semibold text-white truncate">{t('添加到歌单')}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('关闭')}
          className="m3-state dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] p-1 rounded-full text-zinc-500 hover:text-white shrink-0"
        >
          <X size={14} />
        </button>
      </div>

      {creating ? (
        <form onSubmit={onSubmitCreate} className="space-y-2.5">
          <p className="text-[12px] text-zinc-500">
            {lang === 'en' ? 'Create a playlist and add this song' : '新建歌单并把这 1 首加进去'}
          </p>
          <input
            autoFocus
            type="text"
            maxLength={60}
            value={newName}
            onChange={(e) => onNewNameChange(e.target.value)}
            placeholder={t('歌单名称')}
            aria-label={t('歌单名称')}
            className={INPUT_CLASS}
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={onBackToCreateList}
              disabled={busy}
              className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.97] px-4 h-9 rounded-full text-[13px] font-medium text-zinc-300 hover:text-white"
            >
              {t('返回')}
            </button>
            <button
              type="submit"
              disabled={!newName.trim() || busy}
              className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.97] px-4 h-9 rounded-full text-[13px] font-semibold"
              style={{
                backgroundColor: PRIMARY_COLOR_CSS_VAR,
                color: getOnPrimary(payload.primaryColor),
              }}
            >
              {busy ? t('处理中...') : t('新建并添加')}
            </button>
          </div>
        </form>
      ) : (
        <div>
          <p className="px-1 pb-2 text-[11px] text-zinc-500">
            {lang === 'en' ? 'Select playlist · 1 selected' : '选择歌单 · 已选 1 首'}
          </p>
          <div className="space-y-0.5">
            <button
              type="button"
              disabled={busy || !song || likedDisabled}
              onClick={onAddLiked}
              aria-label={
                likedDisabled
                  ? `${t('我喜欢')} · ${lang === 'en' ? 'Already added' : '已收藏'}`
                  : undefined
              }
              className={ROW_CLASS}
            >
              <div className="w-9 h-9 rounded-[8px] shrink-0 flex items-center justify-center bg-[var(--surface-3)]">
                <Heart size={16} fill="currentColor" style={{ color: PRIMARY_COLOR_CSS_VAR }} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-white truncate">{t('我喜欢')}</p>
                <p className="text-[11px] text-zinc-500 tabular-nums">{countLabel(likedCount)}</p>
              </div>
              {likedDisabled ? (
                <Check size={15} className="text-[var(--primary-color)] shrink-0" />
              ) : (
                <Plus size={15} className="text-zinc-500 shrink-0" />
              )}
            </button>

            <div className="my-1 h-px bg-[color:var(--hairline)]" role="separator" />

            {loading && (
              <div className="py-6 text-center text-[12px] text-zinc-500">{t('加载中...')}</div>
            )}
            {!loading && loadError && (
              <div className="py-6 text-center text-[12px] text-red-400">
                {lang === 'en' ? 'Failed to load playlists' : '加载歌单失败，请关闭后重试'}
              </div>
            )}
            {!loading &&
              !loadError &&
              playlists.map((playlist) => (
                <button
                  key={playlist.id}
                  type="button"
                  disabled={busy || !song}
                  onClick={() => onAddToPlaylist(playlist)}
                  className={ROW_CLASS}
                >
                  <PopupPlaylistCover coverPath={playlist.cover_path} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium text-white truncate">{playlist.name}</p>
                    <p className="text-[11px] text-zinc-500 tabular-nums">
                      {countLabel(playlist.song_count)}
                    </p>
                  </div>
                  <Plus size={15} className="text-zinc-500 shrink-0" />
                </button>
              ))}
            {!loading && !loadError && playlists.length === 0 && (
              <div className="py-6 text-center text-[12px] text-zinc-500">
                {lang === 'en' ? 'No playlists yet. Create one first.' : '还没有歌单，先新建一个吧'}
              </div>
            )}
          </div>

          <div className="mt-2 pt-2 border-t border-[color:var(--hairline)] flex flex-wrap items-center justify-between gap-1.5">
            <button
              type="button"
              disabled={busy || !song}
              onClick={onEnterCreate}
              className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-medium bg-white/[0.06] text-zinc-200"
            >
              <Plus size={14} />
              {t('新建歌单')}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] h-8 px-3 rounded-full text-[12px] font-medium text-zinc-400 hover:text-white"
            >
              {t('取消')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
