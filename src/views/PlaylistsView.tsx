import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/shallow'
import {
  ChevronLeft,
  Download,
  GripVertical,
  ListMusic,
  ListPlus,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import api from '../api'
import { usePlayerStore } from '../stores/playerStore'
import { usePlayQueueStore } from '../stores/playQueueStore'
import { useLibraryStore } from '../stores/libraryStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { usePlaylistStore } from '../stores/playlistStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { useEntityNavStore } from '../stores/entityNavStore'
import { confirmDialog } from '../stores/dialogStore'
import { getOnPrimary } from '../config/themes'
import SongList from '../components/SongList'
import ViewHeader from '../components/ViewHeader'
import Tooltip from '../components/Tooltip'
import VirtualCoverGrid, { type VirtualCoverGridHandle } from '../components/VirtualCoverGrid'
import PlaylistContextMenu, {
  type PlaylistContextMenuState,
} from '../components/PlaylistContextMenu'
import NowPlayingButton from '../components/NowPlayingButton'
import PlayAllSplitButton from '../components/PlayAllSplitButton'
import EntityRail from '../components/EntityRail'
import { useLocateCurrentSong } from '../hooks/useLocateCurrentSong'
import { LOCATE_CURRENT_EVENT, useDebouncedValue, usePersistedSearch, useSongSort } from '../hooks'
import { useSongCover } from '../hooks/useSongCover'
import { usePlayerBarSurfaceVars } from '../hooks/usePlayerBarSurface'
import { formatDuration } from '../utils/format'
import { anchorFromElement } from '../utils/anchor'
import { filterByQuery } from '../utils/songUtils'
import { cn } from '../utils/cn'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { handleError } from '../utils/errorHandler'
import { NAV_BACK_EVENT } from '../utils/navigationEvents'
import type { PlaylistSummary, Song } from '../types'
import { matchesSearchQuery, prepareSearchQuery } from '../utils/pinyinMatch'

const GRID_COLUMNS = 'repeat(auto-fill, minmax(150px, 1fr))'

const CARD_ACTION_BTN =
  'm3-state w-8 h-8 rounded-full flex items-center justify-center bg-[var(--scrim)] backdrop-blur-sm border border-white/10'

/**
 * 歌单封面：首曲封面的 512px 高清图（卡片会涨到 200px 以上，200px 档会被放大发糊）；
 * 空歌单或无封面时用主题色 tonal 渐变 + 列表图标占位。
 *
 * 虚拟网格只挂载视口附近行，视口附近时由 preload 调度请求；详情头只有一张直接加载（eager）。
 */
const PlaylistCoverArt = memo(function PlaylistCoverArt({
  coverPath,
  className,
  eager = false,
  preload = false,
}: {
  coverPath: string | null
  className?: string
  eager?: boolean
  preload?: boolean
}) {
  const { cover } = useSongCover(coverPath ?? '', 'xlarge', eager || preload)

  return (
    <div className={cn('overflow-hidden bg-[var(--surface-2)]', className)}>
      {cover ? (
        <img
          src={`data:image/jpeg;base64,${cover}`}
          alt=""
          decoding="async"
          className="w-full h-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.06]"
          draggable={false}
        />
      ) : (
        <div
          className="w-full h-full flex items-center justify-center"
          style={{
            background:
              'linear-gradient(145deg, color-mix(in srgb, var(--primary-color) 24%, var(--surface-2)), var(--surface-2) 72%)',
          }}
        >
          <ListMusic size={44} strokeWidth={1.5} style={{ color: 'var(--on-primary-container)' }} />
        </div>
      )}
    </div>
  )
})

const railPlaylistKey = (playlist: PlaylistSummary) => playlist.id
const railPlaylistLabel = (playlist: PlaylistSummary) => playlist.name

/** 二级菜单（左侧封面栏）：歌单方图；外层容器决定小 / 大尺寸，选中时只在封面边缘加主色描边 */
const RailPlaylistCover = memo(function RailPlaylistCover({
  playlist,
  active,
}: {
  playlist: PlaylistSummary
  active: boolean
}) {
  const { cover } = useSongCover(playlist.cover_path ?? '', 'xlarge', true)
  return (
    <span
      className={cn(
        'flex h-full w-full items-center justify-center overflow-hidden rounded-[22%] border border-[color:var(--hairline)] bg-[var(--surface-2)]',
        active && 'border-transparent'
      )}
      style={active ? { boxShadow: '0 0 0 2px var(--primary-color, #fff)' } : undefined}
    >
      {cover ? (
        <img
          src={`data:image/jpeg;base64,${cover}`}
          alt=""
          decoding="async"
          className="h-full w-full object-cover"
          draggable={false}
        />
      ) : (
        <ListMusic
          className="h-[42%] w-[42%]"
          strokeWidth={1.5}
          style={{ color: 'var(--on-primary-container)' }}
          aria-hidden="true"
        />
      )}
    </span>
  )
})

interface PlaylistCardProps {
  playlist: PlaylistSummary
  isLocateTarget?: boolean
  preload?: boolean
  onOpen: (playlist: PlaylistSummary) => void
  onRename: (playlist: PlaylistSummary) => void
  onDelete: (playlist: PlaylistSummary) => void
  onContextMenu: (playlist: PlaylistSummary, x: number, y: number) => void
  reorderEnabled?: boolean
  /** 正在拖动排序：所有卡片暂停 hover / 指针交互，由网格的预览 transform 负责让位 */
  dragActive?: boolean
  /** 拖动中的源卡片：在原位显示虚线占位框（实际位置由网格的预览 transform 平滑移动） */
  isPlaceholder?: boolean
  onReorderPointerDown?: (playlist: PlaylistSummary, e: React.PointerEvent<HTMLElement>) => void
}

const PlaylistCard = memo(function PlaylistCard({
  playlist,
  isLocateTarget = false,
  preload = false,
  onOpen,
  onRename,
  onDelete,
  onContextMenu,
  reorderEnabled = false,
  dragActive = false,
  isPlaceholder = false,
  onReorderPointerDown,
}: PlaylistCardProps) {
  return (
    <div
      className={cn(
        'group relative rounded-[16px] transition-[opacity,transform] duration-150 ease-out',
        reorderEnabled && 'touch-none',
        (dragActive || isPlaceholder) && 'pointer-events-none',
        isLocateTarget && 'song-locate-pulse'
      )}
      data-playlist-id={playlist.id}
      data-playlist-dragging={isPlaceholder ? 'true' : undefined}
      data-context-hint
      onPointerDown={reorderEnabled ? (e) => onReorderPointerDown?.(playlist, e) : undefined}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onContextMenu(playlist, e.clientX, e.clientY)
      }}
    >
      <div className="relative">
        {isPlaceholder ? (
          <div className="aspect-square w-full rounded-[16px] border-2 border-dashed border-white/25 bg-white/[0.04]" />
        ) : (
          <>
            <PlaylistCoverArt
              coverPath={playlist.cover_path}
              preload={preload}
              className={cn(
                'aspect-square w-full rounded-[16px]',
                'border border-[color:var(--hairline)] shadow-[0_12px_28px_-18px_rgba(0,0,0,0.85)]',
                'transition-[transform,box-shadow,border-color] duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                'group-hover:-translate-y-1 group-hover:border-white/15 group-hover:shadow-[0_20px_40px_-18px_rgba(0,0,0,0.8)]',
                'group-active:scale-[0.98]'
              )}
            />

            {/* 右上角：重命名 / 删除（悬停或键盘聚焦时出现） */}
            <div className="absolute right-2.5 top-2.5 z-10 flex items-center gap-1 opacity-0 -translate-y-1 pointer-events-none transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:opacity-100 group-hover:translate-y-0 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:translate-y-0 group-focus-within:pointer-events-auto">
              <Tooltip label="重命名">
                <button
                  type="button"
                  data-card-action
                  onClick={(e) => {
                    e.stopPropagation()
                    onRename(playlist)
                  }}
                  className={cn(CARD_ACTION_BTN, 'gravity-press text-zinc-200 hover:text-white')}
                  aria-label={`重命名歌单 ${playlist.name}`}
                >
                  <Pencil size={14} />
                </button>
              </Tooltip>
              <Tooltip label="删除">
                <button
                  type="button"
                  data-card-action
                  onClick={(e) => {
                    e.stopPropagation()
                    onDelete(playlist)
                  }}
                  className={cn(CARD_ACTION_BTN, 'gravity-press text-zinc-200 hover:text-red-300')}
                  aria-label={`删除歌单 ${playlist.name}`}
                >
                  <Trash2 size={14} />
                </button>
              </Tooltip>
            </div>

            {/* 与专辑卡保持一致的悬停反馈：只放大封面，不叠播放按钮
                （右下角那个圆形播放 FAB 会盖住封面一角，想播放整张歌单进详情用「播放全部」） */}
          </>
        )}
      </div>

      <div className={cn('mt-2.5', isPlaceholder && 'opacity-0')}>
        <p
          className="text-[13px] font-medium text-white leading-snug line-clamp-2 break-words min-h-[36px]"
          title={playlist.name}
        >
          {playlist.name}
        </p>
        <p className="text-[11px] text-zinc-500 truncate mt-1 tabular-nums">
          {playlist.song_count} 首
        </p>
      </div>

      {/* 整卡点击打开歌单详情 */}
      {!isPlaceholder && (
        <button
          type="button"
          onClick={() => onOpen(playlist)}
          className={cn(
            'absolute inset-0 z-0 rounded-[16px] focus-visible:outline-2 focus-visible:outline-offset-2',
            reorderEnabled ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
          )}
          aria-label={`查看歌单 ${playlist.name}`}
        />
      )}
    </div>
  )
})

