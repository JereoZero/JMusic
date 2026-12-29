import { useEffect, useState, type CSSProperties } from 'react'
import {
  Check,
  ChevronRight,
  Folder,
  Heart,
  ListMusic,
  ListPlus,
  MicVocal,
  Plus,
  Repeat,
  SlidersVertical,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuraFallbackMenuStore } from './fallbackMenuStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlaylistStore } from '../../stores/playlistStore'
import { anchorFromElement } from '../../utils/anchor'
import { useAnchoredOverlay } from '../../hooks/useAnchoredOverlay'
import OverlayShell from '../../components/OverlayShell'
import SongPropertiesDialog from '../../components/SongPropertiesDialog'
import { setSongsLiked, addSongsToPlaylist, openAddSongsDialog } from '../../utils/songActions'
import { switchMiniPlaylist, selectMiniMusicFolder } from './actions'

const ITEM_CLASS =
  'm3-state gravity-press-soft w-full flex items-center gap-2.5 px-3 h-9 rounded-full text-[13px] text-left text-zinc-200 hover:text-white'

const SUBMENU_ITEM_CLASS =
  'm3-state gravity-press-soft w-full flex items-center gap-2.5 px-3 h-9 rounded-full text-[13px] text-left text-zinc-200 hover:text-white disabled:opacity-45 disabled:pointer-events-none'

const SEPARATOR_CLASS = 'my-1 h-px bg-[color:var(--hairline)]'

const COMPACT_MENU_CLASS =
  'theme-overlay z-[120] w-52 p-1.5 rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none overflow-visible animate-menu-in'

const SUBMENU_CLASS =
  'theme-overlay z-[130] w-56 p-1.5 rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none animate-menu-in'

/**
 * Aura Mini 右键在原生菜单 / Windows 弹窗都不可用时的窗口内兜底菜单。
 * 仅处理 Aura 的 compact 菜单状态；标准版 / Pro 仍挂载共享 SongContextMenu。
 */
