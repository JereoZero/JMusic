import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ListMusic,
  ListPlus,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import api from '../../api'
import { PRIMARY_COLOR_CSS_VAR } from '../../config/themes'
import { usePlayerStore } from '../../stores/playerStore'
import { usePlayerSettingsStore } from '../../stores/playQueueStore'
import { usePlaylistStore } from '../../stores/playlistStore'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import { useLocateCurrentSong } from '../../hooks/useLocateCurrentSong'
import { useDebouncedValue, usePersistedSearch, useSongSort } from '../../hooks'
import { usePinyinEngine } from '../../hooks/usePinyinEngine'
import { usePlayerBarSurfaceVars } from '../../hooks/usePlayerBarSurface'
import { useOverlayPresence } from '../../hooks/useOverlayPresence'
import { useViewActive } from '../../app/viewActivity'
import { pickPlayAllStartSong } from '../../utils/playAll'
import { notifyPlaylistPlayAll } from '../../utils/playbackFeedback'
import { formatDuration } from '../../utils/format'
import { anchorFromElement } from '../../utils/anchor'
import { handleError } from '../../utils/errorHandler'
import { searchByQuery } from '../../utils/searchService'
import { cn } from '../../utils/cn'
import SongList from '../SongList'
import Tooltip from '../Tooltip'
import NowPlayingButton from '../NowPlayingButton'
import PlayAllButton from '../PlayAllButton'
import CoverPlayButton from '../player/CoverPlayButton'
import { PlaylistCoverArt } from './PlaylistCovers'
import type { PlaylistSummary, Song } from '../../types'

