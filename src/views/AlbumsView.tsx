import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/shallow'
import { ChevronLeft, Disc3, Play, Users } from 'lucide-react'
import { usePlayerStore } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { useEntityNavStore } from '../stores/entityNavStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { getOnPrimary } from '../config/themes'
import SongList from '../components/SongList'
import ViewHeader from '../components/ViewHeader'
import Tooltip from '../components/Tooltip'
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
import {
  ARTIST_SORT_OPTIONS,
  artistKeysOfSong,
  filterArtists,
  groupSongsByArtist,
  sortArtists,
  type Artist,
  type ArtistSortKey,
} from '../utils/artists'
import { formatDuration } from '../utils/format'
import { isModalOpen } from '../utils/modal'
import { cn } from '../utils/cn'
import type { Song } from '../types'

const GRID_COLUMNS = 'repeat(auto-fill, minmax(150px, 1fr))'

/** 「专辑 / 歌手」浏览方式 */
type BrowseMode = 'albums' | 'artists'

// 默认优先展示歌手：每次进入专辑页都先落在「歌手」，而不是记住上次停留的页签
const MODE_OPTIONS = [
  { key: 'artists' as BrowseMode, label: '歌手' },
  { key: 'albums' as BrowseMode, label: '专辑' },
]

/**
 * 封面：512px 高清图（卡片会涨到 200px 以上，用 200px 档会被放大发糊）；
 * 无封面时用主题色 tonal 渐变 + 图标占位。
 *
 * 网格里的卡片等进入视口再请求，避免一次性为全部条目生成高清缩略图；
 * 详情头只有一张，直接加载（eager）。
 */
const CoverArt = memo(function CoverArt({
  song,
  fallbackIcon,
  className,
  eager = false,
}: {
  song: Song
  fallbackIcon: React.ReactNode
  className?: string
  eager?: boolean
}) {
  const { ref, inView } = useInView<HTMLDivElement>()
  const { cover } = useSongCover(song.path, 'xlarge', eager || inView)

  return (
    <div ref={ref} className={cn('overflow-hidden bg-[var(--surface-2)]', className)}>
      {cover ? (
        <img
          src={`data:image/jpeg;base64,${cover}`}
          alt=""
          className="w-full h-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.04]"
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
          {fallbackIcon}
        </div>
      )}
    </div>
  )
})

const ALBUM_FALLBACK_ICON = (
  <Disc3 size={44} strokeWidth={1.5} style={{ color: 'var(--on-primary-container)' }} />
)
const ARTIST_FALLBACK_ICON = (
  <Users size={40} strokeWidth={1.5} style={{ color: 'var(--on-primary-container)' }} />
)

interface CoverCardProps {
  title: string
  subtitle: string
  ariaLabel: string
  coverSong: Song
  fallbackIcon: React.ReactNode
  /** 歌手卡用圆形头像，与专辑卡的圆角方图区分开 */
  round: boolean
  isCurrent: boolean
  isPlaying: boolean
  primaryColor: string
  onOpen: () => void
}

const CoverCard = memo(function CoverCard({
  title,
  subtitle,
  ariaLabel,
  coverSong,
  fallbackIcon,
  round,
  isCurrent,
  isPlaying,
  primaryColor,
  onOpen,
}: CoverCardProps) {
  const shapeClass = round ? 'rounded-full' : 'rounded-[16px]'

  return (
    <div className="group relative">
      <div className="relative">
        {/* hover 反馈只保留「封面放大」：原先右下角的圆形播放 FAB 会盖住封面一角，
            显得突兀；想播放整张专辑点进详情用「播放全部」即可 */}
        <CoverArt
          song={coverSong}
          fallbackIcon={fallbackIcon}
          className={cn(
            'aspect-square w-full',
            shapeClass,
            'border border-[color:var(--hairline)] shadow-[0_12px_28px_-18px_rgba(0,0,0,0.85)]',
            'transition-[transform,box-shadow,border-color] duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
            'group-hover:scale-[1.06] group-hover:-translate-y-1 group-hover:border-white/15 group-hover:shadow-[0_20px_40px_-18px_rgba(0,0,0,0.8)]',
            'group-active:scale-[0.98]',
            isCurrent && 'border-white/20'
          )}
        />

        {/* 当前播放徽标 */}
        {isCurrent && (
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

      <div className={cn('mt-2.5', round && 'text-center')}>
        <p
          className="text-[13px] font-medium text-white leading-snug line-clamp-2 break-words"
          title={title}
        >
          {title}
        </p>
        <p className="text-[11px] text-zinc-500 truncate mt-1" title={subtitle}>
          {subtitle}
        </p>
      </div>

      {/* 整卡点击打开详情（覆盖在内容之上、播放按钮之下） */}
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          'absolute inset-0 z-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2',
          shapeClass
        )}
        aria-label={ariaLabel}
      />
    </div>
  )
})