export default function AuraSongContextMenu() {
  const menu = useAuraFallbackMenuStore((s) => s.menu)
  const close = useAuraFallbackMenuStore((s) => s.close)
  const propertiesSong = useAuraFallbackMenuStore((s) => s.propertiesSong)
  const closeProperties = useAuraFallbackMenuStore((s) => s.closeProperties)
  const likedPaths = useLibraryStore((s) => s.likedPaths)
  const playlists = usePlaylistStore((s) => s.playlists)
  const fetchPlaylists = usePlaylistStore((s) => s.fetchPlaylists)

  const { ref, position } = useAnchoredOverlay({
    open: Boolean(menu),
    point: menu,
    onClose: close,
    estimate: { width: 208, height: 268 },
  })

  const [submenu, setSubmenu] = useState<'switch-playlist' | 'add-to-playlist' | 'settings' | null>(
    null
  )

  useEffect(() => {
    setSubmenu(null)
    if (menu) {
      void fetchPlaylists().catch(() => {})
    }
  }, [menu, fetchPlaylists])

  if (!menu) {
    return <SongPropertiesDialog song={propertiesSong} onClose={closeProperties} />
  }

  const { songs } = menu
  const hasSongs = songs.length > 0
  const paths = songs.map((song) => song.path)
  const allLiked = hasSongs && paths.every((path) => likedPaths.has(path))

  const run = (action: () => void) => {
    close()
    action()
  }

  const menuStyle: CSSProperties = {
    left: position?.left ?? menu.x,
    top: position?.top ?? menu.y,
    maxHeight: 'calc(100vh - 16px)',
    visibility: position ? 'visible' : 'hidden',
  }

  const submenuDisabledRow = (key: string, label: string) => (
    <div
      key={key}
      role="menuitem"
      aria-disabled="true"
      className={`${SUBMENU_ITEM_CLASS} opacity-45 pointer-events-none`}
    >
      <span className="w-[15px] shrink-0" aria-hidden="true" />
      <span className="flex-1 min-w-0 truncate">{label}</span>
    </div>
  )

  const playlistSubmenuRows = (kind: 'switch-playlist' | 'add-to-playlist') => {
    if (playlists.length === 0) return submenuDisabledRow('no-playlists', '还没有歌单')
    return playlists.map((playlist) => (
      <button
        key={playlist.id}
        type="button"
        role="menuitem"
        className={SUBMENU_ITEM_CLASS}
        onClick={() => {
          if (kind === 'switch-playlist') {
            run(() => {
              void switchMiniPlaylist({
                kind: 'playlist',
                playlistId: playlist.id,
                playlistName: playlist.name,
              })
            })
            return
          }
          run(() => {
            void addSongsToPlaylist(playlist.id, paths)
              .then((added) => {
                if (added === 0) {
                  toast(`这些歌曲已在歌单「${playlist.name}」中`, { duration: 1800 })
                  return
                }
                toast.success(`已添加到歌单「${playlist.name}」`)
              })
              .catch((err: unknown) => {
                toast.error(err instanceof Error ? err.message : '添加失败')
              })
          })
        }}
      >
        <ListMusic size={15} className="text-zinc-400 shrink-0" />
        <span className="flex-1 min-w-0 truncate">{playlist.name}</span>
      </button>
    ))
  }

  const submenuTriggerClass = (active: boolean) =>
    `${ITEM_CLASS}${active ? ' bg-white/[0.11] text-white' : ''}`
  const submenuTriggerIconClass = (active: boolean) =>
    `shrink-0 ${active ? 'text-white' : 'text-zinc-400'}`

  return (
    <>
      <OverlayShell
        ref={ref}
        role="menu"
        ariaLabel="mini 播放器操作"
        className={COMPACT_MENU_CLASS}
        style={menuStyle}
      >
        {menu.onToggleMiniLyrics && (
          <button
            type="button"
            role="menuitem"
            className={ITEM_CLASS}
            onClick={() => run(() => menu.onToggleMiniLyrics?.())}
          >
            <MicVocal size={15} className="text-zinc-400 shrink-0" />
            <span>{menu.miniLyricsOpen ? '隐藏小窗歌词' : '显示小窗歌词'}</span>
          </button>
        )}
        {menu.onShowMiniQueue && (
          <button
            type="button"
            role="menuitem"
            className={ITEM_CLASS}
            onClick={() => run(() => menu.onShowMiniQueue?.())}
          >
            <ListMusic size={15} className="text-zinc-400 shrink-0" />
            <span>{menu.miniQueueOpen ? '隐藏播放列表' : '显示播放列表'}</span>
          </button>
        )}

        {(menu.onShowMiniQueue || menu.onToggleMiniLyrics) && (
          <div role="separator" className={SEPARATOR_CLASS} />
        )}

        <div
          className="relative"
          onMouseEnter={() => setSubmenu('switch-playlist')}
          onMouseLeave={() => setSubmenu(null)}
        >
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={submenu === 'switch-playlist'}
            className={submenuTriggerClass(submenu === 'switch-playlist')}
            onClick={() => setSubmenu('switch-playlist')}
          >
            <Repeat size={15} className={submenuTriggerIconClass(submenu === 'switch-playlist')} />
            <span className="flex-1 min-w-0 truncate">切换歌单</span>
            <ChevronRight
              size={13}
              className={submenuTriggerIconClass(submenu === 'switch-playlist')}
            />
          </button>
          {submenu === 'switch-playlist' && (
            <div role="menu" aria-label="切换歌单" className={SUBMENU_CLASS}>
              <button
                type="button"
                role="menuitem"
                className={SUBMENU_ITEM_CLASS}
                onClick={() => run(() => void switchMiniPlaylist({ kind: 'liked' }))}
              >
                <Heart size={15} className="text-zinc-400 shrink-0" />
                <span className="flex-1 min-w-0 truncate">我喜欢</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className={SUBMENU_ITEM_CLASS}
                onClick={() => run(() => void switchMiniPlaylist({ kind: 'local' }))}
              >
                <Folder size={15} className="text-zinc-400 shrink-0" />
                <span className="flex-1 min-w-0 truncate">本地</span>
              </button>
              <div role="separator" className={SEPARATOR_CLASS} />
              {playlistSubmenuRows('switch-playlist')}
            </div>
          )}
        </div>

        {hasSongs && (
          <div
            className="relative"
            onMouseEnter={() => setSubmenu('add-to-playlist')}
            onMouseLeave={() => setSubmenu(null)}
          >
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={submenu === 'add-to-playlist'}
              className={submenuTriggerClass(submenu === 'add-to-playlist')}
              onClick={() => setSubmenu('add-to-playlist')}
            >
              <ListPlus
                size={15}
                className={submenuTriggerIconClass(submenu === 'add-to-playlist')}
              />
              <span className="flex-1 min-w-0 truncate">加入歌单</span>
              <ChevronRight
                size={13}
                className={submenuTriggerIconClass(submenu === 'add-to-playlist')}
              />
            </button>
            {submenu === 'add-to-playlist' && (
              <div role="menu" aria-label="加入歌单" className={SUBMENU_CLASS}>
                <button
                  type="button"
                  role="menuitem"
                  disabled={allLiked}
                  className={SUBMENU_ITEM_CLASS}
                  onClick={() =>
                    run(() => {
                      void setSongsLiked(paths, true, { silent: true })
                        .then(() => {
                          toast.success('已添加到「我喜欢」')
                        })
                        .catch((err: unknown) => {
                          toast.error(err instanceof Error ? err.message : '添加到喜欢失败')
                        })
                    })
                  }
                >
                  <Heart size={15} className="text-zinc-400 shrink-0" />
                  <span className="flex-1 min-w-0 truncate">我喜欢</span>
                  {allLiked && <Check size={15} className="text-[var(--primary-color)] shrink-0" />}
                </button>
                <div role="separator" className={SEPARATOR_CLASS} />
                {playlistSubmenuRows('add-to-playlist')}
                <div role="separator" className={SEPARATOR_CLASS} />
                <button
                  type="button"
                  role="menuitem"
                  className={SUBMENU_ITEM_CLASS}
                  onClick={(e) => {
                    const anchor = anchorFromElement(e.currentTarget)
                    close()
                    openAddSongsDialog(paths, anchor, true)
                  }}
                >
                  <Plus size={15} className="text-zinc-400 shrink-0" />
                  <span className="flex-1 min-w-0 truncate">新建歌单…</span>
                </button>
              </div>
            )}
          </div>
        )}

        <div role="separator" className={SEPARATOR_CLASS} />

        <div
          className="relative"
          onMouseEnter={() => setSubmenu('settings')}
          onMouseLeave={() => setSubmenu(null)}
        >
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={submenu === 'settings'}
            className={submenuTriggerClass(submenu === 'settings')}
            onClick={() => setSubmenu('settings')}
          >
            <SlidersVertical
              size={15}
              className={submenuTriggerIconClass(submenu === 'settings')}
            />
            <span className="flex-1 min-w-0 truncate">设置</span>
            <ChevronRight size={13} className={submenuTriggerIconClass(submenu === 'settings')} />
          </button>
          {submenu === 'settings' && (
            <div role="menu" aria-label="设置" className={`${SUBMENU_CLASS} !w-44`}>
              <button
                type="button"
                role="menuitem"
                className={SUBMENU_ITEM_CLASS}
                onClick={() => run(() => void selectMiniMusicFolder())}
              >
                <Folder size={15} className="text-zinc-400 shrink-0" />
                <span className="flex-1 min-w-0 truncate">选择文件夹</span>
              </button>
            </div>
          )}
        </div>
      </OverlayShell>
      <SongPropertiesDialog song={propertiesSong} onClose={closeProperties} />
    </>
  )
}