interface PlaylistDetailProps {
  playlist: PlaylistSummary
  currentSongPath: string | null
  likedPaths: Set<string>
  hiddenPaths: Set<string>
  onBack: () => void
  /** 刷新当前歌单的曲目信息与封面 */
  onRefresh?: () => Promise<void> | void
  onRename: (playlist: PlaylistSummary) => void
  onDelete: (playlist: PlaylistSummary) => void
  /** 信息头与封面右键菜单：打开歌单基础操作（不含排序移动） */
  onEntityContextMenu?: (e: React.MouseEvent) => void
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
  onRefresh,
  onRename,
  onDelete,
  onEntityContextMenu,
  onToggleLike,
  onToggleHidden,
  onBatchLike,
  onBatchHide,
  onSearchQueryChange,
  onLocateCurrentClick,
  locateRequest,
  onLocateHandled,
}: PlaylistDetailProps) {
  const primaryColor = PRIMARY_COLOR_CSS_VAR
  const playSong = usePlayerStore((s) => s.playSong)
  const playMode = usePlayerSettingsStore((s) => s.settings.playMode)
  const searchSurfaceVars = usePlayerBarSurfaceVars()
  const viewActive = useViewActive()
  const songsVersion = usePlaylistStore((s) => s.songsVersion)
  const removeSongFromPlaylist = usePlaylistStore((s) => s.removeSongFromPlaylist)
  const removeSongsFromPlaylist = usePlaylistStore((s) => s.removeSongsFromPlaylist)
  const openAddSongs = usePlaylistDialogStore((s) => s.openAddSongs)

  const [songs, setSongs] = useState<Song[]>([])
  const [loadingSongs, setLoadingSongs] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const loadedKeyRef = useRef<string | null>(null)
  const currentLoadKey = `${playlist.id}\u0000${songsVersion}`
  const currentLoadKeyRef = useRef(currentLoadKey)
  currentLoadKeyRef.current = currentLoadKey

  // 歌单曲目（playlist.id 变化或 store.songsVersion 递增时重新拉取）。
  // Activity 隐藏后恢复会重新执行 effect：同一歌单版本已完成加载时直接复用现有曲目，
  // 不重复请求、不闪回加载态；若上次请求在隐藏时被取消，则恢复后重试。
  useEffect(() => {
    if (!viewActive) return
    const loadKey = `${playlist.id}\u0000${songsVersion}`
    if (loadedKeyRef.current === loadKey) return
    let cancelled = false
    setLoadingSongs(true)
    api
      .getPlaylistSongs(playlist.id)
      .then((list) => {
        if (cancelled) return
        loadedKeyRef.current = loadKey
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
  }, [viewActive, playlist.id, songsVersion])

  // 歌单详情刷新：刷新歌单内歌曲的标签 / 封面 / 歌词，再重载本歌单曲目
  const handleRefresh = useCallback(async () => {
    if (!onRefresh) return
    setIsRefreshing(true)
    try {
      await onRefresh()
      const list = await api.getPlaylistSongs(playlist.id)
      loadedKeyRef.current = currentLoadKeyRef.current
      setSongs(list)
    } catch (error) {
      handleError(error, '刷新歌单')
    } finally {
      setIsRefreshing(false)
    }
  }, [onRefresh, playlist.id])

  // 全局隐藏口径：歌单详情、歌曲数、时长与播放队列都不包含隐藏歌曲
  const visibleSongs = useMemo(
    () => songs.filter((song) => !hiddenPaths.has(song.path)),
    [songs, hiddenPaths]
  )
  const [searchInput, setSearchInput] = usePersistedSearch(`playlist-detail:${playlist.id}`)
  const clearPresence = useOverlayPresence(searchInput ? true : null, 120)
  const searchQuery = useDebouncedValue(searchInput, 300)
  const pinyinVersion = usePinyinEngine()
  const searchedSongs = useMemo(() => {
    void pinyinVersion
    return searchByQuery(visibleSongs, searchQuery)
  }, [visibleSongs, searchQuery, pinyinVersion])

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
    const startSong = pickPlayAllStartSong(sortedItems, playMode, currentSongPath)
    if (!startSong) return
    void playSong(startSong, sortedItems, 'playlist', playlist.id)
    notifyPlaylistPlayAll(playlist.name, sortedItems.length, playMode)
  }, [playSong, sortedItems, playMode, currentSongPath, playlist.id, playlist.name])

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
      {/* 顶栏：返回 + 面包屑；右侧搜索框 / 正在播放 / 刷新与主视图 ViewHeader 保持同尺寸同边距 */}
      <div
        className="view-subheader window-controls-safe px-6 pt-4 pb-2 flex items-center gap-1.5 shrink-0"
        data-drag-region
      >
        <Tooltip label="返回歌单列表 (Esc)" side="bottom" align="left">
          <button
            type="button"
            onClick={onBack}
            className="m3-state gravity-press -ml-2 h-10 pl-1.5 pr-3 rounded-full inline-flex items-center gap-1 text-zinc-300 hover:text-white"
            aria-label="返回歌单列表"
          >
            <ChevronLeft size={24} aria-hidden="true" />
            <span className="text-[13px] font-medium">歌单</span>
          </button>
        </Tooltip>
        <div className="ml-auto flex items-center gap-2 shrink-0">
          <NowPlayingButton onClick={onLocateCurrentClick ?? locateCurrent} />
          {onRefresh && (
            <Tooltip label="刷新" side="bottom">
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={isRefreshing}
                className="m3-state gravity-press w-10 h-10 rounded-full flex items-center justify-center text-zinc-400 hover:text-white"
                aria-label="刷新"
              >
                <RefreshCw size={18} className={cn(isRefreshing && 'animate-spin')} />
              </button>
            </Tooltip>
          )}
          <div className="view-search-surface relative group shrink-0" style={searchSurfaceVars}>
            <Search
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 transition-colors duration-200 group-focus-within:text-zinc-200"
              size={16}
            />
            <input
              type="text"
              data-search-input={viewActive ? 'true' : undefined}
              placeholder="搜索歌曲 / 歌手 / 专辑"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="在歌单内搜索歌曲"
              aria-description="支持中文、拼音全拼或首字母搜索"
              className={cn(
                'pl-10 h-10 rounded-full text-[13px] w-64 bg-[var(--surface-2)] text-white placeholder:text-zinc-600 border border-[color:var(--hairline)] focus:outline-hidden focus:bg-[var(--surface-3)] transition-[border-color,box-shadow] duration-200',
                searchInput ? 'pr-9' : 'pr-4'
              )}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = primaryColor
                e.currentTarget.style.boxShadow = `0 0 0 3px color-mix(in srgb, ${primaryColor} 22%, transparent)`
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = ''
                e.currentTarget.style.boxShadow = ''
              }}
            />
            {clearPresence.value && (
              <Tooltip label="清空搜索" side="bottom" className="contents">
                <button
                  type="button"
                  aria-label="清空搜索"
                  data-state={clearPresence.leaving ? 'closing' : 'open'}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setSearchInput('')}
                  className="clear-control-pop hit-expand dock-hover-scale [--dock-hover-scale:1.1] [--dock-press-scale:0.94] absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-500 hover:text-white"
                >
                  <X size={14} />
                </button>
              </Tooltip>
            )}
          </div>
        </div>
      </div>

      {/* 歌单信息头：封面与标题/操作区支持右键打开歌单菜单 */}
      <div
        className="px-6 pb-5 flex items-end gap-5 sm:gap-6 shrink-0"
        data-context-hint={onEntityContextMenu ? 'true' : undefined}
        onContextMenu={onEntityContextMenu}
      >
        <CoverPlayButton
          tooltipLabel="点击封面播放全部歌曲"
          ariaLabel={`播放歌单 ${playlist.name}（封面）`}
          onPlay={handlePlayAll}
          disabled={sortedItems.length === 0 || loadingSongs}
          onContextMenu={onEntityContextMenu}
        >
          <PlaylistCoverArt
            coverPath={playlist.cover_path}
            eager
            className="w-32 h-32 sm:w-40 sm:h-40 rounded-[24px] border border-[color:var(--hairline)] shadow-[0_20px_44px_-20px_rgba(0,0,0,0.85)]"
          />
        </CoverPlayButton>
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
            <PlayAllButton
              onPlayAll={handlePlayAll}
              disabled={sortedItems.length === 0 || loadingSongs}
              ariaLabel={`播放歌单 ${playlist.name}`}
            />
            <button
              type="button"
              onClick={(e) =>
                openAddSongs(playlist.id, playlist.name, anchorFromElement(e.currentTarget))
              }
              className="hover-pill m3-state inline-flex items-center gap-2 h-11 px-5 rounded-full text-[13px] font-medium text-zinc-200 hover:text-white"
            >
              <span aria-hidden="true" className="hover-pill-bg bg-white/[0.06]" />
              <ListPlus size={16} className="relative z-10" />
              <span className="relative z-10">添加歌曲</span>
            </button>
            <div className="ml-1 flex items-center gap-1">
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

export default PlaylistDetail
export type { PlaylistDetailProps }
