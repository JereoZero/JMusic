import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/shallow'
import { ChevronLeft, ListMusic, ListPlus, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import api from '../api'
import { usePlayerStore } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import { useThemeStore } from '../stores/themeStore'
import { usePlaylistStore } from '../stores/playlistStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { confirmDialog } from '../stores/dialogStore'
import { THEMES, getOnPrimary } from '../config/themes'
import SongList from '../components/SongList'
import ViewHeader from '../components/ViewHeader'
import { useDebouncedValue, useInView, usePersistedSearch, useSongSort } from '../hooks'
import { useSongCover } from '../hooks/useSongCover'
import { formatDuration } from '../utils/format'
import { cn } from '../utils/cn'
import { isModalOpen } from '../utils/modal'
import { handleError } from '../utils/errorHandler'
import type { PlaylistSummary, Song } from '../types'

const GRID_COLUMNS = 'repeat(auto-fill, minmax(150px, 1fr))'

const CARD_ACTION_BTN =
  'm3-state w-8 h-8 rounded-full flex items-center justify-center bg-black/55 backdrop-blur-sm border border-white/10'

/**
 * 歌单封面：首曲封面的 512px 高清图（卡片会涨到 200px 以上，200px 档会被放大发糊）；
 * 空歌单或无封面时用主题色 tonal 渐变 + 列表图标占位。
 *
 * 网格卡片进入视口才请求，详情头只有一张直接加载（eager）。
 */
const PlaylistCoverArt = memo(function PlaylistCoverArt({
  coverPath,
  className,
  eager = false,
}: {
  coverPath: string | null
  className?: string
  eager?: boolean
}) {
  const { ref, inView } = useInView<HTMLDivElement>()
  const { cover } = useSongCover(coverPath ?? '', 'xlarge', eager || inView)

  return (
    <div ref={ref} className={cn('overflow-hidden bg-[var(--surface-2)]', className)}>
      {cover ? (
        <img
          src={`data:image/jpeg;base64,${cover}`}
          alt=""
          className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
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

interface PlaylistCardProps {
  playlist: PlaylistSummary
  primaryColor: string
  onOpen: (playlist: PlaylistSummary) => void
  onPlay: (playlist: PlaylistSummary) => void
  onRename: (playlist: PlaylistSummary) => void
  onDelete: (playlist: PlaylistSummary) => void
}

const PlaylistCard = memo(function PlaylistCard({
  playlist,
  primaryColor,
  onOpen,
  onPlay,
  onRename,
  onDelete,
}: PlaylistCardProps) {
  return (
    <div className="group relative">
      <div className="relative">
        <PlaylistCoverArt
          coverPath={playlist.cover_path}
          className={cn(
            'aspect-square w-full rounded-[16px]',
            'border border-[color:var(--hairline)] shadow-[0_12px_28px_-18px_rgba(0,0,0,0.85)]',
            'transition-[transform,box-shadow,border-color] duration-200 ease-[cubic-bezier(0.2,0,0,1)]',
            'group-hover:-translate-y-1 group-hover:border-white/15 group-hover:shadow-[0_20px_40px_-18px_rgba(0,0,0,0.8)]',
            'group-active:scale-[0.98]'
          )}
        />

        {/* 右上角：重命名 / 删除（悬停或键盘聚焦时出现） */}
        <div className="absolute right-2.5 top-2.5 z-10 flex items-center gap-1 opacity-0 -translate-y-1 pointer-events-none transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.2,0,0,1)] group-hover:opacity-100 group-hover:translate-y-0 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:translate-y-0 group-focus-within:pointer-events-auto">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onRename(playlist)
            }}
            className={cn(CARD_ACTION_BTN, 'text-zinc-200 hover:text-white')}
            aria-label={`重命名歌单 ${playlist.name}`}
            title="重命名"
          >
            <Pencil size={14} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onDelete(playlist)
            }}
            className={cn(CARD_ACTION_BTN, 'text-zinc-200 hover:text-red-300')}
            aria-label={`删除歌单 ${playlist.name}`}
            title="删除"
          >
            <Trash2 size={14} />
          </button>
        </div>

        {/* 悬停播放整张歌单（M3 Expressive FAB） */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onPlay(playlist)
          }}
          className={cn(
            'm3-state absolute right-2.5 bottom-2.5 z-10 w-10 h-10 rounded-full flex items-center justify-center',
            'opacity-0 translate-y-1 pointer-events-none',
            'group-hover:opacity-100 group-hover:translate-y-0 group-hover:pointer-events-auto',
            'group-focus-within:opacity-100 group-focus-within:translate-y-0 group-focus-within:pointer-events-auto',
            'active:scale-90 transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.2,0,0,1)]'
          )}
          style={{
            backgroundColor: primaryColor,
            color: getOnPrimary(primaryColor),
            boxShadow: `0 8px 20px -8px ${primaryColor}`,
          }}
          aria-label={`播放歌单 ${playlist.name}`}
        >
          <Play size={17} fill="currentColor" className="ml-0.5" />
        </button>
      </div>

      <div className="mt-2.5">
        <p
          className="text-[13px] font-medium text-white leading-snug line-clamp-2 break-words"
          title={playlist.name}
        >
          {playlist.name}
        </p>
        <p className="text-[11px] text-zinc-500 truncate mt-1 tabular-nums">
          {playlist.song_count} 首
        </p>
      </div>

      {/* 整卡点击打开歌单详情 */}
      <button
        type="button"
        onClick={() => onOpen(playlist)}
        className="absolute inset-0 z-0 rounded-[16px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2"
        aria-label={`查看歌单 ${playlist.name}`}
      />
    </div>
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
  onToggleLike: (path: string) => void
  onToggleHidden: (path: string) => void
  onBatchLike: (paths: string[], liked: boolean) => void
  onBatchHide: (paths: string[], hidden: boolean) => void
}

function PlaylistDetail({
  playlist,
  currentSongPath,
  likedPaths,
  hiddenPaths,
  onBack,
  onRename,
  onDelete,
  onToggleLike,
  onToggleHidden,
  onBatchLike,
  onBatchHide,
}: PlaylistDetailProps) {
  const primaryColor = useThemeStore((s) => THEMES[s.currentThemeId].primary)
  const playSong = usePlayerStore((s) => s.playSong)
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

  const { sortedItems, titleSort, handleTitleSort } = useSongSort(
    songs,
    likedPaths,
    'playlist-detail'
  )

  const likedCount = useMemo(
    () => songs.filter((song) => likedPaths.has(song.path)).length,
    [songs, likedPaths]
  )
  const totalDuration = useMemo(
    () => songs.reduce((sum, song) => sum + (song.duration > 0 ? song.duration : 0), 0),
    [songs]
  )

  const handlePlay = useCallback(
    (song: Song) => {
      void playSong(song, sortedItems, 'playlist')
    },
    [playSong, sortedItems]
  )

  const handlePlayAll = useCallback(() => {
    const first = sortedItems[0]
    if (first) void playSong(first, sortedItems, 'playlist')
  }, [playSong, sortedItems])

  const handleRemoveSong = useCallback(
    async (path: string) => {
      try {
        await removeSongFromPlaylist(playlist.id, path)
        // 乐观移除，store.songsVersion 递增后会再与后端对齐
        setSongs((prev) => prev.filter((song) => song.path !== path))
        toast('已从歌单移除', { duration: 1500 })
      } catch (error) {
        handleError(error, '移出歌单')
      }
    },
    [playlist.id, removeSongFromPlaylist]
  )

  const handleBatchRemove = useCallback(
    async (paths: string[]) => {
      try {
        const removed = await removeSongsFromPlaylist(playlist.id, paths)
        if (removed > 0) {
          const removedSet = new Set(paths)
          setSongs((prev) => prev.filter((song) => !removedSet.has(song.path)))
          toast.success(`已从歌单移除 ${removed} 首`)
        }
      } catch (error) {
        handleError(error, '批量移出歌单')
      }
    },
    [playlist.id, removeSongsFromPlaylist]
  )

  return (
    <div className="h-full flex flex-col select-none">
      {/* 顶栏：返回 + 面包屑 + 重命名/删除。px-6 与下方信息头一致，-ml-2/-mr-2 做视觉贴边 */}
      <div className="px-6 pt-4 pb-2 flex items-center gap-1.5 flex-shrink-0" data-drag-region>
        <button
          type="button"
          onClick={onBack}
          className="m3-state -ml-2 w-10 h-10 rounded-full flex items-center justify-center text-zinc-300 hover:text-white"
          aria-label="返回歌单列表"
          title="返回歌单列表 (Esc)"
        >
          <ChevronLeft size={22} />
        </button>
        <span className="eyebrow">歌单</span>
        <div className="ml-auto -mr-2 flex items-center gap-1">
          <button
            type="button"
            onClick={() => onRename(playlist)}
            className="m3-state w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-white"
            aria-label={`重命名歌单 ${playlist.name}`}
            title="重命名歌单"
          >
            <Pencil size={15} />
          </button>
          <button
            type="button"
            onClick={() => onDelete(playlist)}
            className="m3-state w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-red-400"
            aria-label={`删除歌单 ${playlist.name}`}
            title="删除歌单"
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      {/* 歌单信息头 */}
      <div className="px-6 pb-5 flex items-end gap-5 sm:gap-6 flex-shrink-0">
        <PlaylistCoverArt
          coverPath={playlist.cover_path}
          eager
          className="w-32 h-32 sm:w-40 sm:h-40 flex-shrink-0 rounded-[24px] border border-[color:var(--hairline)] shadow-[0_20px_44px_-20px_rgba(0,0,0,0.85)]"
        />
        <div className="min-w-0 flex-1 pb-0.5">
          <h2
            className="text-[24px] sm:text-[30px] font-bold text-white leading-tight tracking-[-0.02em] line-clamp-2 break-words"
            title={playlist.name}
          >
            {playlist.name}
          </h2>
          <div className="flex flex-wrap items-center gap-2 mt-3 text-[11px] text-zinc-400">
            <span className="px-2.5 h-6 inline-flex items-center rounded-full bg-white/[0.06] border border-[color:var(--hairline)] tabular-nums">
              {playlist.song_count} 首
            </span>
            {!loadingSongs && songs.length > 0 && (
              <span className="px-2.5 h-6 inline-flex items-center rounded-full bg-white/[0.06] border border-[color:var(--hairline)] tabular-nums">
                共 {formatDuration(totalDuration)}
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
            <button
              type="button"
              onClick={handlePlayAll}
              disabled={sortedItems.length === 0 || loadingSongs}
              className="m3-state inline-flex items-center gap-2 h-11 px-6 rounded-full text-[13px] font-semibold active:scale-[0.98]"
              style={{
                backgroundColor: primaryColor,
                color: getOnPrimary(primaryColor),
                boxShadow: sortedItems.length > 0 ? `0 12px 26px -12px ${primaryColor}` : undefined,
              }}
              aria-label={`播放歌单 ${playlist.name}`}
            >
              <Play size={16} fill="currentColor" />
              播放全部
            </button>
            <button
              type="button"
              onClick={() => openAddSongs(playlist.id, playlist.name)}
              className="m3-state inline-flex items-center gap-2 h-11 px-5 rounded-full text-[13px] font-medium bg-white/[0.06] text-zinc-200 hover:text-white"
            >
              <ListPlus size={16} />
              添加歌曲
            </button>
          </div>
        </div>
      </div>

      {/* 曲目列表（带「从歌单移除」列与批量移出） */}
      <div className="flex-1 min-h-0">
        <SongList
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
          titleSort={titleSort}
          source="playlist"
          isLoading={loadingSongs}
          emptyIcon={<ListMusic size={22} />}
          emptyTitle="歌单还是空的"
          emptyDescription="点击「添加歌曲」从曲库挑选歌曲加入"
        />
      </div>
    </div>
  )
}

export default function PlaylistsView() {
  const [searchInput, setSearchInput] = usePersistedSearch('playlists')
  const searchQuery = useDebouncedValue(searchInput, 300)
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null)

  const playlists = usePlaylistStore((s) => s.playlists)
  const isLoading = usePlaylistStore((s) => s.isLoading)
  const fetchPlaylists = usePlaylistStore((s) => s.fetchPlaylists)
  const deletePlaylist = usePlaylistStore((s) => s.deletePlaylist)

  const openCreate = usePlaylistDialogStore((s) => s.openCreate)
  const openRename = usePlaylistDialogStore((s) => s.openRename)

  const currentSong = usePlayerStore((s) => s.currentSong)
  const playSong = usePlayerStore((s) => s.playSong)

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

  const primaryColor = useThemeStore((s) => THEMES[s.currentThemeId].primary)

  useEffect(() => {
    void fetchPlaylists()
  }, [fetchPlaylists])

  const filteredPlaylists = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase()
    if (!keyword) return playlists
    return playlists.filter((playlist) => playlist.name.toLowerCase().includes(keyword))
  }, [playlists, searchQuery])

  const selectedPlaylist = selectedPlaylistId
    ? (playlists.find((playlist) => playlist.id === selectedPlaylistId) ?? null)
    : null

  // 歌单被删除（含详情页删除 / 其他视图）后自动回到列表
  useEffect(() => {
    if (selectedPlaylistId && !selectedPlaylist) {
      setSelectedPlaylistId(null)
    }
  }, [selectedPlaylistId, selectedPlaylist])

  // 详情页 Esc 返回歌单列表；有模态框打开时让出优先级
  useEffect(() => {
    if (!selectedPlaylist) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isModalOpen()) return
      e.preventDefault()
      e.stopImmediatePropagation()
      setSelectedPlaylistId(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [selectedPlaylist])

  const handleOpenPlaylist = useCallback((playlist: PlaylistSummary) => {
    setSelectedPlaylistId(playlist.id)
  }, [])

  const handlePlayPlaylist = useCallback(
    async (playlist: PlaylistSummary) => {
      try {
        const songs = await api.getPlaylistSongs(playlist.id)
        if (songs.length === 0) {
          toast('歌单为空，请先添加歌曲')
          return
        }
        void playSong(songs[0], songs, 'playlist')
      } catch (error) {
        handleError(error, '播放歌单')
      }
    },
    [playSong]
  )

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
  const handlePlayPlaylistClick = useCallback(
    (playlist: PlaylistSummary) => {
      void handlePlayPlaylist(playlist)
    },
    [handlePlayPlaylist]
  )
  const handleDeletePlaylistClick = useCallback(
    (playlist: PlaylistSummary) => {
      void handleDeletePlaylist(playlist)
    },
    [handleDeletePlaylist]
  )

  if (selectedPlaylist) {
    return (
      <div className="view-enter h-full">
        <PlaylistDetail
          playlist={selectedPlaylist}
          currentSongPath={currentSong?.path ?? null}
          likedPaths={likedPaths}
          hiddenPaths={hiddenPaths}
          onBack={() => setSelectedPlaylistId(null)}
          onRename={openRename}
          onDelete={handleDeletePlaylist}
          onToggleLike={toggleLike}
          onToggleHidden={toggleHidden}
          onBatchLike={batchToggleLike}
          onBatchHide={batchToggleHidden}
        />
      </div>
    )
  }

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
        actions={newPlaylistButton}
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
        <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="grid gap-x-4 gap-y-6" style={{ gridTemplateColumns: GRID_COLUMNS }}>
            {filteredPlaylists.map((playlist) => (
              <PlaylistCard
                key={playlist.id}
                playlist={playlist}
                primaryColor={primaryColor}
                onOpen={handleOpenPlaylist}
                onPlay={handlePlayPlaylistClick}
                onRename={openRename}
                onDelete={handleDeletePlaylistClick}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