interface PlaylistDragPreviewProps {
  playlist: PlaylistSummary
  width: number
  left: number
  top: number
  ghostRef: React.RefObject<HTMLDivElement | null>
}

/** 手机 App 式「拿起来」的悬浮预览卡：fixed 跟随指针，由 pointermove 直接改 transform，不触发 React 重渲染 */
const PlaylistDragPreview = memo(function PlaylistDragPreview({
  playlist,
  width,
  left,
  top,
  ghostRef,
}: PlaylistDragPreviewProps) {
  return createPortal(
    <div
      ref={ghostRef}
      data-playlist-drag-ghost
      aria-hidden="true"
      className="pointer-events-none fixed left-0 top-0 z-[120]"
      style={{
        width,
        transform: `translate3d(${left}px, ${top}px, 0)`,
      }}
    >
      <div className="playlist-drag-lift origin-center will-change-transform">
        <PlaylistCoverArt
          coverPath={playlist.cover_path}
          eager
          className="aspect-square w-full rounded-[16px] border border-white/25 shadow-[0_28px_64px_-18px_rgba(0,0,0,0.92)]"
        />
        <div className="mt-2.5 px-0.5">
          <p className="text-[13px] font-medium text-white leading-snug line-clamp-2 break-words min-h-[36px]">
            {playlist.name}
          </p>
          <p className="text-[11px] text-zinc-400 truncate mt-1 tabular-nums">
            {playlist.song_count} 首
          </p>
        </div>
      </div>
    </div>,
    document.body
  )
})

