import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/shallow'
import { ChevronLeft, ChevronRight, Disc3, Play, RefreshCw, Search, Users, X } from 'lucide-react'
import { toast } from 'sonner'
import { usePlayerStore } from '../stores/playerStore'
import { usePlayQueueStore, usePlayerSettingsStore } from '../stores/playQueueStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import type { AnchorRect } from '../utils/anchor'
import { useEntityNavStore } from '../stores/entityNavStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { getOnPrimary } from '../config/themes'
import { pickPlayAllStartSong } from '../utils/playAll'
import SongList from '../components/SongList'
import ViewHeader from '../components/ViewHeader'
import Tooltip from '../components/Tooltip'
import VirtualCoverGrid, { type VirtualCoverGridHandle } from '../components/VirtualCoverGrid'
import NowPlayingButton from '../components/NowPlayingButton'
import PlayAllButton from '../components/PlayAllButton'
import EntityRail from '../components/EntityRail'
import ArtistContextMenu, { type ArtistContextMenuState } from '../components/ArtistContextMenu'
import AlbumContextMenu, { type AlbumContextMenuState } from '../components/AlbumContextMenu'
import { useArtistCoverDialogStore } from '../stores/artistCoverDialogStore'
import { useLocateCurrentSong } from '../hooks/useLocateCurrentSong'
import { LOCATE_CURRENT_EVENT, useDebouncedValue, usePersistedSearch, useSongSort } from '../hooks'
import { useSongCover } from '../hooks/useSongCover'
import { usePlayerBarSurfaceVars } from '../hooks/usePlayerBarSurface'
import { useArtistAvatar } from '../hooks/useArtistAvatar'
import {
  ALBUM_SORT_OPTIONS,
  albumKeyOfSong,
  albumBelongsToArtist,
  filterAlbums,
  groupSongsByAlbum,
  sortAlbums,
  type Album,
  type AlbumSortKey,
} from '../utils/albums'
import {
  ARTIST_SORT_OPTIONS,
  artistKeyOfName,
  artistKeysOfSong,
  filterArtists,
  groupSongsByArtist,
  parseArtists,
  songBelongsToArtist,
  sortArtists,
  type Artist,
  type ArtistSortKey,
} from '../utils/artists'
import { formatDuration } from '../utils/format'
import { filterByQuery } from '../utils/songUtils'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { cn } from '../utils/cn'
import { NAV_BACK_EVENT } from '../utils/navigationEvents'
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
 * 歌手卡优先用在线歌手图，缺图（加载中 / 未匹配 / 离线）时回退专辑封面；
 * 两者都没有时用主题色 tonal 渐变 + 图标占位。
 *
 * 网格里的卡片等进入视口再请求，避免一次性为全部条目生成高清缩略图；
 * 详情头只有一张，直接加载（eager）。
 */
