import { useCallback, useEffect, useMemo } from 'react'
import { ChevronLeft, ChevronRight, Disc3, Play, RefreshCw, Search, X } from 'lucide-react'
import { PRIMARY_COLOR_CSS_VAR, getOnPrimary } from '../../config/themes'
import { usePlayerStore } from '../../stores/playerStore'
import { usePlayerSettingsStore } from '../../stores/playQueueStore'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import { useDebouncedValue, usePersistedSearch, useSongSort } from '../../hooks'
import { useLocateCurrentSong } from '../../hooks/useLocateCurrentSong'
import { usePressFlash } from '../../hooks/usePressFlash'
import { usePlayerBarSurfaceVars } from '../../hooks/usePlayerBarSurface'
import { cn } from '../../utils/cn'
import { pickPlayAllStartSong } from '../../utils/playAll'
import { searchByQuery } from '../../utils/searchService'
import { artistKeyOfName, parseArtists } from '../../utils/artists'
import SongList from '../SongList'
import Tooltip from '../Tooltip'
import NowPlayingButton from '../NowPlayingButton'
import PlayAllButton from '../PlayAllButton'
import { CoverArt } from './AlbumCovers'
import type { Song } from '../../types'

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
  const primaryColor = PRIMARY_COLOR_CSS_VAR
  const { flashClass, flashStyle, trigger } = usePressFlash()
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
  const filteredSongs = useMemo(() => searchByQuery(songs, searchQuery), [songs, searchQuery])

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
              aria-description="支持中文、拼音全拼或首字母搜索"
              className={cn(
                'pl-9 h-9 rounded-full text-[12px] w-44 sm:w-56 bg-[var(--surface-2)] text-white placeholder-zinc-600 border border-[color:var(--hairline)] focus:outline-none focus:bg-[var(--surface-3)] transition-[border-color] duration-200',
                searchInput ? 'pr-8' : 'pr-3'
              )}
            />
            {searchInput && (
              <Tooltip label="清空搜索" side="bottom" className="contents">
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => setSearchInput('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-500 hover:text-white"
                >
                  <X size={12} />
                </button>
              </Tooltip>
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
            onClick={() => {
              trigger('cover-play')
              handlePlayAll()
            }}
            disabled={sortedItems.length === 0}
            aria-label={`播放${eyebrow} ${title}（封面）`}
            onContextMenu={onAvatarContextMenu}
            data-context-hint={onAvatarContextMenu ? 'true' : undefined}
            className={cn(
              'play-cover-trigger group relative flex-shrink-0 cursor-pointer transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)] hover:scale-[1.035] active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 disabled:cursor-default disabled:hover:scale-100',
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
                className={cn(
                  'play-cover-orb flex h-12 w-12 translate-y-1 scale-75 items-center justify-center rounded-full opacity-0 shadow-[0_10px_26px_-8px_rgba(0,0,0,0.65)] transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)] group-hover:translate-y-0 group-hover:scale-[1.04] group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:scale-[1.04] group-focus-visible:opacity-100 group-active:scale-[0.88]',
                  flashClass('cover-play')
                )}
                style={{
                  backgroundColor: primaryColor,
                  color: getOnPrimary(primaryColor),
                  ...flashStyle,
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
                    <Tooltip label={`查看歌手 ${name}`} side="top" className="contents">
                      <button
                        type="button"
                        onClick={() => onArtistClick(artistKeyOfName(name))}
                        aria-label={`查看歌手 ${name}`}
                        className="rounded-md text-zinc-400 underline-offset-4 transition-colors duration-200 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 cursor-pointer"
                      >
                        {name}
                      </button>
                    </Tooltip>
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
                <Tooltip
                  key={stat.label}
                  label={stat.title ?? stat.ariaLabel ?? stat.value}
                  side="top"
                  className="contents"
                >
                  <button
                    type="button"
                    onClick={stat.onClick}
                    aria-label={stat.ariaLabel ?? stat.value}
                    className={cn(
                      pillClass,
                      'gap-0.5 pr-2 cursor-pointer transition-[background-color,border-color,color,transform] duration-200 hover:bg-white/[0.12] hover:border-white/20 hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50'
                    )}
                  >
                    {stat.value}
                    <ChevronRight size={12} aria-hidden="true" className="-mr-0.5 opacity-70" />
                  </button>
                </Tooltip>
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

export default EntityDetail
export type { DetailProps }
