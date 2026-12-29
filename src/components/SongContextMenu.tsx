import { useEffect, useState, type CSSProperties } from 'react'
import {
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  Heart,
  HeartOff,
  Info,
  ListMusic,
  ListPlus,
  ListStart,
  Maximize2,
  Minus,
  MicVocal,
  Plus,
  Repeat,
  SlidersVertical,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useSongMenuStore } from '../stores/songMenuStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayQueueStore } from '../stores/playQueueStore'
import { usePlaylistStore } from '../stores/playlistStore'
import { anchorFromElement } from '../utils/anchor'
import { useAnchoredOverlay } from '../hooks/useAnchoredOverlay'
import OverlayShell from './OverlayShell'
import { cn } from '../utils/cn'
import { revealInFileManagerLabel } from '../utils/platform'
import {
  setSongsLiked,
  setSongsHidden,
  addSongsToPlaylist,
  openAddSongsDialog,
} from '../utils/songActions'
import { switchMiniPlaylist, selectMiniMusicFolder } from '../utils/miniMenuActions'
import { formatTrackLabel } from '../utils/playbackFeedback'
import api from '../api'
import SongPropertiesDialog from './SongPropertiesDialog'

const ITEM_CLASS =
  'm3-state gravity-press-soft w-full flex items-center gap-2.5 px-3 h-9 rounded-full text-[13px] text-left text-zinc-200 hover:text-white'

const SUBMENU_ITEM_CLASS =
  'm3-state gravity-press-soft w-full flex items-center gap-2.5 px-3 h-9 rounded-full text-[13px] text-left text-zinc-200 hover:text-white disabled:opacity-45 disabled:pointer-events-none'

const SEPARATOR_CLASS = 'my-1 h-px bg-[color:var(--hairline)]'

const MENU_CLASS =
  'theme-overlay z-[120] w-52 p-1.5 rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none overflow-y-auto animate-menu-in'

const COMPACT_MENU_CLASS =
  'theme-overlay z-[120] w-52 p-1.5 rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none overflow-visible animate-menu-in'

const SUBMENU_CLASS =
  'theme-overlay z-[130] w-56 p-1.5 rounded-[16px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none animate-menu-in'

/**
 * 歌曲右键菜单：在任意歌曲行上右键即可「加入歌单 / 加入队列 / 喜欢 / 隐藏」。
 *
 * 菜单内容按 `songs` 批量生效（多选时作用于整个选区），并复用了已有的
 * 批量接口与歌单对话框，不新增后端能力。
 */