function PlaylistsEmptyState({
  title,
  description,
  icon,
  action,
}: {
  title: string
  description: string
  icon: React.ReactNode
  action?: React.ReactNode
}) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center px-6 text-center animate-card-in">
      <div className="w-14 h-14 rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-1)] flex items-center justify-center text-zinc-500 mb-5">
        {icon}
      </div>
      <p className="text-[15px] font-medium text-zinc-300">{title}</p>
      {description && <p className="text-[12px] text-zinc-600 mt-1.5">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

interface PlaylistDetailProps {
  playlist: PlaylistSummary
  currentSongPath: string | null
  likedPaths: Set<string>
  hiddenPaths: Set<string>
  onBack: () => void
  onRename: (playlist: PlaylistSummary) => void
  onDelete: (playlist: PlaylistSummary) => void
  onExport?: (playlist: PlaylistSummary) => void
  onToggleLike: (path: string) => void
  onToggleHidden: (path: string) => void
  onBatchLike: (paths: string[], liked: boolean) => void
  onBatchHide: (paths: string[], hidden: boolean) => void
  onSearchQueryChange?: (query: string) => void
  /** 「正在播放」按钮点击：外层可切换包含当前歌曲的歌单后再定位 */
  onLocateCurrentClick?: () => void
  /** 跨视图跳转 / 切换歌单后延迟定位当前歌曲（等歌单曲目加载完成） */
  locateRequest?: { seq: number; path: string } | null
  onLocateHandled?: (seq: number) => void
}

function PlaylistDetail({
  playlist,
  currentSongPath,
  likedPaths,
  hiddenPaths,
  onBack,
  onRename,
  onDelete,
  onExport,
  onToggleLike,
  onToggleHidden,
  onBatchLike,
  onBatchHide,
  onSearchQueryChange,
  onLocateCurrentClick,
  locateRequest,
  onLocateHandled,
}: PlaylistDetailProps) {
  const primaryColor = useThemeStore(selectPrimaryColor)
  const playSong = usePlayerStore((s) => s.playSong)
  const searchSurfaceVars = usePlayerBarSurfaceVars()
  const songsVersion = usePlaylistStore((s) => s.songsVersion)
  const removeSongFromPlaylist = usePlaylistStore((s) => s.removeSongFromPlaylist)
  const removeSongsFromPlaylist = usePlaylistStore((s) => s.removeSongsFromPlaylist)
  const openAddSongs = usePlaylistDialogStore((s) => s.openAddSongs)

  const [songs, setSongs] = useState<Song[]>([])
  const [loadingSongs, setLoadingSongs] = useState(true)

  // 歌单曲目（playlist.id 变化或 store.songsVersion 递增时重新拉取）
  useEffect(() => {
    let cancelled = false
    setLoadingSongs(true)
    api
      .getPlaylistSongs(playlist.id)
      .then((list) => {
        if (cancelled) return
        setSongs(list)
        setLoadingSongs(false)
      })
      .catch((err) => {
        if (cancelled) return
        setLoadingSongs(false)
        handleError(err, '加载歌单歌曲')
      })
    return () => {
      cancelled = true
    }
  }, [playlist.id, songsVersion])

  // 全局隐藏口径：歌单详情、歌曲数、时长与播放队列都不包含隐藏歌曲
  const visibleSongs = useMemo(
    () => songs.filter((song) => !hiddenPaths.has(song.path)),
    [songs, hiddenPaths]
  )
  const [searchInput, setSearchInput] = usePersistedSearch(`playlist-detail:${playlist.id}`)
  const searchQuery = useDebouncedValue(searchInput, 300)
  const searchedSongs = useMemo(
    () => filterByQuery(visibleSongs, searchQuery),
    [visibleSongs, searchQuery]
  )

  useEffect(() => {
    onSearchQueryChange?.(searchQuery)
  }, [searchQuery, onSearchQueryChange])

  const {
    sortedItems,
    titleSort,
    artistSort,
    albumSort,
    durationSort,
    handleTitleSort,
    handleArtistSort,
    handleAlbumSort,
    handleDurationSort,
  } = useSongSort(searchedSongs, likedPaths, 'playlist-detail', undefined)
  const { listRef, locateCurrent } = useLocateCurrentSong('当前播放的歌曲不在该歌单中')

  // 跨视图右键跳转 / 二级菜单自动切换：歌单曲目加载完成后再定位并高亮当前歌曲
  useEffect(() => {
    if (!locateRequest || loadingSongs) return
    locateCurrent()
    onLocateHandled?.(locateRequest.seq)
  }, [locateRequest, loadingSongs, locateCurrent, onLocateHandled])

  const likedCount = useMemo(
    () => visibleSongs.filter((song) => likedPaths.has(song.path)).length,
    [visibleSongs, likedPaths]
  )
  const totalDuration = useMemo(
    () => visibleSongs.reduce((sum, song) => sum + (song.duration > 0 ? song.duration : 0), 0),
    [visibleSongs]
  )

  const handlePlay = useCallback(
    (song: Song) => {
      void playSong(song, sortedItems, 'playlist', playlist.id)
    },
    [playSong, sortedItems, playlist.id]
  )

  const handlePlayAll = useCallback(() => {
    if (sortedItems.length === 0) return
    // 从歌单里随机挑一首作为起点，避免每次「播放全部」都从排序第一首开始
    const startIndex = Math.floor(Math.random() * sortedItems.length)
    const startSong = sortedItems[startIndex]
    if (startSong) void playSong(startSong, sortedItems, 'playlist', playlist.id)
  }, [playSong, sortedItems, playlist.id])

  const handlePlayAllFromStart = useCallback(() => {
    const firstSong = sortedItems[0]
    if (firstSong) void playSong(firstSong, sortedItems, 'playlist', playlist.id)
  }, [playSong, sortedItems, playlist.id])

  const restoreRemovedSongs = useCallback(
    async (removedPaths: string[], orderedPaths: string[]) => {
      try {
        const store = usePlaylistStore.getState()
        await store.addSongsToPlaylist(playlist.id, removedPaths)
        await store.reorderPlaylistSongs(playlist.id, orderedPaths)
        toast.success(`已恢复 ${removedPaths.length} 首歌曲`)
      } catch (error) {
        handleError(error, '撤销移出歌单')
      }
    },
    [playlist.id]
  )

  const handleRemoveSong = useCallback(
    async (path: string) => {
      const beforePaths = songs.map((song) => song.path)
      try {
        await removeSongFromPlaylist(playlist.id, path)
        // 乐观移除，store.songsVersion 递增后会再与后端对齐
        setSongs((prev) => prev.filter((song) => song.path !== path))
        toast('已从歌单移除', {
          duration: 5000,
          action: {
            label: '撤销',
            onClick: () => void restoreRemovedSongs([path], beforePaths),
          },
        })
      } catch (error) {
        handleError(error, '移出歌单')
      }
    },
    [songs, playlist.id, removeSongFromPlaylist, restoreRemovedSongs]
  )

  const handleBatchRemove = useCallback(
    async (paths: string[]) => {
      const beforePaths = songs.map((song) => song.path)
      try {
        const removed = await removeSongsFromPlaylist(playlist.id, paths)
        if (removed > 0) {
          const removedSet = new Set(paths)
          const actuallyRemoved = beforePaths.filter((p) => removedSet.has(p))
          setSongs((prev) => prev.filter((song) => !removedSet.has(song.path)))
          toast.success(`已从歌单移除 ${removed} 首`, {
            action: {
              label: '撤销',
              onClick: () => void restoreRemovedSongs(actuallyRemoved, beforePaths),
            },
          })
        }
      } catch (error) {
        handleError(error, '批量移出歌单')
      }
    },
    [songs, playlist.id, removeSongsFromPlaylist, restoreRemovedSongs]
  )

  return (
    <div className="h-full flex flex-col select-none">
      {/* 顶栏：与其他详情视图一致 —— 返回 + 面包屑，右侧「正在播放」在搜索框左侧 */}
      <div
        className="view-subheader window-controls-safe px-6 pt-4 pb-2 flex items-center gap-1.5 flex-shrink-0"
        data-drag-region
      >
        <Tooltip label="返回歌单列表 (Esc)" side="bottom" align="left">
          <button
            type="button"
            onClick={onBack}
            className="m3-state gravity-press -ml-2 w-10 h-10 rounded-full flex items-center justify-center text-zinc-300 hover:text-white"
            aria-label="返回歌单列表"
          >
            <ChevronLeft size={22} />
          </button>
        </Tooltip>
        <span className="eyebrow">歌单</span>
        <div className="ml-auto flex items-center gap-2 min-w-0">
          <NowPlayingButton onClick={onLocateCurrentClick ?? locateCurrent} />
          <div className="view-search-surface relative group min-w-0" style={searchSurfaceVars}>
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 transition-colors duration-200 group-focus-within:text-zinc-200"
              size={15}
            />
            <input
              type="text"
              id="search-input"
              placeholder="搜索歌曲 / 歌手 / 专辑"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="在歌单内搜索歌曲"
              title="支持中文、拼音全拼或首字母搜索"
              className={cn(
                'pl-9 h-9 rounded-full text-[12px] w-44 sm:w-56 bg-[var(--surface-2)] text-white placeholder-zinc-600 border border-[color:var(--hairline)] focus:outline-none focus:bg-[var(--surface-3)] transition-[border-color] duration-200',
                searchInput ? 'pr-8' : 'pr-3'
              )}
            />
            {searchInput && (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => setSearchInput('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-500 hover:text-white"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 歌单信息头 */}
      <div className="px-6 pb-5 flex items-end gap-5 sm:gap-6 flex-shrink-0">
        <Tooltip label="点击封面播放全部歌曲" side="bottom" align="left">
          <button
            type="button"
            onClick={handlePlayAll}
            disabled={sortedItems.length === 0 || loadingSongs}
            aria-label={`播放歌单 ${playlist.name}（封面）`}
            className={cn(
              'group relative block flex-shrink-0 cursor-pointer rounded-[24px] transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)] hover:scale-[1.02] active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 disabled:cursor-default disabled:hover:scale-100'
            )}
          >
            <PlaylistCoverArt
              coverPath={playlist.cover_path}
              eager
              className="w-32 h-32 sm:w-40 sm:h-40 rounded-[24px] border border-[color:var(--hairline)] shadow-[0_20px_44px_-20px_rgba(0,0,0,0.85)]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-[24px] bg-black/0 transition-colors duration-300 group-hover:bg-black/30 group-focus-visible:bg-black/30 group-active:bg-black/40"
            >
              <span
                className="flex h-12 w-12 translate-y-1 scale-75 items-center justify-center rounded-full opacity-0 shadow-[0_10px_26px_-8px_rgba(0,0,0,0.65)] transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)] group-hover:translate-y-0 group-hover:scale-100 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:scale-100 group-focus-visible:opacity-100"
                style={{
                  backgroundColor: primaryColor,
                  color: getOnPrimary(primaryColor),
                }}
              >
                <Play size={20} fill="currentColor" className="translate-x-[1px]" />
              </span>
            </span>
          </button>
        </Tooltip>
        <div className="min-w-0 flex-1 pb-0.5">
          <h2
            className="text-[24px] sm:text-[30px] font-bold text-white leading-tight tracking-[-0.02em] line-clamp-2 break-words"
            title={playlist.name}
          >
            {playlist.name}
          </h2>
          <div className="flex flex-wrap items-center gap-2 mt-3 text-[11px] text-zinc-400">
            <span className="px-2.5 h-6 inline-flex items-center rounded-full bg-white/[0.06] border border-[color:var(--hairline)] tabular-nums">
              {loadingSongs ? playlist.song_count : visibleSongs.length} 首
            </span>
            {!loadingSongs && visibleSongs.length > 0 && (
              <span className="px-2.5 h-6 inline-flex items-center rounded-full bg-white/[0.06] border border-[color:var(--hairline)] tabular-nums">
                共 {formatDuration(totalDuration)}
              </span>
            )}
            {searchQuery.trim() && (
              <span className="px-2.5 h-6 inline-flex items-center rounded-full bg-white/[0.06] border border-[color:var(--hairline)] tabular-nums">
                匹配 {sortedItems.length} 首
              </span>
            )}
            {likedCount > 0 && (
              <span
                className="px-2.5 h-6 inline-flex items-center rounded-full tabular-nums"
                style={{ backgroundColor: 'var(--primary-container)', color: primaryColor }}
              >
                已喜欢 {likedCount} 首
              </span>
            )}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <PlayAllSplitButton
              onRandomPlay={handlePlayAll}
              onOrderedPlay={handlePlayAllFromStart}
              disabled={sortedItems.length === 0 || loadingSongs}
              ariaLabel={`随机选择起点播放歌单 ${playlist.name}`}
            />
            <button
              type="button"
              onClick={(e) =>
                openAddSongs(playlist.id, playlist.name, anchorFromElement(e.currentTarget))
              }
              className="m3-state inline-flex items-center gap-2 h-11 px-5 rounded-full text-[13px] font-medium bg-white/[0.06] text-zinc-200 hover:text-white"
            >
              <ListPlus size={16} />
              添加歌曲
            </button>
            <div className="ml-1 flex items-center gap-1">
              {onExport && (
                <Tooltip label="导出为 M3U" side="top" align="center">
                  <button
                    type="button"
                    onClick={() => onExport(playlist)}
                    className="m3-state gravity-press w-11 h-11 rounded-full flex items-center justify-center text-zinc-400 hover:text-white"
                    aria-label={`导出歌单 ${playlist.name} 为 M3U`}
                  >
                    <Download size={16} />
                  </button>
                </Tooltip>
              )}
              <Tooltip label="重命名歌单" side="top" align="center">
                <button
                  type="button"
                  onClick={() => onRename(playlist)}
                  className="m3-state gravity-press w-11 h-11 rounded-full flex items-center justify-center text-zinc-400 hover:text-white"
                  aria-label={`重命名歌单 ${playlist.name}`}
                >
                  <Pencil size={16} />
                </button>
              </Tooltip>
              <Tooltip label="删除歌单" side="top" align="center">
                <button
                  type="button"
                  onClick={() => onDelete(playlist)}
                  className="m3-state gravity-press w-11 h-11 rounded-full flex items-center justify-center text-zinc-400 hover:text-red-400"
                  aria-label={`删除歌单 ${playlist.name}`}
                >
                  <Trash2 size={16} />
                </button>
              </Tooltip>
            </div>
          </div>
        </div>
      </div>

      {/* 曲目列表（带「从歌单移除」列与批量移出） */}
      <div className="flex-1 min-h-0">
        <SongList
          ref={listRef}
          songs={sortedItems}
          currentSongPath={currentSongPath}
          likedPaths={likedPaths}
          hiddenPaths={hiddenPaths}
          onPlay={handlePlay}
          onToggleLike={onToggleLike}
          onToggleHidden={onToggleHidden}
          onBatchLike={onBatchLike}
          onBatchHide={onBatchHide}
          showRemoveFromPlaylist
          onRemoveFromPlaylist={handleRemoveSong}
          onBatchRemoveFromPlaylist={handleBatchRemove}
          showHeader
          onTitleSort={handleTitleSort}
          onArtistSort={handleArtistSort}
          onAlbumSort={handleAlbumSort}
          onDurationSort={handleDurationSort}
          durationSort={durationSort}
          titleSort={titleSort}
          artistSort={artistSort}
          albumSort={albumSort}
          source="playlist"
          searchQuery={searchQuery}
          isLoading={loadingSongs}
          emptyIcon={<ListMusic size={22} />}
          emptyTitle={
            visibleSongs.length > 0 && searchedSongs.length === 0
              ? '没有匹配的歌曲'
              : songs.length > 0 && visibleSongs.length === 0
                ? '歌单里的歌曲都已隐藏'
                : '歌单还是空的'
          }
          emptyDescription={
            songs.length > 0 && visibleSongs.length === 0
              ? '可在「已隐藏」列表中恢复这些歌曲'
              : visibleSongs.length > 0 && searchedSongs.length === 0
                ? '换个关键词试试'
                : '点击「添加歌曲」从曲库挑选歌曲加入'
          }
        />
      </div>
    </div>
  )
}

interface PlaylistDragState {
  playlist: PlaylistSummary
  /** 拖动中的预览顺序（歌单 id 列表），松手时按此顺序持久化 */
  previewOrder: string[]
  /** 悬浮预览卡的初始位置与宽度（fixed 坐标） */
  left: number
  top: number
  width: number
  grabOffsetX: number
  grabOffsetY: number
}

export default function PlaylistsView() {
  const [searchInput, setSearchInput] = usePersistedSearch('playlists')
  const searchQuery = useDebouncedValue(searchInput, 300)
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null)
  const [railSearchQuery, setRailSearchQuery] = useState('')

  const playlists = usePlaylistStore((s) => s.playlists)
  const isLoading = usePlaylistStore((s) => s.isLoading)
  const fetchPlaylists = usePlaylistStore((s) => s.fetchPlaylists)
  const deletePlaylist = usePlaylistStore((s) => s.deletePlaylist)
  const duplicatePlaylist = usePlaylistStore((s) => s.duplicatePlaylist)
  const importPlaylistM3u = usePlaylistStore((s) => s.importPlaylistM3u)
  const reorderPlaylists = usePlaylistStore((s) => s.reorderPlaylists)
  const entityNavRequest = useEntityNavStore((s) => s.request)
  const consumeEntityNav = useEntityNavStore((s) => s.consume)

  const openCreate = usePlaylistDialogStore((s) => s.openCreate)
  const openRename = usePlaylistDialogStore((s) => s.openRename)
  const openCover = usePlaylistDialogStore((s) => s.openCover)
  const [contextMenu, setContextMenu] = useState<PlaylistContextMenuState | null>(null)

  const currentSong = usePlayerStore((s) => s.currentSong)
  const playSong = usePlayerStore((s) => s.playSong)
  const [locatedPlaylistId, setLocatedPlaylistId] = useState<string | null>(null)
  const [locateRequest, setLocateRequest] = useState<{ seq: number; path: string } | null>(null)
  const locateRequestSeqRef = useRef(0)
  const [playingPlaylistIds, setPlayingPlaylistIds] = useState<string[]>([])
  const queueSource = usePlayQueueStore((s) => s.queueSource)
  const queueSourceKey = usePlayQueueStore((s) => s.queueSourceKey)
  const [dragState, setDragState] = useState<PlaylistDragState | null>(null)
  const ghostRef = useRef<HTMLDivElement | null>(null)
  const dragCleanupRef = useRef<(() => void) | null>(null)
  const locateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const gridRef = useRef<VirtualCoverGridHandle>(null)

  useEffect(() => {
    return () => {
      if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
      dragCleanupRef.current?.()
      dragCleanupRef.current = null
    }
  }, [])

  const requestLocateCurrentSong = useCallback((path: string) => {
    locateRequestSeqRef.current += 1
    setLocateRequest({ seq: locateRequestSeqRef.current, path })
  }, [])
  const handleLocateHandled = useCallback((seq: number) => {
    setLocateRequest((prev) => (prev?.seq === seq ? null : prev))
  }, [])

  // 二级菜单小标记：查询当前歌曲所在的全部歌单（含队列来源歌单，避免拉取期间闪烁）
  useEffect(() => {
    let cancelled = false
    if (!currentSong) {
      setPlayingPlaylistIds([])
      return
    }
    Promise.resolve(api.getPlaylistsForSong(currentSong.path))
      .then((ids) => {
        if (!cancelled) setPlayingPlaylistIds(Array.isArray(ids) ? ids : [])
      })
      .catch(() => {
        if (!cancelled) setPlayingPlaylistIds([])
      })
    return () => {
      cancelled = true
    }
  }, [currentSong])

  const playingPlaylistKeys = useMemo(() => {
    const set = new Set(playingPlaylistIds)
    if (queueSource === 'playlist' && queueSourceKey) set.add(queueSourceKey)
    return set
  }, [playingPlaylistIds, queueSource, queueSourceKey])

  const { likedPaths, hiddenPaths, toggleLike, toggleHidden, batchToggleLike, batchToggleHidden } =
    useLibraryStore(
      useShallow((s) => ({
        likedPaths: s.likedPaths,
        hiddenPaths: s.hiddenPaths,
        toggleLike: s.toggleLike,
        toggleHidden: s.toggleHidden,
        batchToggleLike: s.batchToggleLike,
        batchToggleHidden: s.batchToggleHidden,
      }))
    )

  const primaryColor = useThemeStore(selectPrimaryColor)

  useEffect(() => {
    void fetchPlaylists()
  }, [fetchPlaylists])

  const filteredPlaylists = useMemo(() => {
    const prepared = prepareSearchQuery(searchQuery)
    if (!prepared) return playlists
    return playlists.filter((playlist) => matchesSearchQuery(playlist.name, prepared))
  }, [playlists, searchQuery])

  // 非二级菜单状态（歌单网格）下允许拖动卡片调整歌单相对位置；搜索过滤时禁用避免顺序歧义
  const canReorderPlaylists =
    playlists.length > 1 && filteredPlaylists.length === playlists.length && !searchQuery.trim()

  const handlePlaylistReorderPointerDown = useCallback(
    (playlist: PlaylistSummary, e: React.PointerEvent<HTMLElement>) => {
      if (!canReorderPlaylists || (e.button !== undefined && e.button !== 0)) return
      const origin = e.target as HTMLElement | null
      // 右上角重命名 / 删除按钮不触发卡片拖动
      if (origin?.closest('[data-card-action]')) return
      const cardEl = origin?.closest('[data-playlist-id]') as HTMLElement | null
      const baseIds = playlists.map((item) => item.id)
      const fromIndex = baseIds.indexOf(playlist.id)
      if (!cardEl || fromIndex < 0) return

      const startX = e.clientX
      const startY = e.clientY
      let lastX = startX
      let lastY = startY
      let active = false
      let currentOverIndex = fromIndex
      let currentOrder = baseIds.slice()
      let grabOffsetX = 0
      let grabOffsetY = 0
      let autoScrollRaf: number | null = null
      let suppressClickCleanup: (() => void) | null = null
      let dispose = () => {}

      // 拖动松手后浏览器还会补发一次 click；用捕获阶段吞掉它，避免误打开歌单详情
      const suppressNextClick = (ev: MouseEvent) => {
        ev.preventDefault()
        ev.stopPropagation()
      }
      const armClickSuppression = () => {
        suppressClickCleanup?.()
        window.addEventListener('click', suppressNextClick, true)
        const timer = setTimeout(() => {
          window.removeEventListener('click', suppressNextClick, true)
          suppressClickCleanup = null
        }, 0)
        suppressClickCleanup = () => {
          clearTimeout(timer)
          window.removeEventListener('click', suppressNextClick, true)
          suppressClickCleanup = null
        }
      }

      const previousUserSelect = document.body.style.userSelect
      const previousCursor = document.body.style.cursor

      const stopAutoScroll = () => {
        if (autoScrollRaf !== null) {
          cancelAnimationFrame(autoScrollRaf)
          autoScrollRaf = null
        }
      }

      const positionGhost = (x: number, y: number) => {
        const ghost = ghostRef.current
        if (!ghost) return
        ghost.style.transform = `translate3d(${x - grabOffsetX}px, ${y - grabOffsetY}px, 0)`
      }

      // 指针所在槽位 = 预览里的目标索引；只更新预览顺序，原网格 DOM 顺序保持不变
      const updatePreviewFromPointer = () => {
        const targetIndex = gridRef.current?.getSlotIndexAtPoint(lastX, lastY, baseIds.length)
        if (typeof targetIndex !== 'number' || !Number.isFinite(targetIndex)) return
        if (targetIndex === currentOverIndex) return
        currentOverIndex = targetIndex
        const next = baseIds.slice()
        next.splice(fromIndex, 1)
        next.splice(targetIndex, 0, playlist.id)
        currentOrder = next
        setDragState((prev) => (prev ? { ...prev, previewOrder: next } : prev))
      }

      const runAutoScroll = () => {
        autoScrollRaf = null
        if (!active) return
        const scrollEl = gridRef.current?.getScrollElement()
        if (!scrollEl) return
        const rect = scrollEl.getBoundingClientRect()
        // jsdom 等无布局环境下 rect 高度为 0，跳过自动滚动
        if (rect.height <= 0) return
        const edge = 64
        let delta = 0
        if (lastY < rect.top + edge) {
          const strength = Math.min(1, (rect.top + edge - lastY) / edge)
          delta = -Math.ceil(4 + strength * 14)
        } else if (lastY > rect.bottom - edge) {
          const strength = Math.min(1, (lastY - (rect.bottom - edge)) / edge)
          delta = Math.ceil(4 + strength * 14)
        }
        if (delta === 0) return
        const beforeTop = scrollEl.scrollTop
        scrollEl.scrollBy(0, delta)
        const scrolled = scrollEl.scrollTop !== beforeTop
        if (scrolled) updatePreviewFromPointer()
        const atBoundary =
          (delta < 0 && scrollEl.scrollTop <= 0) ||
          (delta > 0 && scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 1)
        if (active && !atBoundary) autoScrollRaf = requestAnimationFrame(runAutoScroll)
      }

      const ensureAutoScrollForPointer = () => {
        const scrollEl = gridRef.current?.getScrollElement()
        if (!scrollEl) return
        const rect = scrollEl.getBoundingClientRect()
        if (rect.height <= 0) return
        const edge = 64
        if (lastY < rect.top + edge || lastY > rect.bottom - edge) {
          if (autoScrollRaf === null) autoScrollRaf = requestAnimationFrame(runAutoScroll)
        } else {
          stopAutoScroll()
        }
      }

      const cleanup = () => {
        stopAutoScroll()
        document.body.style.userSelect = previousUserSelect
        document.body.style.cursor = previousCursor
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onCancel)
        window.removeEventListener('blur', onCancel)
        window.removeEventListener('keydown', onKeyDown)
        setDragState(null)
        if (dragCleanupRef.current === dispose) dragCleanupRef.current = null
      }

      const onMove = (ev: PointerEvent) => {
        if (!active) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return
          active = true
          document.body.style.userSelect = 'none'
          document.body.style.cursor = 'grabbing'
          const rect = cardEl.getBoundingClientRect()
          grabOffsetX = ev.clientX - rect.left
          grabOffsetY = ev.clientY - rect.top
          setDragState({
            playlist,
            previewOrder: baseIds.slice(),
            left: rect.left,
            top: rect.top,
            width: rect.width,
            grabOffsetX,
            grabOffsetY,
          })
        }
        ev.preventDefault()
        lastX = ev.clientX
        lastY = ev.clientY
        positionGhost(lastX, lastY)
        updatePreviewFromPointer()
        ensureAutoScrollForPointer()
      }

      const onUp = () => {
        const wasActive = active
        const finalOrder = currentOrder.slice()
        cleanup()
        if (!wasActive) return
        armClickSuppression()
        const changed = finalOrder.some((id, index) => id !== baseIds[index])
        if (!changed) return
        void reorderPlaylists(finalOrder).catch((error) => handleError(error, '调整歌单顺序'))
      }

      const onCancel = () => {
        const wasActive = active
        cleanup()
        if (wasActive) armClickSuppression()
      }

      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key !== 'Escape' || !active) return
        ev.preventDefault()
        cleanup()
        // 用户还按着指针就取消了拖动：等这次 pointerup 后再吞掉可能补发的 click
        const suppressUp = () => {
          window.removeEventListener('pointerup', suppressUp, true)
          armClickSuppression()
        }
        window.addEventListener('pointerup', suppressUp, true)
      }

      dispose = () => {
        cleanup()
        suppressClickCleanup?.()
      }
      dragCleanupRef.current = dispose

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onCancel)
      window.addEventListener('blur', onCancel)
      window.addEventListener('keydown', onKeyDown)
    },
    [canReorderPlaylists, playlists, reorderPlaylists]
  )

  const movePlaylistBy = useCallback(
    async (playlist: PlaylistSummary, delta: number) => {
      const ids = playlists.map((item) => item.id)
      const from = ids.indexOf(playlist.id)
      const to = from + delta
      if (from < 0 || to < 0 || to >= ids.length) return
      ids.splice(from, 1)
      ids.splice(to, 0, playlist.id)
      try {
        await reorderPlaylists(ids)
      } catch (error) {
        handleError(error, '调整歌单顺序')
      }
    },
    [playlists, reorderPlaylists]
  )

  /** 定位到包含当前播放歌曲的歌单卡片（多个歌单时取当前列表里第一个可见的） */
  const locateCurrentPlaylist = useCallback(async () => {
    if (!currentSong) {
      toast('当前没有正在播放的歌曲')
      return
    }
    try {
      const ids = await api.getPlaylistsForSong(currentSong.path)
      const target = filteredPlaylists.find((playlist) => ids.includes(playlist.id))
      if (!target) {
        toast(
          ids.length === 0 ? '正在播放的歌曲不在任何歌单中' : '正在播放的歌曲所在歌单不在当前列表中'
        )
        return
      }
      setLocatedPlaylistId(target.id)
      if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
      locateTimerRef.current = setTimeout(() => setLocatedPlaylistId(null), 1600)
      gridRef.current?.scrollToKey(target.id, { align: 'center', behavior: 'smooth' })
    } catch (error) {
      handleError(error, '定位正在播放歌单')
    }
  }, [currentSong, filteredPlaylists])

  // Agent 的 locate 命令：歌单列表定位到包含当前歌曲的歌单；进入详情后由详情页 hook 接管
  useEffect(() => {
    if (selectedPlaylistId) return
    const onLocate = () => void locateCurrentPlaylist()
    window.addEventListener(LOCATE_CURRENT_EVENT, onLocate)
    return () => window.removeEventListener(LOCATE_CURRENT_EVENT, onLocate)
  }, [selectedPlaylistId, locateCurrentPlaylist])

  // 全局搜索 / 外部跳转 / 右键「正在播放」：打开目标歌单详情，必要时定位当前歌曲
  useEffect(() => {
    if (entityNavRequest?.type !== 'playlist') return
    setSelectedPlaylistId(entityNavRequest.id)
    if (entityNavRequest.locateCurrent) {
      const playing = usePlayerStore.getState().currentSong
      if (playing) requestLocateCurrentSong(playing.path)
    }
    consumeEntityNav()
  }, [entityNavRequest, consumeEntityNav, requestLocateCurrentSong])

  const selectedPlaylist = selectedPlaylistId
    ? (playlists.find((playlist) => playlist.id === selectedPlaylistId) ?? null)
    : null

  // 歌单被删除（含详情页删除 / 其他视图）后自动回到列表；加载中先不要清掉目标歌单
  useEffect(() => {
    if (selectedPlaylistId && !selectedPlaylist && !isLoading) {
      setSelectedPlaylistId(null)
    }
  }, [selectedPlaylistId, selectedPlaylist, isLoading])

  // 详情页 Esc 返回歌单列表：走 Esc 分层栈，浮层 / 多选激活时自动让出优先级
  useEscapeLayer(Boolean(selectedPlaylist), () => setSelectedPlaylistId(null))

  // Alt+← / 鼠标侧键：先把歌单详情关掉，再走视图返回历史
  useEffect(() => {
    const onBack = (e: Event) => {
      if (!selectedPlaylistId) return
      e.preventDefault()
      setSelectedPlaylistId(null)
    }
    window.addEventListener(NAV_BACK_EVENT, onBack)
    return () => window.removeEventListener(NAV_BACK_EVENT, onBack)
  }, [selectedPlaylistId])

  const handleOpenPlaylist = useCallback((playlist: PlaylistSummary) => {
    setLocateRequest(null)
    setSelectedPlaylistId(playlist.id)
  }, [])

  const handleSelectRailPlaylist = useCallback((playlist: PlaylistSummary) => {
    setLocateRequest(null)
    setSelectedPlaylistId(playlist.id)
  }, [])

  /** 歌单详情页左键「正在播放」：切到包含当前歌曲的歌单，再框住当前歌曲 */
  const handleLocatePlaylistCurrent = useCallback(async () => {
    if (!currentSong) {
      toast('当前没有正在播放的歌曲')
      return
    }
    try {
      const ids = await api.getPlaylistsForSong(currentSong.path)
      if (!Array.isArray(ids) || ids.length === 0) {
        toast('正在播放的歌曲不在任何歌单中')
        return
      }
      if (selectedPlaylistId && ids.includes(selectedPlaylistId)) {
        requestLocateCurrentSong(currentSong.path)
        return
      }
      const target = playlists.find((playlist) => ids.includes(playlist.id))
      if (!target) {
        toast('正在播放的歌曲所在歌单不在当前列表中')
        return
      }
      setSelectedPlaylistId(target.id)
      requestLocateCurrentSong(currentSong.path)
    } catch (error) {
      handleError(error, '定位正在播放歌单')
    }
  }, [currentSong, selectedPlaylistId, playlists, requestLocateCurrentSong])

  const handleDeletePlaylist = useCallback(
    async (playlist: PlaylistSummary) => {
      const confirmed = await confirmDialog({
        title: `删除歌单「${playlist.name}」？`,
        description: `歌单内的 ${playlist.song_count} 首歌曲不会从曲库删除，仅移除歌单记录。`,
        variant: 'danger',
        confirmText: '删除',
      })
      if (!confirmed) return
      try {
        await deletePlaylist(playlist.id)
        toast.success('已删除歌单')
      } catch (error) {
        handleError(error, '删除歌单')
      }
    },
    [deletePlaylist]
  )

  // 稳定引用，避免每次渲染都破坏 PlaylistCard 的 memo
  const handleDeletePlaylistClick = useCallback(
    (playlist: PlaylistSummary) => {
      void handleDeletePlaylist(playlist)
    },
    [handleDeletePlaylist]
  )

  const handleCardContextMenu = useCallback((playlist: PlaylistSummary, x: number, y: number) => {
    setContextMenu({ playlist, x, y })
  }, [])
  const closeContextMenu = useCallback(() => setContextMenu(null), [])
  const handleContextCover = useCallback(
    (playlist: PlaylistSummary) => {
      openCover(playlist)
    },
    [openCover]
  )
  const handleContextRename = useCallback(
    (playlist: PlaylistSummary) => {
      openRename(playlist)
    },
    [openRename]
  )
  const handleContextDelete = useCallback(
    (playlist: PlaylistSummary) => {
      void handleDeletePlaylist(playlist)
    },
    [handleDeletePlaylist]
  )
  const handleContextMoveBefore = useCallback(
    (playlist: PlaylistSummary) => {
      void movePlaylistBy(playlist, -1)
    },
    [movePlaylistBy]
  )
  const handleContextMoveAfter = useCallback(
    (playlist: PlaylistSummary) => {
      void movePlaylistBy(playlist, 1)
    },
    [movePlaylistBy]
  )

  // 右键「播放整个歌单」：拉取歌单曲目并按全局隐藏口径过滤后整单播放
  const handleContextPlayAll = useCallback(
    async (playlist: PlaylistSummary) => {
      try {
        const list = await api.getPlaylistSongs(playlist.id)
        const hidden = useLibraryStore.getState().hiddenPaths
        const visibleSongs = list.filter((song) => !hidden.has(song.path))
        if (visibleSongs.length === 0) {
          toast('歌单里没有可播放的歌曲')
          return
        }
        await playSong(visibleSongs[0], visibleSongs, 'playlist', playlist.id)
      } catch (error) {
        handleError(error, '播放歌单')
      }
    },
    [playSong]
  )

  // 右键「添加到播放列表」：把整个歌单的可见曲目追加进播放队列
  const handleContextAddToQueue = useCallback(async (playlist: PlaylistSummary) => {
    try {
      const list = await api.getPlaylistSongs(playlist.id)
      const hidden = useLibraryStore.getState().hiddenPaths
      const visibleSongs = list.filter((song) => !hidden.has(song.path))
      if (visibleSongs.length === 0) {
        toast('歌单里没有可添加的歌曲')
        return
      }
      usePlayQueueStore.getState().addBatchToQueue(visibleSongs)
      toast.success(`已添加 ${visibleSongs.length} 首到播放队列`)
    } catch (error) {
      handleError(error, '添加到播放队列')
    }
  }, [])

  const handleDuplicatePlaylist = useCallback(
    async (playlist: PlaylistSummary) => {
      try {
        const copy = await duplicatePlaylist(playlist.id)
        toast.success(`已复制为「${copy.name}」`)
      } catch (error) {
        handleError(error, '复制歌单')
      }
    },
    [duplicatePlaylist]
  )
  const handleContextDuplicate = useCallback(
    (playlist: PlaylistSummary) => {
      void handleDuplicatePlaylist(playlist)
    },
    [handleDuplicatePlaylist]
  )

  const handleExportPlaylist = useCallback(async (playlist: PlaylistSummary) => {
    try {
      const target = await api.exportPlaylistM3u(playlist.id)
      if (target) {
        toast.success('已导出 M3U 歌单', { description: target, duration: 4000 })
      }
    } catch (error) {
      handleError(error, '导出 M3U 歌单')
    }
  }, [])

  const handleImportM3u = useCallback(async () => {
    try {
      const result = await importPlaylistM3u()
      if (!result) return
      const detail =
        result.unmatched > 0
          ? `共 ${result.total_entries} 条，${result.imported} 首已导入，${result.unmatched} 条未匹配`
          : `共 ${result.total_entries} 条，${result.imported} 首已导入`
      toast.success(`已导入歌单「${result.playlist.name}」`, { description: detail })
      setSelectedPlaylistId(result.playlist.id)
    } catch (error) {
      handleError(error, '导入 M3U 歌单')
    }
  }, [importPlaylistM3u])

  const renderPlaylistRailCover = useCallback(
    (playlist: PlaylistSummary, active: boolean) => (
      <RailPlaylistCover playlist={playlist} active={active} />
    ),
    []
  )

  if (selectedPlaylist) {
    return (
      <div className="h-full flex min-h-0">
        <EntityRail
          items={playlists}
          selectedKey={selectedPlaylist.id}
          getKey={railPlaylistKey}
          getLabel={railPlaylistLabel}
          query={railSearchQuery}
          playingKeys={playingPlaylistKeys}
          onSelect={handleSelectRailPlaylist}
          renderCover={renderPlaylistRailCover}
          ariaLabel="歌单二级菜单"
          switchLabel="歌单"
        />
        <div className="view-enter flex-1 min-w-0 h-full">
          <PlaylistDetail
            key={selectedPlaylist.id}
            playlist={selectedPlaylist}
            currentSongPath={currentSong?.path ?? null}
            likedPaths={likedPaths}
            hiddenPaths={hiddenPaths}
            onBack={() => {
              setLocateRequest(null)
              setSelectedPlaylistId(null)
            }}
            onRename={openRename}
            onDelete={handleDeletePlaylist}
            onExport={handleExportPlaylist}
            onToggleLike={toggleLike}
            onToggleHidden={toggleHidden}
            onBatchLike={batchToggleLike}
            onBatchHide={batchToggleHidden}
            onSearchQueryChange={setRailSearchQuery}
            onLocateCurrentClick={() => void handleLocatePlaylistCurrent()}
            locateRequest={locateRequest}
            onLocateHandled={handleLocateHandled}
          />
        </div>
      </div>
    )
  }

  const contextMenuPlaylistIndex = contextMenu
    ? playlists.findIndex((playlist) => playlist.id === contextMenu.playlist.id)
    : -1

  const newPlaylistButton = (
    <button
      type="button"
      onClick={openCreate}
      className="m3-state inline-flex items-center gap-1.5 h-10 px-4 rounded-full text-[13px] font-semibold active:scale-[0.98]"
      style={{
        backgroundColor: primaryColor,
        color: getOnPrimary(primaryColor),
        boxShadow: `0 10px 24px -12px ${primaryColor}`,
      }}
    >
      <Plus size={15} />
      新建歌单
    </button>
  )

  return (
    <div className="h-full flex flex-col select-none">
      <ViewHeader
        title="歌单"
        count={filteredPlaylists.length}
        countUnit="个"
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        onRefresh={() => void fetchPlaylists()}
        isLoading={isLoading}
        searchPlaceholder="搜索歌单..."
        searchAriaLabel="搜索歌单"
        onLocateCurrent={() => void locateCurrentPlaylist()}
        locateTooltip="定位到正在播放歌曲所在歌单"
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleImportM3u()}
              className="m3-state inline-flex items-center gap-1.5 h-10 px-4 rounded-full text-[13px] font-medium bg-white/[0.06] text-zinc-200 hover:text-white active:scale-[0.98]"
              title="从 M3U / M3U8 文件导入歌单"
            >
              <Upload size={15} />
              导入 M3U
            </button>
            {newPlaylistButton}
          </div>
        }
      />

      {playlists.length === 0 ? (
        isLoading ? (
          <div className="flex-1 overflow-hidden px-6 py-5">
            <div className="grid gap-x-4 gap-y-6" style={{ gridTemplateColumns: GRID_COLUMNS }}>
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i}>
                  <div className="skeleton aspect-square w-full rounded-[16px]" />
                  <div className="skeleton h-3 w-3/4 rounded mt-3" />
                  <div className="skeleton h-2.5 w-1/2 rounded mt-2" />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <PlaylistsEmptyState
            title="暂无歌单"
            description="创建歌单，把喜欢的歌曲整理成自己的列表"
            icon={<ListMusic size={24} />}
            action={newPlaylistButton}
          />
        )
      ) : filteredPlaylists.length === 0 ? (
        <PlaylistsEmptyState
          title="没有找到匹配的歌单"
          description="换个关键词试试"
          icon={<ListMusic size={24} />}
        />
      ) : (
        <div className="relative flex-1 min-h-0 flex flex-col">
          <VirtualCoverGrid
            ref={gridRef}
            items={filteredPlaylists}
            itemKey={(playlist) => playlist.id}
            ariaLabel="歌单列表"
            reorderPreview={
              dragState
                ? { draggingKey: dragState.playlist.id, order: dragState.previewOrder }
                : null
            }
            renderItem={(playlist, _index, preload) => (
              <PlaylistCard
                playlist={playlist}
                isLocateTarget={locatedPlaylistId === playlist.id}
                preload={preload}
                onOpen={handleOpenPlaylist}
                onRename={openRename}
                onDelete={handleDeletePlaylistClick}
                onContextMenu={handleCardContextMenu}
                reorderEnabled={canReorderPlaylists}
                isPlaceholder={dragState?.playlist.id === playlist.id}
                onReorderPointerDown={handlePlaylistReorderPointerDown}
              />
            )}
          />
          {dragState && (
            <div className="playlist-drag-hint pointer-events-none absolute left-1/2 top-4 z-30 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/15 bg-[var(--scrim)] px-3 py-1.5 text-[12px] font-medium text-white shadow-[0_10px_30px_-12px_rgba(0,0,0,0.9)] backdrop-blur-md">
              <GripVertical size={13} className="text-zinc-300" />
              拖动调整位置
            </div>
          )}
        </div>
      )}

      <PlaylistContextMenu
        menu={contextMenu}
        onClose={closeContextMenu}
        onPlayAll={(playlist) => void handleContextPlayAll(playlist)}
        onAddToQueue={(playlist) => void handleContextAddToQueue(playlist)}
        onSetCover={handleContextCover}
        onRename={handleContextRename}
        onDelete={handleContextDelete}
        onDuplicate={handleContextDuplicate}
        onMoveBefore={canReorderPlaylists ? handleContextMoveBefore : undefined}
        onMoveAfter={canReorderPlaylists ? handleContextMoveAfter : undefined}
        canMoveBefore={canReorderPlaylists && contextMenuPlaylistIndex > 0}
        canMoveAfter={
          canReorderPlaylists &&
          contextMenuPlaylistIndex >= 0 &&
          contextMenuPlaylistIndex < playlists.length - 1
        }
      />

      {dragState && (
        <PlaylistDragPreview
          playlist={dragState.playlist}
          width={dragState.width}
          left={dragState.left}
          top={dragState.top}
          ghostRef={ghostRef}
        />
      )}
    </div>
  )
}
