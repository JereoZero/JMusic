import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/shallow'
import { ChevronLeft, Disc3, Play } from 'lucide-react'
import { usePlayerStore } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { useThemeStore } from '../stores/themeStore'
import { THEMES, getOnPrimary } from '../config/themes'
import SongList from '../components/SongList'
import ViewHeader from '../components/ViewHeader'
import { useDebouncedValue, useInView, usePersistedSearch, useSongSort } from '../hooks'
import { useSongCover } from '../hooks/useSongCover'
import {
  ALBUM_SORT_OPTIONS,
  albumKeyOfSong,
  filterAlbums,
  groupSongsByAlbum,
  sortAlbums,
  type Album,
  type AlbumSortKey,
} from '../utils/albums'
import { formatDuration } from '../utils/format'
import { isModalOpen } from '../utils/modal'
import { cn } from '../utils/cn'
import type { Song } from '../types'

const GRID_COLUMNS = 'repeat(auto-fill, minmax(150px, 1fr))'

/**
 * 专辑封面：512px 高清图（卡片会涨到 200px 以上，用 200px 档会被放大发糊）；
 * 无封面时用主题色 tonal 渐变 + 唱片图标占位。
 *
 * 网格里的卡片等进入视口再请求，避免一次性为全部专辑生成高清缩略图；
 * 详情头只有一张，直接加载（eager）。
 */
const AlbumCoverArt = memo(function AlbumCoverArt({
  album,
  className,
  eager = false,
}: {
  album: Album
  className?: string
  eager?: boolean
}) {
  const { ref, inView } = useInView<HTMLDivElement>()
  const { cover } = useSongCover(album.coverSong.path, 'xlarge', eager || inView)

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
              'linear-gradient(145deg, color-mix(in srgb, var(--primary-color) 26%, var(--surface-2)), var(--surface-2) 72%)',
          }}
        >
          <Disc3 size={44} strokeWidth={1.5} style={{ color: 'var(--on-primary-container)' }} />
        </div>
      )}
    </div>
  )
})

interface AlbumCardProps {
  album: Album
  isCurrentAlbum: boolean
  isPlaying: boolean
  primaryColor: string
  onOpen: (album: Album) => void
  onPlay: (album: Album) => void
}

const AlbumCard = memo(function AlbumCard({
  album,
  isCurrentAlbum,
  isPlaying,
  primaryColor,
  onOpen,
  onPlay,
}: AlbumCardProps) {
  return (
    <div className="group relative">
      <div className="relative">
        <AlbumCoverArt
          album={album}
          className={cn(
            'aspect-square w-full rounded-[16px]',
            'border border-[color:var(--hairline)] shadow-[0_12px_28px_-18px_rgba(0,0,0,0.85)]',
            'transition-[transform,box-shadow,border-color] duration-200 ease-[cubic-bezier(0.2,0,0,1)]',
            'group-hover:-translate-y-1 group-hover:border-white/15 group-hover:shadow-[0_20px_40px_-18px_rgba(0,0,0,0.8)]',
            'group-active:scale-[0.98]',
            isCurrentAlbum && 'border-white/20'
          )}
        />

        {/* 悬浮/聚焦时出现的播放整张专辑按钮（M3 Expressive FAB） */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onPlay(album)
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
          aria-label={`播放专辑 ${album.name}`}
        >
          <Play size={17} fill="currentColor" className="ml-0.5" />
        </button>

        {/* 当前播放专辑徽标 */}
        {isCurrentAlbum && (
          <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5 h-6 pl-2 pr-2.5 rounded-full bg-black/60 backdrop-blur-sm border border-white/10 text-[10px] font-semibold text-white pointer-events-none">
            {isPlaying ? (
              <span className="flex items-end gap-[2px] h-3">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className={cn(
                      'eq-bar',
                      i === 1 && 'eq-bar-delay-1',
                      i === 2 && 'eq-bar-delay-2'
                    )}
                    style={{ backgroundColor: primaryColor }}
                  />
                ))}
              </span>
            ) : (
              <Play size={10} fill="currentColor" style={{ color: primaryColor }} />
            )}
            正在播放
          </div>
        )}
      </div>

      <div className="mt-2.5">
        <p
          className="text-[13px] font-medium text-white leading-snug line-clamp-2 break-words"
          title={album.name}
        >
          {album.name}
        </p>
        <p className="text-[11px] text-zinc-500 truncate mt-1" title={album.artist}>
          {album.artist} · {album.songs.length} 首
        </p>
      </div>

      {/* 整卡点击打开详情（覆盖在内容之上、播放按钮之下） */}
      <button
        type="button"
        onClick={() => onOpen(album)}
        className="absolute inset-0 z-0 rounded-[16px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2"
        aria-label={`查看专辑 ${album.name}（${album.artist}）`}
      />
    </div>
  )
})

