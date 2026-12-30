import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useEffect,
  useLayoutEffect,
  useState,
} from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { toast } from 'sonner'
import type { Song } from '../types'
import type { QueueSource } from '../stores/playQueueStore'
import type {
  TitleSortType,
  ArtistSortType,
  AlbumSortType,
  PlayCountSortType,
  DurationSortType,
} from '../hooks'
import { APP_CONFIG } from '../config'
import type { SongListColumnConfig } from './songListColumns'
import { SongListSkeleton } from './songList/SongListParts'
import { SongListHeader } from './songList/SongListHeader'
import { SongListToolbar } from './songList/SongListToolbar'
import OneShotEntranceDiv from './OneShotEntranceDiv'
import SongItem from './SongItem'
import { usePlayQueueStore } from '../stores/playQueueStore'
import { useUiStore } from '../stores/uiStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { useSongMenuStore } from '../stores/songMenuStore'
import { anchorFromElement, type AnchorRect } from '../utils/anchor'
import { useSongListSelection } from '../hooks/useSongListSelection'
import { useSongListKeyboard } from '../hooks/useSongListKeyboard'
import { useSongListScrollbar } from '../hooks/useSongListScrollbar'
import { useSongListCoverPrefetch } from '../hooks/useSongListCoverPrefetch'
import { useSongListScroll } from '../hooks/useSongListScroll'
import { useOverlayPresence } from '../hooks/useOverlayPresence'
import { useSkeletonCrossfade } from '../hooks/useSkeletonCrossfade'
import { useViewActive } from '../app/viewActivity'
import { prefersReducedMotionNow } from '../utils/accessibilityPreferences'
import { cn } from '../utils/cn'

/** 列表项退场保留时长：覆盖 CSS 170ms 退场动画，兜底清理计时器 */
const SONG_ROW_REMOVAL_MS = 220
const SONG_ROW_FLIP_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const NOOP = () => {}

function shouldReduceSongListMotion(): boolean {
  if (
    typeof document !== 'undefined' &&
    document.documentElement.classList.contains('low-performance')
  ) {
    return true
  }
  return prefersReducedMotionNow()
}

interface SongRowSnapshot {
  song: Song
  index: number
  start: number
  isCurrent: boolean
  isLiked: boolean
  isHidden: boolean
  playCount?: number
}

interface LeavingSongRow extends SongRowSnapshot {
  id: string
}

export interface SongListHandle {
  /** 滚动到指定路径的歌曲（居中显示）并短暂高亮；不存在时返回 false */
  scrollToPath: (
    path: string,
    options?: { align?: 'start' | 'center' | 'end' | 'auto'; pulse?: boolean }
  ) => boolean
  scrollToIndex: (
    index: number,
    options?: { align?: 'start' | 'center' | 'end' | 'auto'; pulse?: boolean }
  ) => boolean
}

interface SongListProps {
  songs: Song[]
  currentSongPath: string | null
  likedPaths: Set<string>
  hiddenPaths: Set<string>
  onPlay: (song: Song, queue: Song[], source: QueueSource) => void
  onToggleLike: (path: string) => void
  onToggleHidden: (path: string) => void
  onBatchLike?: (paths: string[], liked: boolean) => void
  onBatchHide?: (paths: string[], hidden: boolean) => void
  /** 批量将选中歌曲加入歌单（由外层的歌单选择浮层处理，锚定在触发按钮上） */
  onBatchAddToPlaylist?: (paths: string[], anchor?: AnchorRect) => void
  /** 歌单详情：显示每行「从歌单移除」按钮列 */
  showRemoveFromPlaylist?: boolean
  onRemoveFromPlaylist?: (path: string) => void
  onBatchRemoveFromPlaylist?: (paths: string[]) => void
  showLikeButton?: boolean
  showHiddenButton?: boolean
  /** 是否显示每行「加入歌单」操作列（隐藏页只支持批量加入，不显示空列） */
  showAddToPlaylist?: boolean
  /** 显示播放次数列（仅本地音乐传入） */
  playCounts?: Map<string, number>
  showPlayCount?: boolean
  isLoading?: boolean
  emptyIcon?: React.ReactNode
  emptyTitle?: string
  emptyDescription?: string
  source?: QueueSource
  showHeader?: boolean
  onTitleSort?: () => void
  onArtistSort?: () => void
  onAlbumSort?: () => void
  onPlayCountSort?: () => void
  onDurationSort?: () => void
  titleSort?: TitleSortType
  artistSort?: ArtistSortType
  albumSort?: AlbumSortType
  playCountSort?: PlayCountSortType
  durationSort?: DurationSortType
  /** 搜索词：用于高亮歌名 / 歌手 / 专辑中的命中片段 */
  searchQuery?: string
  /** 隐藏页：右键菜单只保留「恢复」 */
  restoreOnlyContextMenu?: boolean
}