interface SegmentedOption<T extends string> {
  key: T
  label: string
}

/** 通用胶囊分段控件：专辑/歌手切换与排序共用同一套 M3 样式 */
function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  primaryColor,
  ariaLabel,
  className,
}: {
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (key: T) => void
  primaryColor: string
  ariaLabel: string
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex items-center gap-0.5 p-1 rounded-full bg-[var(--surface-2)] border border-[color:var(--hairline)]',
        className
      )}
      role="group"
      aria-label={ariaLabel}
    >
      {options.map((option) => {
        const active = value === option.key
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

function GridEmptyState({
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

function GridSkeleton() {
  return (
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
  )
}

interface DetailProps {
  /** 面包屑小标题：「专辑」/「歌手」 */
  eyebrow: string
  title: string
  subtitle?: string
  coverSong: Song
  fallbackIcon: React.ReactNode
  songs: Song[]
  stats: { label: string; value: string }[]
  currentSongPath: string | null
  likedPaths: Set<string>
  hiddenPaths: Set<string>
  onBack: () => void
  onToggleLike: (path: string) => void
  onToggleHidden: (path: string) => void
  onBatchLike: (paths: string[], liked: boolean) => void
  onBatchHide: (paths: string[], hidden: boolean) => void
  source: 'album' | 'artist'
  emptyTitle: string
}

/** 专辑详情与歌手详情共用的版式：信息头 + 曲目列表 */
function EntityDetail({
  eyebrow,
  title,
  subtitle,
  coverSong,
  fallbackIcon,
  songs,
  stats,
  currentSongPath,
  likedPaths,
  hiddenPaths,
  onBack,
  onToggleLike,
  onToggleHidden,
  onBatchLike,
  onBatchHide,
  source,
  emptyTitle,
}: DetailProps) {
  const primaryColor = useThemeStore(selectPrimaryColor)
  const playSong = usePlayerStore((s) => s.playSong)
  const openAddToPlaylist = usePlaylistDialogStore((s) => s.openAdd)

  const {
    sortedItems,
    titleSort,
    artistSort,
    albumSort,
    handleTitleSort,
    handleArtistSort,
    handleAlbumSort,
  } = useSongSort(songs, likedPaths, source)

  const likedCount = useMemo(
    () => songs.filter((song) => likedPaths.has(song.path)).length,
    [songs, likedPaths]
  )

  const handlePlay = useCallback(
    (song: Song) => {
      void playSong(song, sortedItems, source)
    },
    [playSong, sortedItems, source]
  )

  const handlePlayAll = useCallback(() => {
    const first = sortedItems[0]
    if (first) void playSong(first, sortedItems, source)
  }, [playSong, sortedItems, source])

  return (
    <div className="h-full flex flex-col select-none">
      {/* 顶栏：返回 + 面包屑。px-6 与下方信息头一致，-ml-2 让箭头视觉上贴齐内容左边缘 */}
      <div className="px-6 pt-4 pb-2 flex items-center gap-1.5 flex-shrink-0" data-drag-region>
        <Tooltip label={`返回${eyebrow}列表 (Esc)`} side="bottom" align="left">
          <button
            type="button"
            onClick={onBack}
            className="m3-state gravity-press -ml-2 w-10 h-10 rounded-full flex items-center justify-center text-zinc-300 hover:text-white"
            aria-label={`返回${eyebrow}列表`}
          >
            <ChevronLeft size={22} />
          </button>
        </Tooltip>
        <span className="eyebrow">{eyebrow}</span>
      </div>

      {/* 信息头 */}
      <div className="px-6 pb-5 flex items-end gap-5 sm:gap-6 flex-shrink-0">
        <CoverArt
          song={coverSong}
          fallbackIcon={fallbackIcon}
          eager
          className="w-32 h-32 sm:w-40 sm:h-40 flex-shrink-0 rounded-[24px] border border-[color:var(--hairline)] shadow-[0_20px_44px_-20px_rgba(0,0,0,0.85)]"
        />
        <div className="min-w-0 flex-1 pb-0.5">
          <h2
            className="text-[24px] sm:text-[30px] font-bold text-white leading-tight tracking-[-0.02em] line-clamp-2 break-words"
            title={title}
          >
            {title}
          </h2>
          {subtitle && (
            <p className="text-[14px] text-zinc-400 mt-2 truncate" title={subtitle}>
              {subtitle}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 mt-3 text-[11px] text-zinc-400">
            {stats.map((stat) => (
              <span
                key={stat.label}
                className="px-2.5 h-6 inline-flex items-center rounded-full bg-white/[0.06] border border-[color:var(--hairline)] tabular-nums"
              >
                {stat.value}
              </span>
            ))}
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
              aria-label={`播放${eyebrow} ${title}`}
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
          onArtistSort={handleArtistSort}
          onAlbumSort={handleAlbumSort}
          titleSort={titleSort}
          artistSort={artistSort}
          albumSort={albumSort}
          source={source}
          emptyIcon={<Disc3 size={22} />}
          emptyTitle={emptyTitle}
          emptyDescription=""
        />
      </div>
    </div>
  )
}

export default function AlbumsView() {
  const [mode, setMode] = useState<BrowseMode>('artists')
  // 两种浏览方式各用独立的搜索词：切回来时不会带着另一种方式的关键词
  const [albumSearchInput, setAlbumSearchInput] = usePersistedSearch('albums')
  const [artistSearchInput, setArtistSearchInput] = usePersistedSearch('artists')
  const albumSearchQuery = useDebouncedValue(albumSearchInput, 300)
  const artistSearchQuery = useDebouncedValue(artistSearchInput, 300)

  // 默认按歌曲数从多到少排，曲库大时常用歌手 / 专辑自然排在前面
  const [albumSort, setAlbumSort] = useState<AlbumSortKey>('count')
  const [artistSort, setArtistSort] = useState<ArtistSortKey>('count')
  const [selectedAlbumKey, setSelectedAlbumKey] = useState<string | null>(null)
  const [selectedArtistKey, setSelectedArtistKey] = useState<string | null>(null)

  const currentSong = usePlayerStore((s) => s.currentSong)
  const isPlaying = usePlayerStore((s) => s.isPlaying)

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

  const primaryColor = useThemeStore(selectPrimaryColor)

  // 隐藏歌曲不参与展示（与本地音乐列表口径一致）
  const visibleSongs = useMemo(
    () => songs.filter((song) => !hiddenPaths.has(song.path)),
    [songs, hiddenPaths]
  )

  const albums = useMemo(() => groupSongsByAlbum(visibleSongs), [visibleSongs])
  const artists = useMemo(() => groupSongsByArtist(visibleSongs), [visibleSongs])

  const sortedAlbums = useMemo(
    () => sortAlbums(filterAlbums(albums, albumSearchQuery), albumSort),
    [albums, albumSearchQuery, albumSort]
  )
  const sortedArtists = useMemo(
    () => sortArtists(filterArtists(artists, artistSearchQuery), artistSort),
    [artists, artistSearchQuery, artistSort]
  )

  const selectedAlbum = selectedAlbumKey
    ? (albums.find((album) => album.key === selectedAlbumKey) ?? null)
    : null
  const selectedArtist = selectedArtistKey
    ? (artists.find((artist) => artist.key === selectedArtistKey) ?? null)
    : null

  const currentAlbumKey = useMemo(
    () => (currentSong ? albumKeyOfSong(currentSong) : null),
    [currentSong]
  )
  // 合唱歌曲会同时点亮每一位参与歌手的卡片
  const currentArtistKeys = useMemo(
    () => (currentSong ? artistKeysOfSong(currentSong) : []),
    [currentSong]
  )

  const handleModeChange = useCallback((next: BrowseMode) => {
    setMode(next)
  }, [])

  // 跨视图跳转（任意列表行内点击「专辑名 / 歌手名」）：
  // 打开对应详情，并把浏览方式同步过去，这样从详情返回时看到的是同类网格
  const entityNavRequest = useEntityNavStore((s) => s.request)
  const consumeEntityNav = useEntityNavStore((s) => s.consume)
  useEffect(() => {
    if (!entityNavRequest) return
    if (entityNavRequest.type === 'album') {
      setSelectedArtistKey(null)
      setSelectedAlbumKey(entityNavRequest.key)
      handleModeChange('albums')
    } else {
      setSelectedAlbumKey(null)
      setSelectedArtistKey(entityNavRequest.key)
      handleModeChange('artists')
    }
    consumeEntityNav()
  }, [entityNavRequest, consumeEntityNav, handleModeChange])

  // 条目因隐藏/扫描变化消失时回到网格
  useEffect(() => {
    if (selectedAlbumKey && !selectedAlbum) setSelectedAlbumKey(null)
  }, [selectedAlbumKey, selectedAlbum])

  useEffect(() => {
    if (selectedArtistKey && !selectedArtist) setSelectedArtistKey(null)
  }, [selectedArtistKey, selectedArtist])

  // 详情页 Esc 返回网格（capture 阶段先于全局 ESC 清空搜索）；
  // 有模态框（歌单对话框 / 确认框 / 快捷键帮助）打开时让出优先级
  const hasDetail = Boolean(selectedAlbum || selectedArtist)
  useEffect(() => {
    if (!hasDetail) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isModalOpen()) return
      e.preventDefault()
      e.stopImmediatePropagation()
      setSelectedAlbumKey(null)
      setSelectedArtistKey(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [hasDetail])

  const handleOpenAlbum = useCallback((album: Album) => {
    setSelectedAlbumKey(album.key)
  }, [])

  const handleOpenArtist = useCallback((artist: Artist) => {
    setSelectedArtistKey(artist.key)
  }, [])

  if (selectedAlbum) {
    return (
      <div className="view-enter h-full">
        <EntityDetail
          eyebrow="专辑"
          title={selectedAlbum.name}
          subtitle={selectedAlbum.artist}
          coverSong={selectedAlbum.coverSong}
          fallbackIcon={ALBUM_FALLBACK_ICON}
          songs={selectedAlbum.songs}
          stats={[
            { label: 'count', value: `${selectedAlbum.songs.length} 首` },
            { label: 'duration', value: `共 ${formatDuration(selectedAlbum.totalDuration)}` },
          ]}
          currentSongPath={currentSong?.path ?? null}
          likedPaths={likedPaths}
          hiddenPaths={hiddenPaths}
          onBack={() => setSelectedAlbumKey(null)}
          onToggleLike={toggleLike}
          onToggleHidden={toggleHidden}
          onBatchLike={batchToggleLike}
          onBatchHide={batchToggleHidden}
          source="album"
          emptyTitle="专辑暂无歌曲"
        />
      </div>
    )
  }

  if (selectedArtist) {
    return (
      <div className="view-enter h-full">
        <EntityDetail
          eyebrow="歌手"
          title={selectedArtist.name}
          coverSong={selectedArtist.coverSong}
          fallbackIcon={ARTIST_FALLBACK_ICON}
          songs={selectedArtist.songs}
          stats={[
            { label: 'count', value: `${selectedArtist.songs.length} 首` },
            { label: 'albums', value: `${selectedArtist.albumCount} 张专辑` },
            { label: 'duration', value: `共 ${formatDuration(selectedArtist.totalDuration)}` },
          ]}
          currentSongPath={currentSong?.path ?? null}
          likedPaths={likedPaths}
          hiddenPaths={hiddenPaths}
          onBack={() => setSelectedArtistKey(null)}
          onToggleLike={toggleLike}
          onToggleHidden={toggleHidden}
          onBatchLike={batchToggleLike}
          onBatchHide={batchToggleHidden}
          source="artist"
          emptyTitle="该歌手暂无歌曲"
        />
      </div>
    )
  }

  const isArtists = mode === 'artists'

  return (
    <div className="h-full flex flex-col select-none">
      <ViewHeader
        title={isArtists ? '歌手' : '专辑'}
        count={isArtists ? sortedArtists.length : sortedAlbums.length}
        countUnit={isArtists ? '位' : '张'}
        searchValue={isArtists ? artistSearchInput : albumSearchInput}
        onSearchChange={isArtists ? setArtistSearchInput : setAlbumSearchInput}
        onRefresh={refreshAll}
        isLoading={isLoading}
        searchPlaceholder={isArtists ? '搜索歌手...' : '搜索专辑、歌手...'}
        searchAriaLabel={isArtists ? '搜索歌手' : '搜索专辑或歌手'}
        actions={
          <div className="flex items-center gap-2">
            <SegmentedControl
              options={MODE_OPTIONS}
              value={mode}
              onChange={handleModeChange}
              primaryColor={primaryColor}
              ariaLabel="浏览方式"
            />
            {/* 两种浏览方式的排序维度不同，分别渲染让泛型能各自推断 */}
            {isArtists ? (
              <SegmentedControl
                className="hidden sm:flex"
                options={ARTIST_SORT_OPTIONS}
                value={artistSort}
                onChange={setArtistSort}
                primaryColor={primaryColor}
                ariaLabel="歌手排序"
              />
            ) : (
              <SegmentedControl
                className="hidden sm:flex"
                options={ALBUM_SORT_OPTIONS}
                value={albumSort}
                onChange={setAlbumSort}
                primaryColor={primaryColor}
                ariaLabel="专辑排序"
              />
            )}
          </div>
        }
      />

      {isArtists ? (
        artists.length === 0 ? (
          isLoading ? (
            <GridSkeleton />
          ) : (
            <GridEmptyState
              title="暂无歌手"
              description="请添加音乐文件夹并扫描"
              icon={<Users size={24} />}
            />
          )
        ) : sortedArtists.length === 0 ? (
          <GridEmptyState
            title="没有找到匹配的歌手"
            description="换个歌手名试试"
            icon={<Users size={24} />}
          />
        ) : (
          <div className="flex-1 overflow-y-auto px-6 py-5">
            <div className="grid gap-x-4 gap-y-6" style={{ gridTemplateColumns: GRID_COLUMNS }}>
              {sortedArtists.map((artist) => (
                <CoverCard
                  key={artist.key}
                  title={artist.name}
                  subtitle={`${artist.songs.length} 首 · ${artist.albumCount} 张专辑`}
                  ariaLabel={`查看歌手 ${artist.name} 的全部歌曲`}
                  coverSong={artist.coverSong}
                  fallbackIcon={ARTIST_FALLBACK_ICON}
                  round
                  isCurrent={currentArtistKeys.includes(artist.key)}
                  isPlaying={isPlaying}
                  primaryColor={primaryColor}
                  onOpen={() => handleOpenArtist(artist)}
                />
              ))}
            </div>
          </div>
        )
      ) : albums.length === 0 ? (
        isLoading ? (
          <GridSkeleton />
        ) : (
          <GridEmptyState
            title="暂无专辑"
            description="请添加音乐文件夹并扫描"
            icon={<Disc3 size={24} />}
          />
        )
      ) : sortedAlbums.length === 0 ? (
        <GridEmptyState
          title="没有找到匹配的专辑"
          description="换个专辑名或歌手名试试"
          icon={<Disc3 size={24} />}
        />
      ) : (
        <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="grid gap-x-4 gap-y-6" style={{ gridTemplateColumns: GRID_COLUMNS }}>
            {sortedAlbums.map((album) => (
              <CoverCard
                key={album.key}
                title={album.name}
                subtitle={`${album.artist} · ${album.songs.length} 首`}
                ariaLabel={`查看专辑 ${album.name}（${album.artist}）`}
                coverSong={album.coverSong}
                fallbackIcon={ALBUM_FALLBACK_ICON}
                round={false}
                isCurrent={album.key === currentAlbumKey}
                isPlaying={isPlaying}
                primaryColor={primaryColor}
                onOpen={() => handleOpenAlbum(album)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