const CoverArt = memo(function CoverArt({
  song,
  fallbackIcon,
  className,
  eager = false,
  preload = false,
  artistName,
  customCoverSongPath,
}: {
  song: Song
  fallbackIcon: React.ReactNode
  className?: string
  eager?: boolean
  /** 虚拟网格中位于视口附近时提前加载封面 / 头像 */
  preload?: boolean
  /**
   * 传入歌手名时优先加载歌手头像（在线歌手图 + 本地缓存）；
   * 在线图未匹配 / 离线 / 加载中时回退到之前的专辑封面，再没有才显示占位图标。
   */
  artistName?: string
  /**
   * 歌手自定义头像封面曲目路径：存在时用该曲的专辑封面覆盖在线歌手头像；
   * 该曲封面缺失时回退到歌手首曲的专辑封面。
   */
  customCoverSongPath?: string
}) {
  const enabled = eager || preload
  const hasCustomCover = Boolean(customCoverSongPath)
  // 专辑封面始终作为兜底加载：在线歌手图缺图时无缝沿用旧版专辑图，不出现空白/首字占位
  const { cover } = useSongCover(song.path, 'xlarge', enabled)
  // 二级菜单已经缓存 200px 的 large 封面：详情 512px 还在加载时先用它兜底，避免切图先空一拍
  const { cover: previewCover } = useSongCover(song.path, 'large', false)
  const displayCover = cover ?? previewCover
  const { cover: customCover } = useSongCover(
    customCoverSongPath,
    'xlarge',
    enabled && hasCustomCover
  )
  const { avatar } = useArtistAvatar(artistName, enabled && !hasCustomCover)
  const image = hasCustomCover
    ? (customCover ?? displayCover)
    : ((artistName ? avatar : null) ?? displayCover)

  return (
    <div className={cn('overflow-hidden bg-[var(--surface-2)]', className)}>
      {image ? (
        <img
          src={`data:image/jpeg;base64,${image}`}
          alt=""
          decoding="async"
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

const railAlbumKey = (album: Album) => album.key
const railAlbumLabel = (album: Album) => album.name
const railArtistKey = (artist: Artist) => artist.key
const railArtistLabel = (artist: Artist) => artist.name

/** 二级菜单（左侧封面栏）：专辑方图；外层容器决定小 / 大尺寸，选中时只在封面边缘加主色描边 */
const RailAlbumCover = memo(function RailAlbumCover({
  album,
  active,
}: {
  album: Album
  active: boolean
}) {
  const { cover } = useSongCover(album.coverSong.path, 'xlarge', true)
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
        <Disc3
          className="h-[42%] w-[42%]"
          strokeWidth={1.5}
          style={{ color: 'var(--on-primary-container)' }}
          aria-hidden="true"
        />
      )}
    </span>
  )
})

/** 二级菜单（左侧封面栏）：歌手圆形头像，自定义封面优先，缺图回退专辑封面 */
const RailArtistCover = memo(function RailArtistCover({
  artist,
  customCoverSongPath,
  active,
}: {
  artist: Artist
  customCoverSongPath?: string
  active: boolean
}) {
  const hasCustomCover = Boolean(customCoverSongPath)
  const { cover } = useSongCover(artist.coverSong.path, 'xlarge', true)
  const { cover: customCover } = useSongCover(customCoverSongPath, 'xlarge', hasCustomCover)
  const { avatar } = useArtistAvatar(artist.name, !hasCustomCover)
  const image = hasCustomCover ? (customCover ?? cover) : (avatar ?? cover)
  return (
    <span
      className={cn(
        'flex h-full w-full items-center justify-center overflow-hidden rounded-full border border-[color:var(--hairline)] bg-[var(--surface-2)]',
        active && 'border-transparent'
      )}
      style={active ? { boxShadow: '0 0 0 2px var(--primary-color, #fff)' } : undefined}
    >
      {image ? (
        <img
          src={`data:image/jpeg;base64,${image}`}
          alt=""
          decoding="async"
          className="h-full w-full object-cover"
          draggable={false}
        />
      ) : (
        <Users
          className="h-[42%] w-[42%]"
          strokeWidth={1.5}
          style={{ color: 'var(--on-primary-container)' }}
          aria-hidden="true"
        />
      )}
    </span>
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
  /** 歌手卡传入歌手名：头像优先在线歌手图，缺图回退专辑封面 */
  artistName?: string
  /** 歌手自定义头像封面曲目路径（用专辑封面替换头像） */
  customCoverSongPath?: string
  /** 虚拟网格中位于视口附近时提前加载封面 / 头像 */
  preload?: boolean
  /** 卡片右键菜单（歌手 / 专辑） */
  onContextMenu?: (e: React.MouseEvent<HTMLDivElement>) => void
  /** 歌手卡用圆形头像，与专辑卡的圆角方图区分开 */
  round: boolean
  isCurrent: boolean
  isPlaying: boolean
  primaryColor: string
  /** 用于「正在播放」定位的实体 key（专辑 / 歌手） */
  locateKey?: string
  /** 被「正在播放」定位后短暂高亮 */
  isLocateTarget?: boolean
  onOpen: () => void
}

const CoverCard = memo(function CoverCard({
  title,
  subtitle,
  ariaLabel,
  coverSong,
  fallbackIcon,
  artistName,
  customCoverSongPath,
  preload = false,
  onContextMenu,
  round,
  isCurrent,
  isPlaying,
  primaryColor,
  locateKey,
  isLocateTarget = false,
  onOpen,
}: CoverCardProps) {
  const shapeClass = round ? 'rounded-full' : 'rounded-[16px]'

  return (
    <div
      className={cn('group relative rounded-[18px]', isLocateTarget && 'song-locate-pulse')}
      data-entity-key={locateKey}
      data-context-hint={onContextMenu ? 'true' : undefined}
      onContextMenu={onContextMenu}
    >
      <div className="relative">
        {/* hover 反馈只保留「封面放大」：原先右下角的圆形播放 FAB 会盖住封面一角，
            显得突兀；想播放整张专辑点进详情用「播放全部」即可 */}
        <CoverArt
          song={coverSong}
          fallbackIcon={fallbackIcon}
          artistName={artistName}
          customCoverSongPath={customCoverSongPath}
          preload={preload}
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
          <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5 h-6 pl-2 pr-2.5 rounded-full bg-[var(--scrim)] backdrop-blur-sm border border-white/10 text-[10px] font-semibold text-white pointer-events-none">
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
          className="text-[13px] font-medium text-white leading-snug line-clamp-2 break-words min-h-[36px]"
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
  /** 歌手详情：头像走歌手图并显示为圆形 */
  artistName?: string
  /** 歌手详情：自定义头像封面曲目路径 */
  customCoverSongPath?: string
  /** 歌手详情：右键头像更换封面 */
  onAvatarContextMenu?: (e: React.MouseEvent) => void
  /** 专辑详情：点击歌手名跳到对应歌手详情 */
  onArtistClick?: (artistKey: string) => void
  round?: boolean
  songs: Song[]
  stats: {
    label: string
    value: string
    /** 传入后该统计胶囊变为可点击入口 */
    onClick?: () => void
    ariaLabel?: string
    title?: string
  }[]
  currentSongPath: string | null
  likedPaths: Set<string>
  hiddenPaths: Set<string>
  onBack: () => void
  /** 刷新当前专辑 / 歌手的曲目信息与封面 */
  onRefresh?: () => void
  isRefreshing?: boolean
  onToggleLike: (path: string) => void
  onToggleHidden: (path: string) => void
  onBatchLike: (paths: string[], liked: boolean) => void
  onBatchHide: (paths: string[], hidden: boolean) => void
  source: 'album' | 'artist'
  sourceKey: string
  emptyTitle: string
  /** 搜索词变化时通知外层，让左侧二级菜单同步过滤（可搜到其他歌手 / 专辑） */
  onSearchQueryChange?: (query: string) => void
  /** 「正在播放」按钮点击：默认定位本详情曲目；外层传入后可按当前播放实体切换二级菜单 */
  onLocateCurrentClick?: () => void
  /** 跨视图跳转后延迟定位当前歌曲（等详情与列表挂载完成后执行） */
  locateRequest?: { seq: number; path: string } | null
  onLocateHandled?: (seq: number) => void
}

/** 专辑详情与歌手详情共用的版式：信息头 + 曲目列表 */
function EntityDetail({
  eyebrow,
  title,
  subtitle,
  coverSong,
  fallbackIcon,
  artistName,
  customCoverSongPath,
  onAvatarContextMenu,
  onArtistClick,
  round = false,
  songs,
  stats,
  currentSongPath,
  likedPaths,
  hiddenPaths,
  onBack,
  onRefresh,
  isRefreshing = false,
  onToggleLike,
  onToggleHidden,
  onBatchLike,
  onBatchHide,
  source,
  sourceKey,
  emptyTitle,
  onSearchQueryChange,
  onLocateCurrentClick,
  locateRequest,
  onLocateHandled,
}: DetailProps) {
  const primaryColor = useThemeStore(selectPrimaryColor)
  const playSong = usePlayerStore((s) => s.playSong)
  const playMode = usePlayerSettingsStore((s) => s.settings.playMode)
  const searchSurfaceVars = usePlayerBarSurfaceVars()
  const openAddToPlaylist = usePlaylistDialogStore((s) => s.openAdd)
  const { listRef, locateCurrent } = useLocateCurrentSong(
    eyebrow === '专辑' ? '当前播放的歌曲不在该专辑中' : '当前播放的歌曲不在该歌手名下'
  )

  // 跨视图右键「正在播放」跳转：详情挂载且列表渲染完成后执行定位
  useEffect(() => {
    if (!locateRequest) return
    locateCurrent()
    onLocateHandled?.(locateRequest.seq)
  }, [locateRequest, locateCurrent, onLocateHandled])

  const [searchInput, setSearchInput] = usePersistedSearch(`entity-search:${source}:${sourceKey}`)
  const searchQuery = useDebouncedValue(searchInput, 300)
  const filteredSongs = useMemo(() => filterByQuery(songs, searchQuery), [songs, searchQuery])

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
  } = useSongSort(filteredSongs, likedPaths, source, undefined)

  const likedCount = useMemo(
    () => songs.filter((song) => likedPaths.has(song.path)).length,
    [songs, likedPaths]
  )

  const handlePlay = useCallback(
    (song: Song) => {
      void playSong(song, sortedItems, source, sourceKey)
    },
    [playSong, sortedItems, source, sourceKey]
  )

  const handlePlayAll = useCallback(() => {
    const startSong = pickPlayAllStartSong(sortedItems, playMode, currentSongPath)
    if (startSong) void playSong(startSong, sortedItems, source, sourceKey)
  }, [playSong, sortedItems, playMode, currentSongPath, source, sourceKey])

  const coverShapeClass = round ? 'rounded-full' : 'rounded-[24px]'

  return (
    <div className="h-full flex flex-col select-none">
      {/* 顶栏：返回 + 面包屑。px-6 与下方信息头一致，-ml-2 让箭头视觉上贴齐内容左边缘 */}
      <div
        className="view-subheader window-controls-safe px-6 pt-4 pb-2 flex items-center gap-1.5 flex-shrink-0"
        data-drag-region
      >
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
        <div className="ml-auto flex items-center gap-2 min-w-0">
          {/* 与其他视图标题栏一致：非紧凑「正在播放」按钮放在搜索框左侧，刷新在搜索框左侧 */}
          <NowPlayingButton onClick={onLocateCurrentClick ?? locateCurrent} />
          {onRefresh && (
            <Tooltip label="刷新" side="bottom">
              <button
                type="button"
                onClick={onRefresh}
                disabled={isRefreshing}
                className="m3-state gravity-press w-10 h-10 rounded-full flex items-center justify-center text-zinc-400 hover:text-white"
                aria-label="刷新"
              >
                <RefreshCw size={18} className={cn(isRefreshing && 'animate-spin')} />
              </button>
            </Tooltip>
          )}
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
              aria-label={`在${eyebrow}内搜索歌曲`}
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

      {/* 信息头 */}
      <div className="px-6 pb-5 flex items-end gap-5 sm:gap-6 flex-shrink-0">
        <Tooltip
          label={eyebrow === '专辑' ? '点击封面随机播放整张专辑' : '点击封面随机播放全部歌曲'}
          side="bottom"
          align="left"
        >
          <button
            type="button"
            onClick={handlePlayAll}
            disabled={sortedItems.length === 0}
            aria-label={`播放${eyebrow} ${title}（封面）`}
            onContextMenu={onAvatarContextMenu}
            data-context-hint={onAvatarContextMenu ? 'true' : undefined}
            className={cn(
              'group relative flex-shrink-0 cursor-pointer transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)] hover:scale-[1.02] active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 disabled:cursor-default disabled:hover:scale-100',
              coverShapeClass
            )}
          >
            <CoverArt
              song={coverSong}
              fallbackIcon={fallbackIcon}
              artistName={artistName}
              customCoverSongPath={customCoverSongPath}
              eager
              className={cn(
                'w-32 h-32 sm:w-40 sm:h-40 border border-[color:var(--hairline)] shadow-[0_20px_44px_-20px_rgba(0,0,0,0.85)]',
                coverShapeClass
              )}
            />
            <span
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 transition-colors duration-300 group-hover:bg-black/30 group-focus-visible:bg-black/30 group-active:bg-black/40',
                coverShapeClass
              )}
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
            title={title}
          >
            {title}
          </h2>
          {subtitle &&
            (onArtistClick ? (
              <p className="text-[14px] text-zinc-400 mt-2 truncate">
                {parseArtists(subtitle).map((name, index) => (
                  <span key={`${name}-${index}`}>
                    {index > 0 && (
                      <span className="mx-1 text-zinc-600" aria-hidden="true">
                        /
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onArtistClick(artistKeyOfName(name))}
                      title={`查看歌手「${name}」`}
                      aria-label={`查看歌手 ${name}`}
                      className="rounded-md text-zinc-400 underline-offset-4 transition-colors duration-200 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 cursor-pointer"
                    >
                      {name}
                    </button>
                  </span>
                ))}
              </p>
            ) : (
              <p className="text-[14px] text-zinc-400 mt-2 truncate" title={subtitle}>
                {subtitle}
              </p>
            ))}
          <div className="flex flex-wrap items-center gap-2 mt-3 text-[11px] text-zinc-400">
            {stats.map((stat) => {
              const pillClass =
                'px-2.5 h-6 inline-flex items-center rounded-full bg-white/[0.06] border border-[color:var(--hairline)] tabular-nums'
              if (!stat.onClick) {
                return (
                  <span key={stat.label} className={pillClass}>
                    {stat.value}
                  </span>
                )
              }
              return (
                <button
                  key={stat.label}
                  type="button"
                  onClick={stat.onClick}
                  aria-label={stat.ariaLabel ?? stat.value}
                  title={stat.title}
                  className={cn(
                    pillClass,
                    'gap-0.5 pr-2 cursor-pointer transition-[background-color,border-color,color,transform] duration-200 hover:bg-white/[0.12] hover:border-white/20 hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50'
                  )}
                >
                  {stat.value}
                  <ChevronRight size={12} aria-hidden="true" className="-mr-0.5 opacity-70" />
                </button>
              )
            })}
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
          <div className="mt-4">
            <PlayAllButton
              onPlayAll={handlePlayAll}
              disabled={sortedItems.length === 0}
              ariaLabel={eyebrow === '专辑' ? `播放专辑 ${title}` : `播放歌手 ${title}`}
            />
          </div>
        </div>
      </div>

      {/* 曲目列表 */}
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
          onBatchAddToPlaylist={openAddToPlaylist}
          showHeader
          onTitleSort={handleTitleSort}
          onArtistSort={handleArtistSort}
          onAlbumSort={handleAlbumSort}
          onDurationSort={handleDurationSort}
          durationSort={durationSort}
          titleSort={titleSort}
          artistSort={artistSort}
          albumSort={albumSort}
          source={source}
          searchQuery={searchQuery}
          emptyIcon={<Disc3 size={22} />}
          emptyTitle={songs.length > 0 && sortedItems.length === 0 ? '没有匹配的歌曲' : emptyTitle}
          emptyDescription={songs.length > 0 && sortedItems.length === 0 ? '换个关键词试试' : ''}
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
  const [railSearchQuery, setRailSearchQuery] = useState('')
  // 专辑浏览时按歌手筛选（由歌手详情「N 张专辑」进入）；null 表示显示全部专辑
  const [artistAlbumFilterKey, setArtistAlbumFilterKey] = useState<string | null>(null)
  const [artistMenu, setArtistMenu] = useState<ArtistContextMenuState | null>(null)
  const [albumMenu, setAlbumMenu] = useState<AlbumContextMenuState | null>(null)

  const currentSong = usePlayerStore((s) => s.currentSong)
  const playSong = usePlayerStore((s) => s.playSong)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const [locatedKey, setLocatedKey] = useState<string | null>(null)
  const locateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const gridRef = useRef<VirtualCoverGridHandle>(null)
  const [locateRequest, setLocateRequest] = useState<{ seq: number; path: string } | null>(null)
  const locateRequestSeqRef = useRef(0)

  const requestLocateCurrentSong = useCallback((path: string) => {
    locateRequestSeqRef.current += 1
    setLocateRequest({ seq: locateRequestSeqRef.current, path })
  }, [])
  const handleLocateHandled = useCallback((seq: number) => {
    setLocateRequest((prev) => (prev?.seq === seq ? null : prev))
  }, [])

  useEffect(() => {
    return () => {
      if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
    }
  }, [])

  const {
    songs,
    isLoading,
    isRefreshing,
    refreshSongPaths,
    likedPaths,
    hiddenPaths,
    artistCovers,
    toggleLike,
    toggleHidden,
    batchToggleLike,
    batchToggleHidden,
  } = useLibraryStore(
    useShallow((s) => ({
      songs: s.songs,
      isLoading: s.isLoading,
      isRefreshing: s.isRefreshing,
      refreshSongPaths: s.refreshSongPaths,
      likedPaths: s.likedPaths,
      hiddenPaths: s.hiddenPaths,
      artistCovers: s.artistCovers,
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

  // 专辑 / 歌手列表刷新：刷新当前浏览模式下所有可见歌曲的标签、封面（专辑图）与歌词
  const handleRefreshList = useCallback(() => {
    const paths = visibleSongs.map((song) => song.path)
    void refreshSongPaths(
      paths,
      mode === 'artists' ? { zh: '「歌手」', en: 'Artists' } : { zh: '「专辑」', en: 'Albums' }
    )
  }, [visibleSongs, mode, refreshSongPaths])

  const albums = useMemo(() => groupSongsByAlbum(visibleSongs), [visibleSongs])
  const artists = useMemo(() => groupSongsByArtist(visibleSongs), [visibleSongs])

  const albumCandidates = useMemo(() => {
    if (!artistAlbumFilterKey) return albums
    return albums.filter((album) => albumBelongsToArtist(album, artistAlbumFilterKey))
  }, [albums, artistAlbumFilterKey])

  const sortedAlbums = useMemo(
    () => sortAlbums(filterAlbums(albumCandidates, albumSearchQuery), albumSort),
    [albumCandidates, albumSearchQuery, albumSort]
  )
  const sortedArtists = useMemo(
    () => sortArtists(filterArtists(artists, artistSearchQuery), artistSort),
    [artists, artistSearchQuery, artistSort]
  )
  // 二级菜单不受列表搜索词影响（搜索「周」后菜单仍可切到其他歌手 / 专辑）；
  // 专辑菜单保留「按歌手筛选」上下文，进入某歌手专辑列表时只列该歌手的专辑。
  const railAlbums = useMemo(
    () => sortAlbums(albumCandidates, albumSort),
    [albumCandidates, albumSort]
  )
  const railArtists = useMemo(() => sortArtists(artists, artistSort), [artists, artistSort])

  const selectedAlbum = selectedAlbumKey
    ? (albums.find((album) => album.key === selectedAlbumKey) ?? null)
    : null
  const selectedArtist = selectedArtistKey
    ? (artists.find((artist) => artist.key === selectedArtistKey) ?? null)
    : null
  const albumFilterArtist = artistAlbumFilterKey
    ? (artists.find((artist) => artist.key === artistAlbumFilterKey) ?? null)
    : null

  // 自定义歌手头像封面：仅当映射的歌曲仍在当前歌手名下时生效，否则回退默认头像
  const customCoverSongOf = useCallback(
    (artist: Artist): string | undefined => {
      const path = artistCovers[artist.key]
      if (!path) return undefined
      return artist.songs.some((song) => song.path === path) ? path : undefined
    },
    [artistCovers]
  )
  const selectedArtistCoverSongPath = selectedArtist ? customCoverSongOf(selectedArtist) : undefined
  // 稳定 renderCover 引用，配合 memo 化的 RailAlbumCover / RailArtistCover，选中切换时不重渲染未变化行
  const renderAlbumRailCover = useCallback(
    (album: Album, active: boolean) => <RailAlbumCover album={album} active={active} />,
    []
  )
  const renderArtistRailCover = useCallback(
    (artist: Artist, active: boolean) => (
      <RailArtistCover
        artist={artist}
        customCoverSongPath={customCoverSongOf(artist)}
        active={active}
      />
    ),
    [customCoverSongOf]
  )

  const closeArtistMenu = useCallback(() => setArtistMenu(null), [])
  const openArtistMenu = useCallback((artist: Artist, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setAlbumMenu(null)
    setArtistMenu({ artist, x: e.clientX, y: e.clientY })
  }, [])
  const closeAlbumMenu = useCallback(() => setAlbumMenu(null), [])
  const openAlbumMenu = useCallback((album: Album, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setArtistMenu(null)
    setAlbumMenu({ album, x: e.clientX, y: e.clientY })
  }, [])
  const handleChooseArtistCover = useCallback((artist: Artist) => {
    useArtistCoverDialogStore.getState().open(artist)
  }, [])

  // 歌手 / 专辑右键的批量动作：本质就是对这一组歌曲逐首执行与单曲相同的逻辑
  // （隐藏新添歌曲不会被自动隐藏，恢复也从隐藏页逐首恢复）
  const handlePlayEntitySongs = useCallback(
    (songs: Song[], source: 'album' | 'artist', sourceKey: string) => {
      if (songs.length === 0) return
      void playSong(songs[0], songs, source, sourceKey)
    },
    [playSong]
  )
  const handleAddSongsToQueue = useCallback((songs: Song[]) => {
    if (songs.length === 0) return
    usePlayQueueStore.getState().addBatchToQueue(songs)
    toast.success(`已添加 ${songs.length} 首到播放队列`)
  }, [])
  const handleAddSongsToPlaylist = useCallback((songs: Song[], anchor?: AnchorRect) => {
    if (songs.length === 0) return
    usePlaylistDialogStore.getState().openAdd(
      songs.map((song) => song.path),
      anchor
    )
  }, [])
  const handleHideSongs = useCallback(
    (songs: Song[]) => {
      if (songs.length === 0) return
      void batchToggleHidden(
        songs.map((song) => song.path),
        true
      )
    },
    [batchToggleHidden]
  )

  const artistContextMenuNode = (
    <ArtistContextMenu
      menu={artistMenu}
      onClose={closeArtistMenu}
      onPlayAll={(artist) => handlePlayEntitySongs(artist.songs, 'artist', artist.key)}
      onAddToQueue={(artist) => handleAddSongsToQueue(artist.songs)}
      onAddToPlaylist={(artist, anchor) => handleAddSongsToPlaylist(artist.songs, anchor)}
      onChooseCover={handleChooseArtistCover}
      onHide={(artist) => handleHideSongs(artist.songs)}
    />
  )
  const albumContextMenuNode = (
    <AlbumContextMenu
      menu={albumMenu}
      onClose={closeAlbumMenu}
      onPlayAll={(album) => handlePlayEntitySongs(album.songs, 'album', album.key)}
      onAddToQueue={(album) => handleAddSongsToQueue(album.songs)}
      onAddToPlaylist={(album, anchor) => handleAddSongsToPlaylist(album.songs, anchor)}
      onHide={(album) => handleHideSongs(album.songs)}
    />
  )

  const currentAlbumKey = useMemo(() => {
    if (!currentSong) return null
    // 合作曲缺少 album_artist 时，以实际聚合结果为准，避免「正在播放」高亮不到所属专辑
    const grouped = albums.find((album) =>
      album.songs.some((song) => song.path === currentSong.path)
    )
    return grouped?.key ?? albumKeyOfSong(currentSong)
  }, [currentSong, albums])
  // 合唱歌曲会同时点亮每一位参与歌手的卡片
  const currentArtistKeys = useMemo(
    () => (currentSong ? artistKeysOfSong(currentSong) : []),
    [currentSong]
  )
  const currentAlbumKeys = useMemo(
    () => (currentAlbumKey ? [currentAlbumKey] : []),
    [currentAlbumKey]
  )

  const handleModeChange = useCallback((next: BrowseMode) => {
    // 手动切换浏览方式或由跨视图导航进入时，清除上一次的歌手专辑筛选
    setArtistAlbumFilterKey(null)
    setArtistMenu(null)
    setAlbumMenu(null)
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
      if (entityNavRequest.locateCurrent) {
        const playing = usePlayerStore.getState().currentSong
        if (playing) requestLocateCurrentSong(playing.path)
      }
    } else if (entityNavRequest.type === 'artist') {
      setSelectedAlbumKey(null)
      setSelectedArtistKey(entityNavRequest.key)
      handleModeChange('artists')
      if (entityNavRequest.locateCurrent) {
        const playing = usePlayerStore.getState().currentSong
        if (playing) requestLocateCurrentSong(playing.path)
      }
    } else if (entityNavRequest.type === 'browse') {
      setSelectedAlbumKey(null)
      setSelectedArtistKey(null)
      handleModeChange(entityNavRequest.mode)
    } else {
      return
    }
    consumeEntityNav()
  }, [entityNavRequest, consumeEntityNav, handleModeChange, requestLocateCurrentSong])

  // 条目因隐藏/扫描变化消失时回到网格
  useEffect(() => {
    if (selectedAlbumKey && !selectedAlbum) setSelectedAlbumKey(null)
  }, [selectedAlbumKey, selectedAlbum])

  useEffect(() => {
    if (selectedArtistKey && !selectedArtist) setSelectedArtistKey(null)
  }, [selectedArtistKey, selectedArtist])

  // 歌手因隐藏 / 扫描变化消失时清除对应筛选
  useEffect(() => {
    if (artistAlbumFilterKey && !albumFilterArtist) setArtistAlbumFilterKey(null)
  }, [artistAlbumFilterKey, albumFilterArtist])

  // 详情页 Esc 返回网格：走 Esc 分层栈，浮层 / 多选激活时自动让出优先级
  const hasDetail = Boolean(selectedAlbum || selectedArtist)
  const handleCloseDetail = useCallback(() => {
    setSelectedAlbumKey(null)
    setSelectedArtistKey(null)
    setLocateRequest(null)
  }, [])
  useEscapeLayer(hasDetail, handleCloseDetail)

  // Alt+← / 鼠标侧键：先把专辑 / 歌手详情关掉，再走视图返回历史
  useEffect(() => {
    const onBack = (e: Event) => {
      if (!selectedAlbumKey && !selectedArtistKey) return
      e.preventDefault()
      handleCloseDetail()
    }
    window.addEventListener(NAV_BACK_EVENT, onBack)
    return () => window.removeEventListener(NAV_BACK_EVENT, onBack)
  }, [selectedAlbumKey, selectedArtistKey, handleCloseDetail])

  /** 网格视图中滚动到当前播放歌曲对应的歌手 / 专辑卡片并短暂高亮 */
  const scrollToGridEntity = useCallback((key: string) => {
    const found = gridRef.current?.scrollToKey(key, { align: 'center', behavior: 'smooth' })
    if (!found) return false
    setLocatedKey(key)
    if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
    locateTimerRef.current = setTimeout(() => setLocatedKey(null), 1600)
    return true
  }, [])

  const handleLocateCurrent = useCallback(() => {
    if (!currentSong) {
      toast('当前没有正在播放的歌曲')
      return
    }
    if (mode === 'artists') {
      const visibleKeys = new Set(sortedArtists.map((artist) => artist.key))
      const target = currentArtistKeys.find((key) => visibleKeys.has(key))
      if (!target) {
        toast('正在播放的歌曲所属歌手不在当前列表中')
        return
      }
      scrollToGridEntity(target)
      return
    }
    const visibleKeys = new Set(sortedAlbums.map((album) => album.key))
    if (!currentAlbumKey || !visibleKeys.has(currentAlbumKey)) {
      toast('正在播放的歌曲所属专辑不在当前列表中')
      return
    }
    scrollToGridEntity(currentAlbumKey)
  }, [
    currentSong,
    mode,
    sortedArtists,
    currentArtistKeys,
    sortedAlbums,
    currentAlbumKey,
    scrollToGridEntity,
  ])

  // Agent 的 locate 命令：网格视图自行定位；进入专辑 / 歌手详情后由详情页的同名 hook 接管
  useEffect(() => {
    if (selectedAlbumKey || selectedArtistKey) return
    const onLocate = () => handleLocateCurrent()
    window.addEventListener(LOCATE_CURRENT_EVENT, onLocate)
    return () => window.removeEventListener(LOCATE_CURRENT_EVENT, onLocate)
  }, [selectedAlbumKey, selectedArtistKey, handleLocateCurrent])

  const handleOpenAlbum = useCallback((album: Album) => {
    setLocateRequest(null)
    setSelectedAlbumKey(album.key)
  }, [])

  const handleOpenArtist = useCallback((artist: Artist) => {
    setLocateRequest(null)
    setSelectedArtistKey(artist.key)
  }, [])

  const handleSelectRailAlbum = useCallback((album: Album) => {
    setArtistMenu(null)
    setLocateRequest(null)
    setSelectedArtistKey(null)
    setSelectedAlbumKey(album.key)
  }, [])

  const handleSelectRailArtist = useCallback((artist: Artist) => {
    setArtistMenu(null)
    setLocateRequest(null)
    setSelectedAlbumKey(null)
    setSelectedArtistKey(artist.key)
  }, [])

  // 专辑详情点击歌手名：直接打开该歌手详情，并把浏览方式切到歌手
  const handleOpenArtistByKey = useCallback((artistKey: string) => {
    setArtistAlbumFilterKey(null)
    setSelectedAlbumKey(null)
    setSelectedArtistKey(artistKey)
    setMode('artists')
  }, [])

  // 歌手详情「N 张专辑」：像点击专辑 / 歌手切换一样进入专辑网格，并筛选出该歌手的专辑
  const handleOpenArtistAlbums = useCallback(
    (artist: Artist) => {
      setSelectedAlbumKey(null)
      setSelectedArtistKey(null)
      setArtistAlbumFilterKey(artist.key)
      setAlbumSearchInput('')
      setMode('albums')
    },
    [setAlbumSearchInput]
  )

  /** 详情页左键「正在播放」：若当前歌曲属于二级菜单里的另一实体，先切过去再框住当前歌曲 */
  const handleLocateAlbumCurrent = useCallback(() => {
    if (!currentSong) {
      toast('当前没有正在播放的歌曲')
      return
    }
    const containsCurrent = (album: Album) =>
      album.songs.some((song) => song.path === currentSong.path)
    const target =
      selectedAlbum && containsCurrent(selectedAlbum)
        ? selectedAlbum
        : railAlbums.find((album) => containsCurrent(album))
    if (!target) {
      toast('正在播放的歌曲所属专辑不在当前列表中')
      return
    }
    if (!selectedAlbum || target.key !== selectedAlbum.key) {
      setSelectedArtistKey(null)
      setSelectedAlbumKey(target.key)
    }
    requestLocateCurrentSong(currentSong.path)
  }, [currentSong, selectedAlbum, railAlbums, requestLocateCurrentSong])

  const handleLocateArtistCurrent = useCallback(() => {
    if (!currentSong) {
      toast('当前没有正在播放的歌曲')
      return
    }
    const target =
      selectedArtist && songBelongsToArtist(currentSong, selectedArtist.key)
        ? selectedArtist
        : railArtists.find((artist) => songBelongsToArtist(currentSong, artist.key))
    if (!target) {
      toast('正在播放的歌曲所属歌手不在当前列表中')
      return
    }
    if (!selectedArtist || target.key !== selectedArtist.key) {
      setSelectedAlbumKey(null)
      setSelectedArtistKey(target.key)
    }
    requestLocateCurrentSong(currentSong.path)
  }, [currentSong, selectedArtist, railArtists, requestLocateCurrentSong])

  if (selectedAlbum) {
    return (
      <div className="h-full flex min-h-0">
        <EntityRail
          items={railAlbums}
          selectedKey={selectedAlbum.key}
          getKey={railAlbumKey}
          getLabel={railAlbumLabel}
          query={railSearchQuery}
          playingKeys={currentAlbumKeys}
          onSelect={handleSelectRailAlbum}
          renderCover={renderAlbumRailCover}
          ariaLabel="专辑二级菜单"
          switchLabel="专辑"
        />
        <div className="view-enter flex-1 min-w-0 h-full">
          <EntityDetail
            key={`album:${selectedAlbum.key}`}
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
            onArtistClick={handleOpenArtistByKey}
            onBack={() => setSelectedAlbumKey(null)}
            onRefresh={() =>
              void refreshSongPaths(
                selectedAlbum.songs.map((song) => song.path),
                { zh: `专辑「${selectedAlbum.name}」`, en: `Album ${selectedAlbum.name}` }
              )
            }
            isRefreshing={isRefreshing}
            onToggleLike={toggleLike}
            onToggleHidden={toggleHidden}
            onBatchLike={batchToggleLike}
            onBatchHide={batchToggleHidden}
            source="album"
            sourceKey={selectedAlbum.key}
            emptyTitle="专辑暂无歌曲"
            onSearchQueryChange={setRailSearchQuery}
            onLocateCurrentClick={handleLocateAlbumCurrent}
            locateRequest={locateRequest}
            onLocateHandled={handleLocateHandled}
          />
        </div>
      </div>
    )
  }

  if (selectedArtist) {
    return (
      <>
        <div className="h-full flex min-h-0">
          <EntityRail
            items={railArtists}
            selectedKey={selectedArtist.key}
            getKey={railArtistKey}
            getLabel={railArtistLabel}
            query={railSearchQuery}
            playingKeys={currentArtistKeys}
            onSelect={handleSelectRailArtist}
            renderCover={renderArtistRailCover}
            ariaLabel="歌手二级菜单"
            switchLabel="歌手"
          />
          <div className="view-enter flex-1 min-w-0 h-full">
            <EntityDetail
              key={`artist:${selectedArtist.key}`}
              eyebrow="歌手"
              title={selectedArtist.name}
              coverSong={selectedArtist.coverSong}
              fallbackIcon={ARTIST_FALLBACK_ICON}
              artistName={selectedArtist.name}
              customCoverSongPath={selectedArtistCoverSongPath}
              onAvatarContextMenu={(e) => openArtistMenu(selectedArtist, e)}
              round
              songs={selectedArtist.songs}
              stats={[
                { label: 'count', value: `${selectedArtist.songs.length} 首` },
                {
                  label: 'albums',
                  value: `${selectedArtist.albumCount} 张专辑`,
                  onClick: () => handleOpenArtistAlbums(selectedArtist),
                  ariaLabel: `查看歌手 ${selectedArtist.name} 的 ${selectedArtist.albumCount} 张专辑`,
                  title: `在专辑页查看 ${selectedArtist.name} 的专辑`,
                },
                { label: 'duration', value: `共 ${formatDuration(selectedArtist.totalDuration)}` },
              ]}
              currentSongPath={currentSong?.path ?? null}
              likedPaths={likedPaths}
              hiddenPaths={hiddenPaths}
              onBack={() => setSelectedArtistKey(null)}
              onRefresh={() =>
                void refreshSongPaths(
                  selectedArtist.songs.map((song) => song.path),
                  { zh: `歌手「${selectedArtist.name}」`, en: `Artist ${selectedArtist.name}` }
                )
              }
              isRefreshing={isRefreshing}
              onToggleLike={toggleLike}
              onToggleHidden={toggleHidden}
              onBatchLike={batchToggleLike}
              onBatchHide={batchToggleHidden}
              source="artist"
              sourceKey={selectedArtist.key}
              emptyTitle="该歌手暂无歌曲"
              onSearchQueryChange={setRailSearchQuery}
              onLocateCurrentClick={handleLocateArtistCurrent}
              locateRequest={locateRequest}
              onLocateHandled={handleLocateHandled}
            />
          </div>
        </div>
        {artistContextMenuNode}
      </>
    )
  }

  const isArtists = mode === 'artists'

  return (
    <>
      <div className="h-full flex flex-col select-none">
        <ViewHeader
          title={isArtists ? '歌手' : '专辑'}
          count={isArtists ? sortedArtists.length : sortedAlbums.length}
          countUnit={isArtists ? '位' : '张'}
          searchValue={isArtists ? artistSearchInput : albumSearchInput}
          onSearchChange={isArtists ? setArtistSearchInput : setAlbumSearchInput}
          onRefresh={handleRefreshList}
          isLoading={isLoading || isRefreshing}
          searchPlaceholder={isArtists ? '搜索歌手...' : '搜索专辑、歌手...'}
          searchAriaLabel={isArtists ? '搜索歌手' : '搜索专辑或歌手'}
          onLocateCurrent={handleLocateCurrent}
          locateTooltip={isArtists ? '定位到正在播放的歌手' : '定位到正在播放的专辑'}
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

        {!isArtists && albumFilterArtist && (
          <div className="px-6 pt-2 pb-1 flex items-center flex-shrink-0">
            <span
              className="inline-flex items-center gap-0.5 h-[26px] pl-2.5 pr-1 rounded-full text-[11px] font-medium leading-none"
              style={{ backgroundColor: 'var(--primary-container)', color: primaryColor }}
            >
              <span>歌手：{albumFilterArtist.name}</span>
              <button
                type="button"
                onClick={() => setArtistAlbumFilterKey(null)}
                aria-label="清除歌手筛选"
                title="清除歌手筛选"
                className="m3-state w-5 h-5 rounded-full inline-flex items-center justify-center hover:bg-black/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
              >
                <X size={11} />
              </button>
            </span>
          </div>
        )}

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
            <VirtualCoverGrid
              key="artists"
              ref={gridRef}
              items={sortedArtists}
              itemKey={(artist) => artist.key}
              ariaLabel="歌手列表"
              renderItem={(artist, _index, preload) => (
                <CoverCard
                  locateKey={artist.key}
                  isLocateTarget={locatedKey === artist.key}
                  title={artist.name}
                  subtitle={`${artist.songs.length} 首 · ${artist.albumCount} 张专辑`}
                  ariaLabel={`查看歌手 ${artist.name} 的全部歌曲`}
                  coverSong={artist.coverSong}
                  fallbackIcon={ARTIST_FALLBACK_ICON}
                  artistName={artist.name}
                  customCoverSongPath={customCoverSongOf(artist)}
                  preload={preload}
                  onContextMenu={(e) => openArtistMenu(artist, e)}
                  round
                  isCurrent={currentArtistKeys.includes(artist.key)}
                  isPlaying={isPlaying}
                  primaryColor={primaryColor}
                  onOpen={() => handleOpenArtist(artist)}
                />
              )}
            />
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
          <VirtualCoverGrid
            key="albums"
            ref={gridRef}
            items={sortedAlbums}
            itemKey={(album) => album.key}
            ariaLabel="专辑列表"
            renderItem={(album, _index, preload) => (
              <CoverCard
                locateKey={album.key}
                isLocateTarget={locatedKey === album.key}
                title={album.name}
                subtitle={`${album.artist} · ${album.songs.length} 首`}
                ariaLabel={`查看专辑 ${album.name}（${album.artist}）`}
                coverSong={album.coverSong}
                fallbackIcon={ALBUM_FALLBACK_ICON}
                preload={preload}
                onContextMenu={(e) => openAlbumMenu(album, e)}
                round={false}
                isCurrent={album.key === currentAlbumKey}
                isPlaying={isPlaying}
                primaryColor={primaryColor}
                onOpen={() => handleOpenAlbum(album)}
              />
            )}
          />
        )}
      </div>
      {artistContextMenuNode}
      {albumContextMenuNode}
    </>
  )
}