const SongList = forwardRef<SongListHandle, SongListProps>(function SongList(
  {
    songs,
    currentSongPath,
    likedPaths,
    hiddenPaths,
    onPlay,
    onToggleLike,
    onToggleHidden,
    onBatchLike,
    onBatchHide,
    onBatchAddToPlaylist,
    showRemoveFromPlaylist = false,
    onRemoveFromPlaylist,
    onBatchRemoveFromPlaylist,
    showLikeButton = true,
    showHiddenButton = true,
    showAddToPlaylist = true,
    playCounts,
    showPlayCount = false,
    isLoading = false,
    emptyIcon,
    emptyTitle = '暂无歌曲',
    emptyDescription = '',
    source = 'local',
    showHeader = true,
    onTitleSort,
    onArtistSort,
    onAlbumSort,
    onPlayCountSort,
    onDurationSort,
    titleSort = 'default',
    artistSort = 'default',
    albumSort = 'default',
    playCountSort = 'default',
    durationSort = 'default',
    searchQuery = '',
    restoreOnlyContextMenu = false,
  }: SongListProps,
  ref
) {
  // 滚动容器：必须是真正产生滚动的内层 flex-1 overflow-y-auto 元素。
  // 外层 overflow-hidden 只做布局裁剪、永远不滚动，绑它会让 scrollOffset 恒为 0，
  // 超出首屏 + overscan 的行滚动后全空白。
  const scrollRef = useRef<HTMLDivElement>(null)
  const songsRef = useRef(songs)
  songsRef.current = songs

  const addToQueue = usePlayQueueStore((s) => s.addBatchToQueue)
  // 行内「加入歌单」与右键菜单都走全局对话框 / 菜单 store，各视图无需逐层传参
  const openAddToPlaylist = usePlaylistDialogStore((s) => s.openAdd)
  const openSongMenu = useSongMenuStore((s) => s.open)

  // 界面缩放走 webview 原生缩放：CSS px 坐标系不变，行高保持常量即可（无需再乘 factor）
  const uiScale = useUiStore((s) => s.scale)
  const songItemHeight = APP_CONFIG.ui.songItemHeight
  const viewActive = useViewActive()

  const columnConfig = useMemo<SongListColumnConfig>(
    () => ({
      showLike: showLikeButton,
      showHide: showHiddenButton,
      showAddToPlaylist,
      showRemove: showRemoveFromPlaylist && Boolean(onRemoveFromPlaylist),
      showPlayCount,
    }),
    [
      showLikeButton,
      showHiddenButton,
      showAddToPlaylist,
      showRemoveFromPlaylist,
      onRemoveFromPlaylist,
      showPlayCount,
    ]
  )

  const virtualizer = useVirtualizer({
    count: songs.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => songItemHeight,
    overscan: APP_CONFIG.ui.virtualizerOverscan,
    // 视图常驻隐藏（display:none）期间保留缓存测量，避免 0 尺寸把虚拟行清空
    useCachedMeasurements: !viewActive,
  })

  // 缩放档位变化 / 从隐藏恢复可见时强制重新测量，避免虚拟列表沿用旧行高导致重叠/错位
  useEffect(() => {
    if (!viewActive) return
    virtualizer.measure()
  }, [viewActive, uiScale, virtualizer])

  const items = virtualizer.getVirtualItems()

  // 列表移除动效：歌曲数组变化时，把被移除的可见行保留成轻量退场浮层（同位置淡出），
  // 其余可见行用一次性 WAAPI FLIP 补间到新位置；不常驻 transition，避免拖慢虚拟滚动。
  const [leavingRows, setLeavingRows] = useState<LeavingSongRow[]>([])
  const leavingTimersRef = useRef<Map<string, number>>(new Map())
  const leavingSeqRef = useRef(0)
  const previousVisibleRef = useRef<{
    songsRef: Song[]
    pathSet: Set<string>
    byKey: Map<string, SongRowSnapshot>
  } | null>(null)

  useLayoutEffect(() => {
    const nextVisible = new Map<string, SongRowSnapshot>()
    items.forEach((virtualRow) => {
      const song = songs[virtualRow.index]
      if (!song) return
      nextVisible.set(song.path, {
        song,
        index: virtualRow.index,
        start: virtualRow.start,
        isCurrent: currentSongPath === song.path,
        isLiked: likedPaths.has(song.path),
        isHidden: hiddenPaths.has(song.path),
        playCount: columnConfig.showPlayCount ? (playCounts?.get(song.path) ?? 0) : undefined,
      })
    })

    const previous = previousVisibleRef.current
    const songsChanged = Boolean(previous && previous.songsRef !== songs)
    let removedPaths: string[] = []
    let currentPathSet: Set<string>
    if (!previous || songsChanged) {
      currentPathSet = new Set(songs.map((song) => song.path))
      if (previous) {
        removedPaths = Array.from(previous.pathSet).filter((path) => !currentPathSet.has(path))
      }
    } else {
      currentPathSet = previous.pathSet
    }

    if (
      previous &&
      songsChanged &&
      removedPaths.length > 0 &&
      viewActive &&
      songs.length > 0 &&
      !shouldReduceSongListMotion()
    ) {
      const ghosts: LeavingSongRow[] = []
      removedPaths.forEach((path) => {
        const snapshot = previous.byKey.get(path)
        if (!snapshot) return
        leavingSeqRef.current += 1
        ghosts.push({ ...snapshot, id: `${path}:${leavingSeqRef.current}` })
      })
      if (ghosts.length > 0) {
        setLeavingRows((prev) => [...prev, ...ghosts])
        ghosts.forEach((ghost) => {
          const timer = window.setTimeout(() => {
            leavingTimersRef.current.delete(ghost.id)
            setLeavingRows((prev) => prev.filter((row) => row.id !== ghost.id))
          }, SONG_ROW_REMOVAL_MS)
          leavingTimersRef.current.set(ghost.id, timer)
        })
      }

      const scroller = scrollRef.current
      if (scroller) {
        scroller.querySelectorAll<HTMLElement>('[data-song-row-key]').forEach((row) => {
          const key = row.dataset.songRowKey
          if (!key) return
          const oldStart = previous.byKey.get(key)?.start
          const newStart = nextVisible.get(key)?.start
          if (oldStart === undefined || newStart === undefined || oldStart === newStart) return
          if (typeof row.animate !== 'function') return
          const animation = row.animate(
            [
              { transform: `translateY(${oldStart}px)` },
              { transform: `translateY(${newStart}px)` },
            ],
            { duration: 180, easing: SONG_ROW_FLIP_EASE }
          )
          animation.addEventListener('finish', () => animation.cancel(), { once: true })
        })
      }
    }

    previousVisibleRef.current = {
      songsRef: songs,
      pathSet: currentPathSet,
      byKey: nextVisible,
    }
  }, [
    items,
    songs,
    viewActive,
    currentSongPath,
    likedPaths,
    hiddenPaths,
    columnConfig.showPlayCount,
    playCounts,
  ])

  useEffect(
    () => () => {
      leavingTimersRef.current.forEach((timer) => window.clearTimeout(timer))
      leavingTimersRef.current.clear()
    },
    []
  )

  const handlePlay = useCallback(
    (song: Song) => {
      onPlay(song, songsRef.current, source)
    },
    [onPlay, source]
  )

  const selection = useSongListSelection({
    songs,
    songsRef,
    scrollerRef: scrollRef,
    onPlay: handlePlay,
  })
  const {
    selectedPaths,
    selectionMode,
    activeIndex,
    selectedPathsRef,
    selectedList,
    selectedSongs,
    clearSelection,
    toggleSelectionMode,
    handleToggleSelect,
    handleItemClick,
    selectAll,
    invertSelection,
    setSelectedPaths,
  } = selection

  // 多选工具条：退出多选/清空选区后保留最后一帧内容做淡出与高度收拢，避免 DOM 瞬间抽走导致列表跳一下
  const toolbarVisible = selectionMode || selectedPaths.size > 0
  const toolbarSnapshot = useMemo(
    () => (toolbarVisible ? { selectionMode, selectedPaths, selectedList } : null),
    [toolbarVisible, selectionMode, selectedPaths, selectedList]
  )
  const toolbarPresence = useOverlayPresence(toolbarSnapshot, 170)

  const scroll = useSongListScroll({
    scrollerRef: scrollRef,
    songsRef,
    virtualizer,
    itemHeight: songItemHeight,
  })
  const { locatedPath, locatePulseSeq, scrollToIndex, scrollToPath } = scroll

  useImperativeHandle(ref, () => ({ scrollToPath, scrollToIndex }), [scrollToPath, scrollToIndex])

  const { handleListKeyDown } = useSongListKeyboard({
    songsRef,
    activeIndexRef: selection.activeIndexRef,
    setActiveIndex: selection.setActiveIndex,
    lastSelectedIndexRef: selection.lastSelectedIndexRef,
    selectedPathsRef,
    scrollerRef: scrollRef,
    virtualizer,
    onPlay: handlePlay,
    onBatchRemoveFromPlaylist,
    setSelectedPaths,
  })

  const scrollbarWidth = useSongListScrollbar(scrollRef, songs.length)
  useSongListCoverPrefetch(items, songs)

  // 行内「加入歌单」稳定引用，避免破坏 SongItem 的 memo
  const handleAddToPlaylist = useCallback(
    (path: string, anchorEl: HTMLElement) => openAddToPlaylist([path], anchorFromElement(anchorEl)),
    [openAddToPlaylist]
  )

  /**
   * 右键菜单：在已多选的行上右键作用于整个选区，否则只作用于被右键的这一首。
   */
  const handleContextMenu = useCallback(
    (song: Song, e: React.MouseEvent) => {
      const selected = selectedPathsRef.current
      const targets = selected.has(song.path)
        ? songsRef.current.filter((s) => selected.has(s.path))
        : [song]
      openSongMenu({
        songs: targets,
        x: e.clientX,
        y: e.clientY,
        onRemoveFromPlaylist: onBatchRemoveFromPlaylist,
        restoreOnly: restoreOnlyContextMenu,
      })
    },
    [openSongMenu, onBatchRemoveFromPlaylist, restoreOnlyContextMenu, selectedPathsRef]
  )

  const handleBatchLike = useCallback(
    (liked: boolean) => {
      onBatchLike?.(selectedList, liked)
      clearSelection()
    },
    [onBatchLike, selectedList, clearSelection]
  )

  const handleBatchHide = useCallback(
    (hidden: boolean) => {
      onBatchHide?.(selectedList, hidden)
      clearSelection()
    },
    [onBatchHide, selectedList, clearSelection]
  )

  const handleBatchAddToQueue = useCallback(() => {
    if (selectedSongs.length === 0) return
    addToQueue(selectedSongs)
    toast(`已将 ${selectedSongs.length} 首歌添加到播放队列`)
    clearSelection()
  }, [selectedSongs, addToQueue, clearSelection])

  const showSkeleton = songs.length === 0 && Boolean(isLoading)
  const { leaving: skeletonLeaving, finish: finishSkeletonCrossfade } = useSkeletonCrossfade(
    showSkeleton,
    songs.length > 0
  )

  if (songs.length === 0) {
    if (isLoading) {
      return <SongListSkeleton showHeader={showHeader} columnConfig={columnConfig} />
    }
    return (
      <OneShotEntranceDiv className="h-full flex flex-col items-center justify-center">
        {emptyIcon && (
          <div className="w-14 h-14 rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-1)] flex items-center justify-center text-zinc-500 mb-5">
            {emptyIcon}
          </div>
        )}
        <p className="text-[15px] font-medium text-zinc-300">{emptyTitle}</p>
        {emptyDescription && <p className="text-[12px] text-zinc-600 mt-1.5">{emptyDescription}</p>}
      </OneShotEntranceDiv>
    )
  }

  return (
    <div className="relative h-full">
      <div
        className={cn(
          'h-full flex flex-col overflow-hidden',
          skeletonLeaving && 'skeleton-crossfade-in'
        )}
      >
        {showHeader && (
          <SongListHeader
            columnConfig={columnConfig}
            selectionMode={selectionMode}
            onToggleSelectionMode={toggleSelectionMode}
            scrollbarWidth={scrollbarWidth}
            titleSort={titleSort}
            artistSort={artistSort}
            albumSort={albumSort}
            playCountSort={playCountSort}
            durationSort={durationSort}
            onTitleSort={onTitleSort}
            onArtistSort={onArtistSort}
            onAlbumSort={onAlbumSort}
            onPlayCountSort={onPlayCountSort}
            onDurationSort={onDurationSort}
          />
        )}

        {toolbarPresence.value && (
          <div
            className="song-selection-toolbar-wrap shrink-0"
            data-state={toolbarPresence.leaving ? 'closing' : 'open'}
          >
            <div className="song-selection-toolbar-inner">
              <SongListToolbar
                columnConfig={columnConfig}
                selectionMode={toolbarPresence.value.selectionMode}
                selectedPaths={toolbarPresence.value.selectedPaths}
                selectedList={toolbarPresence.value.selectedList}
                songs={songs}
                scrollbarWidth={scrollbarWidth}
                showLikeButton={showLikeButton}
                showHiddenButton={showHiddenButton}
                onSelectAll={selectAll}
                onInvert={invertSelection}
                onClearPaths={() => setSelectedPaths(new Set())}
                onExitSelection={clearSelection}
                onBatchAddToQueue={handleBatchAddToQueue}
                onBatchAddToPlaylist={
                  onBatchAddToPlaylist
                    ? (anchor) => onBatchAddToPlaylist(toolbarPresence.value!.selectedList, anchor)
                    : undefined
                }
                onBatchLike={handleBatchLike}
                onBatchHide={handleBatchHide}
                onBatchRemoveFromPlaylist={onBatchRemoveFromPlaylist}
              />
            </div>
          </div>
        )}

        <div
          ref={scrollRef}
          tabIndex={0}
          data-song-list
          aria-label="歌曲列表"
          onKeyDown={handleListKeyDown}
          className="flex-1 overflow-y-auto outline-hidden"
        >
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {items.map((virtualRow) => {
              const song = songs[virtualRow.index]
              const isCurrent = currentSongPath === song.path
              const isLiked = likedPaths.has(song.path)
              const isHidden = hiddenPaths.has(song.path)
              const isSelected = selectedPaths.has(song.path)

              return (
                <div
                  key={song.id}
                  data-index={virtualRow.index}
                  data-song-row-key={song.path}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: songItemHeight,
                    transform: `translateY(${virtualRow.start}px)`,
                    // 不再给每一行常驻 will-change: transform：虚拟列表同时挂载数十行，
                    // 每行强制独立合成层会放大显存与合成开销，滚动更容易掉帧。
                    contain: 'layout style',
                  }}
                >
                  <SongItem
                    song={song}
                    index={virtualRow.index}
                    isCurrent={isCurrent}
                    isLiked={isLiked}
                    isHidden={isHidden}
                    isSelected={isSelected}
                    isLocateTarget={locatedPath === song.path}
                    locatePulseAlt={locatePulseSeq % 2 === 1}
                    playCount={
                      columnConfig.showPlayCount ? (playCounts?.get(song.path) ?? 0) : undefined
                    }
                    selectionMode={selectionMode}
                    onToggleSelect={handleToggleSelect}
                    columnConfig={columnConfig}
                    onToggleLike={onToggleLike}
                    onToggleHidden={onToggleHidden}
                    onAddToPlaylist={handleAddToPlaylist}
                    onContextMenu={handleContextMenu}
                    onRemoveFromPlaylist={onRemoveFromPlaylist}
                    onItemClick={handleItemClick}
                    searchQuery={searchQuery}
                    isActive={activeIndex === virtualRow.index}
                  />
                </div>
              )
            })}
            {leavingRows.map((row) => (
              <div
                key={row.id}
                data-song-removal-ghost
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: songItemHeight,
                  transform: `translateY(${row.start}px)`,
                  zIndex: 2,
                  pointerEvents: 'none',
                }}
              >
                <div className="song-row-remove-ghost-inner">
                  <SongItem
                    song={row.song}
                    index={row.index}
                    isCurrent={row.isCurrent}
                    isLiked={row.isLiked}
                    isHidden={row.isHidden}
                    isSelected={false}
                    isLocateTarget={false}
                    playCount={row.playCount}
                    selectionMode={false}
                    columnConfig={columnConfig}
                    onToggleLike={NOOP}
                    onToggleHidden={NOOP}
                    searchQuery={searchQuery}
                    isActive={false}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {skeletonLeaving && (
        <div
          className="skeleton-crossfade-overlay"
          aria-hidden="true"
          onAnimationEnd={(event) => {
            if (event.animationName === 'skeleton-overlay-out') finishSkeletonCrossfade()
          }}
        >
          <SongListSkeleton showHeader={showHeader} columnConfig={columnConfig} />
        </div>
      )}
    </div>
  )
})

export default SongList