export default function SongContextMenu() {
  const menu = useSongMenuStore((s) => s.menu)
  const close = useSongMenuStore((s) => s.close)
  const propertiesSong = useSongMenuStore((s) => s.propertiesSong)
  const openProperties = useSongMenuStore((s) => s.openProperties)
  const closeProperties = useSongMenuStore((s) => s.closeProperties)

  const likedPaths = useLibraryStore((s) => s.likedPaths)
  const hiddenPaths = useLibraryStore((s) => s.hiddenPaths)
  const addBatchToQueue = usePlayQueueStore((s) => s.addBatchToQueue)
  const addToQueueNext = usePlayQueueStore((s) => s.addToQueueNext)

  const { ref, position } = useAnchoredOverlay({
    open: Boolean(menu),
    point: menu,
    onClose: close,
    estimate: { width: 208, height: 220 },
  })

  const [compactSubmenu, setCompactSubmenu] = useState<
    'switch-playlist' | 'add-to-playlist' | 'settings' | null
  >(null)
  const playlists = usePlaylistStore((s) => s.playlists)
  const fetchPlaylists = usePlaylistStore((s) => s.fetchPlaylists)

  useEffect(() => {
    setCompactSubmenu(null)
    if (menu?.miniVariant === 'compact') {
      void fetchPlaylists().catch(() => {})
    }
  }, [menu, fetchPlaylists])

  const revealLabel = revealInFileManagerLabel()

  if (!menu) {
    return (
      <>
        <SongPropertiesDialog song={propertiesSong} onClose={closeProperties} />
      </>
    )
  }

  const { songs } = menu
  const hasSongs = songs.length > 0
  const paths = songs.map((song) => song.path)
  const count = songs.length
  const suffix = count > 1 ? `（${count} 首）` : ''
  const allLiked = hasSongs && paths.every((path) => likedPaths.has(path))
  const allHidden = hasSongs && paths.every((path) => hiddenPaths.has(path))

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

  // 隐藏页右键：按需求只保留「恢复」一项，不提供播放 / 队列 / 歌单 / 喜欢等其它操作
  if (menu.restoreOnly && hasSongs) {
    return (
      <>
        <OverlayShell
          ref={ref}
          role="menu"
          ariaLabel="歌曲操作"
          className={MENU_CLASS}
          style={menuStyle}
        >
          <button
            type="button"
            role="menuitem"
            className={ITEM_CLASS}
            onClick={() => run(() => void setSongsHidden(paths, false))}
          >
            <Eye size={15} className="text-zinc-400 shrink-0" />
            <span>恢复{suffix}</span>
          </button>
        </OverlayShell>
        <SongPropertiesDialog song={propertiesSong} onClose={closeProperties} />
      </>
    )
  }

  const isCompactMini =
    menu.miniVariant === 'compact' &&
    Boolean(menu.onShowMiniQueue || menu.onToggleMiniLyrics || hasSongs)

  // Aura compact 兜底菜单：主菜单两项开关 + 切换歌单 / 加入歌单 / 设置 三个二级子菜单，
  // 不显示最小化、返回主界面或灰色版本信息；与原生 / Windows 弹窗结构保持一致。
  if (isCompactMini) {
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
            onMouseEnter={() => setCompactSubmenu('switch-playlist')}
            onMouseLeave={() => setCompactSubmenu(null)}
          >
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={compactSubmenu === 'switch-playlist'}
              className={submenuTriggerClass(compactSubmenu === 'switch-playlist')}
              onClick={() => setCompactSubmenu('switch-playlist')}
            >
              <Repeat
                size={15}
                className={submenuTriggerIconClass(compactSubmenu === 'switch-playlist')}
              />
              <span className="flex-1 min-w-0 truncate">切换歌单</span>
              <ChevronRight
                size={13}
                className={submenuTriggerIconClass(compactSubmenu === 'switch-playlist')}
              />
            </button>
            {compactSubmenu === 'switch-playlist' && (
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
              onMouseEnter={() => setCompactSubmenu('add-to-playlist')}
              onMouseLeave={() => setCompactSubmenu(null)}
            >
              <button
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={compactSubmenu === 'add-to-playlist'}
                className={submenuTriggerClass(compactSubmenu === 'add-to-playlist')}
                onClick={() => setCompactSubmenu('add-to-playlist')}
              >
                <ListPlus
                  size={15}
                  className={submenuTriggerIconClass(compactSubmenu === 'add-to-playlist')}
                />
                <span className="flex-1 min-w-0 truncate">加入歌单</span>
                <ChevronRight
                  size={13}
                  className={submenuTriggerIconClass(compactSubmenu === 'add-to-playlist')}
                />
              </button>
              {compactSubmenu === 'add-to-playlist' && (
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
                    {allLiked && (
                      <Check size={15} className="text-[var(--primary-color)] shrink-0" />
                    )}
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
            onMouseEnter={() => setCompactSubmenu('settings')}
            onMouseLeave={() => setCompactSubmenu(null)}
          >
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={compactSubmenu === 'settings'}
              className={submenuTriggerClass(compactSubmenu === 'settings')}
              onClick={() => setCompactSubmenu('settings')}
            >
              <SlidersVertical
                size={15}
                className={submenuTriggerIconClass(compactSubmenu === 'settings')}
              />
              <span className="flex-1 min-w-0 truncate">设置</span>
              <ChevronRight
                size={13}
                className={submenuTriggerIconClass(compactSubmenu === 'settings')}
              />
            </button>
            {compactSubmenu === 'settings' && (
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

  // mini 模式右键兜底菜单：与原生菜单保持同一顺序——
  // 分割线上「显示歌词 / 播放列表」，线下「加入歌单 / 最小化」，返回主界面固定最底
  if (menu.onShowMiniQueue || menu.onToggleMiniLyrics || menu.onBackToMain || menu.onMinimize) {
    return (
      <>
        <OverlayShell
          ref={ref}
          role="menu"
          ariaLabel="mini 播放器操作"
          className={MENU_CLASS}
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
              <span>
                {menu.miniVariant === 'compact'
                  ? menu.miniLyricsOpen
                    ? '隐藏小窗歌词'
                    : '显示小窗歌词'
                  : menu.miniLyricsOpen
                    ? '关闭歌词'
                    : '显示歌词'}
              </span>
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
            <div role="separator" className="my-1 h-px bg-[color:var(--hairline)]" />
          )}
          {hasSongs && (
            <>
              <button
                type="button"
                role="menuitem"
                className={ITEM_CLASS}
                onClick={(e) => {
                  const anchor = anchorFromElement(e.currentTarget)
                  close()
                  openAddSongsDialog(paths, anchor)
                }}
              >
                <Plus size={15} className="text-zinc-400 shrink-0" />
                <span>加入歌单</span>
              </button>
            </>
          )}
          {menu.onMinimize && (
            <button
              type="button"
              role="menuitem"
              className={ITEM_CLASS}
              onClick={() => run(() => menu.onMinimize?.())}
            >
              <Minus size={15} className="text-zinc-400 shrink-0" />
              <span>最小化</span>
            </button>
          )}
          {menu.onBackToMain && (
            <button
              type="button"
              role="menuitem"
              className={ITEM_CLASS}
              onClick={() => run(() => menu.onBackToMain?.())}
            >
              <Maximize2 size={15} className="text-zinc-400 shrink-0" />
              <span>返回主界面</span>
            </button>
          )}
          {menu.miniVariant === 'compact' && menu.miniVersionLabel && (
            <>
              <div role="separator" className={SEPARATOR_CLASS} />
              <div
                data-mini-version-info
                className="px-3 py-1 text-[11px] leading-4 text-zinc-500 select-none whitespace-nowrap"
              >
                {menu.miniVersionLabel}
              </div>
            </>
          )}
        </OverlayShell>
        <SongPropertiesDialog song={propertiesSong} onClose={closeProperties} />
      </>
    )
  }

  return (
    <>
      <OverlayShell
        ref={ref}
        role="menu"
        ariaLabel="歌曲操作"
        className={MENU_CLASS}
        style={menuStyle}
      >
        {hasSongs && (
          <>
            {count === 1 && (
              <button
                type="button"
                role="menuitem"
                className={ITEM_CLASS}
                onClick={() =>
                  run(() => {
                    addToQueueNext(songs[0])
                    toast(`已设为下一首播放：${formatTrackLabel(songs[0])}`)
                  })
                }
              >
                <ListStart size={15} className="text-zinc-400 shrink-0" />
                <span>下一首播放</span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              className={ITEM_CLASS}
              onClick={() =>
                run(() => {
                  addBatchToQueue(songs)
                  toast(
                    count === 1
                      ? `已添加到播放队列：${formatTrackLabel(songs[0])}`
                      : `已将 ${count} 首歌添加到播放队列`
                  )
                })
              }
            >
              <ListPlus size={15} className="text-zinc-400 shrink-0" />
              <span>加入播放队列{suffix}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              className={ITEM_CLASS}
              onClick={(e) => {
                // 浮层贴到被点击的「加入歌单」菜单项，而不是整个右键菜单的矩形（会离鼠标很远）
                const anchor = anchorFromElement(e.currentTarget)
                close()
                openAddSongsDialog(paths, anchor)
              }}
            >
              <Plus size={15} className="text-zinc-400 shrink-0" />
              <span>加入歌单…{suffix}</span>
            </button>

            <div className={SEPARATOR_CLASS} role="separator" />

            {count > 1 ? (
              <>
                {/* 多选右键与批量工具栏保持同一组动作：喜欢 / 取消喜欢、隐藏 / 恢复 */}
                <button
                  type="button"
                  role="menuitem"
                  className={ITEM_CLASS}
                  onClick={() => run(() => void setSongsLiked(paths, true))}
                >
                  <Heart
                    size={15}
                    className="text-[var(--primary-color)] shrink-0"
                    fill="currentColor"
                  />
                  <span>喜欢{suffix}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={ITEM_CLASS}
                  onClick={() => run(() => void setSongsLiked(paths, false))}
                >
                  <HeartOff size={15} className="text-zinc-400 shrink-0" />
                  <span>取消喜欢{suffix}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={ITEM_CLASS}
                  onClick={() => run(() => void setSongsHidden(paths, true))}
                >
                  <EyeOff size={15} className="text-zinc-400 shrink-0" />
                  <span>隐藏{suffix}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={ITEM_CLASS}
                  onClick={() => run(() => void setSongsHidden(paths, false))}
                >
                  <Eye size={15} className="text-zinc-400 shrink-0" />
                  <span>恢复{suffix}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  role="menuitem"
                  className={ITEM_CLASS}
                  onClick={() => run(() => void setSongsLiked(paths, !allLiked))}
                >
                  {allLiked ? (
                    <HeartOff size={15} className="text-[var(--primary-color)] shrink-0" />
                  ) : (
                    <Heart size={15} className="text-zinc-400 shrink-0" />
                  )}
                  <span>{allLiked ? '取消喜欢' : '喜欢'}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={ITEM_CLASS}
                  onClick={() => run(() => void setSongsHidden(paths, !allHidden))}
                >
                  {allHidden ? (
                    <Eye size={15} className="text-zinc-400 shrink-0" />
                  ) : (
                    <EyeOff size={15} className="text-zinc-400 shrink-0" />
                  )}
                  <span>{allHidden ? '恢复' : '隐藏'}</span>
                </button>
              </>
            )}

            <div className={SEPARATOR_CLASS} role="separator" />

            {count === 1 && !menu.onMinimize && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  className={ITEM_CLASS}
                  onClick={() =>
                    run(() => {
                      void api.revealSongInFolder(paths[0]).catch((err) => {
                        toast.error(err instanceof Error ? err.message : '无法打开所在文件夹')
                      })
                    })
                  }
                >
                  <FolderOpen size={15} className="text-zinc-400 shrink-0" />
                  <span>{revealLabel}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={ITEM_CLASS}
                  onClick={() => run(() => openProperties(songs[0]))}
                >
                  <Info size={15} className="text-zinc-400 shrink-0" />
                  <span>歌曲属性</span>
                </button>
              </>
            )}

            {menu.onRemoveFromPlaylist && (
              <>
                <div className={SEPARATOR_CLASS} role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className={cn(ITEM_CLASS, 'text-red-300 hover:text-red-200')}
                  onClick={() => run(() => menu.onRemoveFromPlaylist?.(paths))}
                >
                  <X size={15} className="shrink-0" />
                  <span>从歌单移除{suffix}</span>
                </button>
              </>
            )}
          </>
        )}
      </OverlayShell>
      <SongPropertiesDialog song={propertiesSong} onClose={closeProperties} />
    </>
  )
}