interface SortControlProps {
  sortBy: AlbumSortKey
  onChange: (key: AlbumSortKey) => void
  primaryColor: string
}

function SortControl({ sortBy, onChange, primaryColor }: SortControlProps) {
  return (
    <div
      className="hidden sm:flex items-center gap-0.5 p-1 rounded-full bg-[var(--surface-2)] border border-[color:var(--hairline)]"
      role="group"
      aria-label="专辑排序"
    >
      {ALBUM_SORT_OPTIONS.map((option) => {
        const active = sortBy === option.key
        return (
          <button
            key={option.key}
            type="button"
            onClick={() => onChange(option.key)}
            aria-pressed={active}
            className={cn(
              'm3-state px-3 h-8 rounded-full text-[12px] font-medium whitespace-nowrap',
              active ? 'font-semibold' : 'text-zinc-400 hover:text-white'
            )}
            style={
              active
                ? { backgroundColor: 'var(--primary-container)', color: primaryColor }
                : undefined
            }
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

function AlbumsEmptyState({
  title,
  description,
  icon,
}: {
  title: string
  description: string
  icon: React.ReactNode
}) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center px-6 text-center animate-card-in">
      <div className="w-14 h-14 rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-1)] flex items-center justify-center text-zinc-500 mb-5">
        {icon}
      </div>
      <p className="text-[15px] font-medium text-zinc-300">{title}</p>
      {description && <p className="text-[12px] text-zinc-600 mt-1.5">{description}</p>}
    </div>
  )
}

interface AlbumDetailProps {
  album: Album
  currentSongPath: string | null
  likedPaths: Set<string>
  hiddenPaths: Set<string>
  onBack: () => void
  onToggleLike: (path: string) => void
  onToggleHidden: (path: string) => void
  onBatchLike: (paths: string[], liked: boolean) => void
  onBatchHide: (paths: string[], hidden: boolean) => void
}

function AlbumDetail({
  album,
  currentSongPath,
  likedPaths,
  hiddenPaths,
  onBack,
  onToggleLike,
  onToggleHidden,
  onBatchLike,
  onBatchHide,
}: AlbumDetailProps) {
  const primaryColor = useThemeStore((s) => THEMES[s.currentThemeId].primary)
  const playSong = usePlayerStore((s) => s.playSong)
  const openAddToPlaylist = usePlaylistDialogStore((s) => s.openAdd)

  const { sortedItems, titleSort, handleTitleSort } = useSongSort(
    album.songs,
    likedPaths,
    'album-detail'
  )

  const likedCount = useMemo(
    () => album.songs.filter((song) => likedPaths.has(song.path)).length,
    [album.songs, likedPaths]
  )

  const handlePlay = useCallback(
    (song: Song) => {
      void playSong(song, sortedItems, 'album')
    },
    [playSong, sortedItems]
  )

  const handlePlayAll = useCallback(() => {
    const first = sortedItems[0]
    if (first) void playSong(first, sortedItems, 'album')
  }, [playSong, sortedItems])

  return (
    <div className="h-full flex flex-col select-none">
      {/* 顶栏：返回 + 面包屑。px-6 与下方信息头一致，-ml-2 让箭头视觉上贴齐内容左边缘 */}
      <div className="px-6 pt-4 pb-2 flex items-center gap-1.5 flex-shrink-0" data-drag-region>
        <button
          type="button"
          onClick={onBack}
          className="m3-state -ml-2 w-10 h-10 rounded-full flex items-center justify-center text-zinc-300 hover:text-white"
          aria-label="返回专辑列表"
          title="返回专辑列表 (Esc)"
        >
          <ChevronLeft size={22} />
        </button>
        <span className="eyebrow">专辑</span>
      </div>

      {/* 专辑信息头 */}
      <div className="px-6 pb-5 flex items-end gap-5 sm:gap-6 flex-shrink-0">
        <AlbumCoverArt
          album={album}
          eager
          className="w-32 h-32 sm:w-40 sm:h-40 flex-shrink-0 rounded-[24px] border border-[color:var(--hairline)] shadow-[0_20px_44px_-20px_rgba(0,0,0,0.85)]"
        />
        <div className="min-w-0 flex-1 pb-0.5">
          <h2
            className="text-[24px] sm:text-[30px] font-bold text-white leading-tight tracking-[-0.02em] line-clamp-2 break-words"
            title={album.name}
          >
            {album.name}
          </h2>
          <p className="text-[14px] text-zinc-400 mt-2 truncate" title={album.artist}>
            {album.artist}
          </p>
          <div className="flex flex-wrap items-center gap-2 mt-3 text-[11px] text-zinc-400">
            <span className="px-2.5 h-6 inline-flex items-center rounded-full bg-white/[0.06] border border-[color:var(--hairline)] tabular-nums">
              {album.songs.length} 首
            </span>
            <span className="px-2.5 h-6 inline-flex items-center rounded-full bg-white/[0.06] border border-[color:var(--hairline)] tabular-nums">
              共 {formatDuration(album.totalDuration)}
            </span>
            {likedCount > 0 && (
              <span
                className="px-2.5 h-6 inline-flex items-center rounded-full tabular-nums"
                style={{ backgroundColor: 'var(--primary-container)', color: primaryColor }}
              >
                已喜欢 {likedCount} 首
              </span>
            )}
          </div>
          <div className="mt-4">
            <button
              type="button"
              onClick={handlePlayAll}
              className="m3-state inline-flex items-center gap-2 h-11 px-6 rounded-full text-[13px] font-semibold active:scale-[0.98]"
              style={{
                backgroundColor: primaryColor,
                color: getOnPrimary(primaryColor),
                boxShadow: `0 12px 26px -12px ${primaryColor}`,
              }}
              aria-label={`播放专辑 ${album.name}`}
            >
              <Play size={16} fill="currentColor" />
              播放全部
            </button>
          </div>
        </div>
      </div>

      {/* 曲目列表 */}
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
          onBatchAddToPlaylist={openAddToPlaylist}
          showHeader
          onTitleSort={handleTitleSort}
          titleSort={titleSort}
          source="album"
          emptyIcon={<Disc3 size={22} />}
          emptyTitle="专辑暂无歌曲"
          emptyDescription=""
        />
      </div>
    </div>
  )
}

export default function AlbumsView() {
  const [searchInput, setSearchInput] = usePersistedSearch('albums')
  const searchQuery = useDebouncedValue(searchInput, 300)
  const [sortBy, setSortBy] = useState<AlbumSortKey>('title')
  const [selectedAlbumKey, setSelectedAlbumKey] = useState<string | null>(null)

  const currentSong = usePlayerStore((s) => s.currentSong)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const playSong = usePlayerStore((s) => s.playSong)

  const {
    songs,
    isLoading,
    refreshAll,
    likedPaths,
    hiddenPaths,
    toggleLike,
    toggleHidden,
    batchToggleLike,
    batchToggleHidden,
  } = useLibraryStore(
    useShallow((s) => ({
      songs: s.songs,
      isLoading: s.isLoading,
      refreshAll: s.refreshAll,
      likedPaths: s.likedPaths,
      hiddenPaths: s.hiddenPaths,
      toggleLike: s.toggleLike,
      toggleHidden: s.toggleHidden,
      batchToggleLike: s.batchToggleLike,
      batchToggleHidden: s.batchToggleHidden,
    }))
  )

  const primaryColor = useThemeStore((s) => THEMES[s.currentThemeId].primary)

  // 隐藏歌曲不参与专辑展示（与本地音乐列表口径一致）
  const visibleSongs = useMemo(
    () => songs.filter((song) => !hiddenPaths.has(song.path)),
    [songs, hiddenPaths]
  )
  const albums = useMemo(() => groupSongsByAlbum(visibleSongs), [visibleSongs])
  const filteredAlbums = useMemo(() => filterAlbums(albums, searchQuery), [albums, searchQuery])
  const sortedAlbums = useMemo(() => sortAlbums(filteredAlbums, sortBy), [filteredAlbums, sortBy])

  const selectedAlbum = selectedAlbumKey
    ? (albums.find((album) => album.key === selectedAlbumKey) ?? null)
    : null

  const currentAlbumKey = useMemo(
    () => (currentSong ? albumKeyOfSong(currentSong) : null),
    [currentSong]
  )

  // 专辑因隐藏/扫描变化消失时回到网格
  useEffect(() => {
    if (selectedAlbumKey && !selectedAlbum) {
      setSelectedAlbumKey(null)
    }
  }, [selectedAlbumKey, selectedAlbum])

  // 详情页 Esc 返回专辑列表（capture 阶段先于全局 ESC 清空搜索）；
  // 有模态框（歌单对话框 / 确认框 / 快捷键帮助）打开时让出优先级
  useEffect(() => {
    if (!selectedAlbum) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isModalOpen()) return
      e.preventDefault()
      e.stopImmediatePropagation()
      setSelectedAlbumKey(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [selectedAlbum])

  const handleOpenAlbum = useCallback((album: Album) => {
    setSelectedAlbumKey(album.key)
  }, [])

  const handlePlayAlbum = useCallback(
    (album: Album) => {
      const first = album.songs[0]
      if (first) void playSong(first, album.songs, 'album')
    },
    [playSong]
  )

  if (selectedAlbum) {
    return (
      <div className="view-enter h-full">
        <AlbumDetail
          album={selectedAlbum}
          currentSongPath={currentSong?.path ?? null}
          likedPaths={likedPaths}
          hiddenPaths={hiddenPaths}
          onBack={() => setSelectedAlbumKey(null)}
          onToggleLike={toggleLike}
          onToggleHidden={toggleHidden}
          onBatchLike={batchToggleLike}
          onBatchHide={batchToggleHidden}
        />
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col select-none">
      <ViewHeader
        title="专辑"
        count={sortedAlbums.length}
        countUnit="张"
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        onRefresh={refreshAll}
        isLoading={isLoading}
        searchPlaceholder="搜索专辑、歌手..."
        searchAriaLabel="搜索专辑或歌手"
        actions={<SortControl sortBy={sortBy} onChange={setSortBy} primaryColor={primaryColor} />}
      />

      {albums.length === 0 ? (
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
          <AlbumsEmptyState
            title="暂无专辑"
            description="请添加音乐文件夹并扫描"
            icon={<Disc3 size={24} />}
          />
        )
      ) : sortedAlbums.length === 0 ? (
        <AlbumsEmptyState
          title="没有找到匹配的专辑"
          description="换个专辑名或歌手名试试"
          icon={<Disc3 size={24} />}
        />
      ) : (
        <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="grid gap-x-4 gap-y-6" style={{ gridTemplateColumns: GRID_COLUMNS }}>
            {sortedAlbums.map((album) => (
              <AlbumCard
                key={album.key}
                album={album}
                isCurrentAlbum={album.key === currentAlbumKey}
                isPlaying={isPlaying}
                primaryColor={primaryColor}
                onOpen={handleOpenAlbum}
                onPlay={handlePlayAlbum}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
