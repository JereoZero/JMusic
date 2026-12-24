import {
  forwardRef,
  useRef,
  useCallback,
  useMemo,
  useState,
  useEffect,
  useLayoutEffect,
  useImperativeHandle,
} from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  CheckSquare,
  Heart,
  HeartOff,
  Eye,
  EyeOff,
  ListChecks,
  ListPlus,
  Plus,
  X,
} from 'lucide-react'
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
import { RESET_SONG_LIST_SCROLL_EVENT } from '../hooks'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { cn } from '../utils/cn'
import { getSongListGridColumns, type SongListColumnConfig } from './songListColumns'
import SongItem from './SongItem'
import Tooltip from './Tooltip'
import { prefetchCovers } from '../hooks/useSongCover'
import { usePlayQueueStore } from '../stores/playQueueStore'
import { useUiStore } from '../stores/uiStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { useSongMenuStore } from '../stores/songMenuStore'
import { anchorFromElement, type AnchorRect } from '../utils/anchor'

// 批量操作栏按钮：M3 Expressive 胶囊 chip + 状态层
const BATCH_BTN_CLASS =
  'm3-state gravity-press-soft flex h-6 items-center gap-1 px-2.5 rounded-full text-[11px] text-zinc-200 hover:text-white'

// 两行操作列里的紧凑按钮：图标在上、短标签在下，宽度与表头 40px 操作列一致
const BATCH_GRID_BTN_CLASS =
  'm3-state gravity-press-soft flex h-6 w-full min-w-0 flex-col items-center justify-center gap-[1px] rounded-[8px] px-0 text-[9px] leading-none tracking-[-0.04em] text-zinc-200 hover:text-white whitespace-nowrap'

const SKELETON_ROWS = 12

// 加载骨架屏：首屏 IPC 拉取歌曲期间避免闪现“暂无歌曲”。
// 用与真实行完全相同的网格（列宽 + mx-2 + song-item 内边距），加载完成时内容不会横向跳动。
function SongListSkeleton({
  showHeader,
  columnConfig,
}: {
  showHeader?: boolean
  columnConfig: SongListColumnConfig
}) {
  return (
    <div className="h-full flex flex-col overflow-hidden">
      {showHeader && <div className="h-10 border-b border-[color:var(--hairline)] flex-shrink-0" />}
      <div className="flex-1 overflow-y-auto">
        {Array.from({ length: SKELETON_ROWS }).map((_, i) => (
          <div
            key={i}
            className="song-item grid items-center mx-2"
            style={{
              height: APP_CONFIG.ui.songItemHeight,
              gridTemplateColumns: getSongListGridColumns(columnConfig),
              gap: '16px',
            }}
          >
            <div className="flex justify-center">
              <div className="skeleton w-4 h-3 rounded flex-shrink-0" />
            </div>
            <div className="flex items-center gap-3 min-w-0">
              <div className="skeleton w-10 h-10 rounded-[12px] flex-shrink-0" />
              <div className="flex-1 min-w-0 space-y-2">
                <div className="skeleton h-3 w-2/5 rounded" />
                <div className="skeleton h-3 w-1/4 rounded" />
              </div>
            </div>
            <div className="hidden md:block">
              <div className="skeleton h-3 w-2/3 rounded" />
            </div>
            {columnConfig.showPlayCount && (
              <div className="flex justify-center">
                <div className="skeleton w-8 h-3 rounded" />
              </div>
            )}
            {columnConfig.showAddToPlaylist && <div />}
            {columnConfig.showLike && <div />}
            {columnConfig.showHide && <div />}
            {columnConfig.showRemove && <div />}
            <div className="flex justify-center">
              <div className="skeleton w-8 h-3 rounded" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function ClockIcon({ size }: { size: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="10"></circle>
      <polyline points="12 6 12 12 16 14"></polyline>
    </svg>
  )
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

function getSortIcon(sort?: string) {
  if (!sort) return null
  if (sort.includes('-asc')) return '↑'
  if (sort.includes('-desc')) return '↓'
  return null
}

function SortButton({
  children,
  onClick,
  disabled,
  className,
  ariaLabel,
}: {
  children: React.ReactNode
  onClick?: () => void
  disabled?: boolean
  className?: string
  ariaLabel?: string
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      className={cn(
        'flex items-center gap-1.5 text-left transition-colors duration-200 gravity-press-soft',
        'hover:text-zinc-300',
        disabled && 'cursor-default opacity-50',
        className
      )}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  )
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
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  // 显式多选模式：开启后整行点击 = 勾选，不依赖 Cmd / Shift 也能批量选择
  const [selectionMode, setSelectionMode] = useState(false)
  // 点击「正在播放」定位后短暂高亮目标行，给用户明确落点反馈
  const [locatedPath, setLocatedPath] = useState<string | null>(null)
  const locateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // 键盘导航的活动行
  const [activeIndex, setActiveIndex] = useState(-1)
  const activeIndexRef = useRef(-1)
  activeIndexRef.current = activeIndex

  // 自定义滚动条（::-webkit-scrollbar，宽 10px）会实际占用滚动容器的宽度，
  // 而表头在滚动容器之外。不补偿的话，滚出滚动条时右侧操作列（歌单/喜欢/隐藏）
  // 会比表头对应图标整体偏左 —— 量出滚动条占宽，加到表头右内边距上对齐。
  const [scrollbarWidth, setScrollbarWidth] = useState(0)
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const update = () => {
      const w = Math.max(0, el.offsetWidth - el.clientWidth)
      setScrollbarWidth((prev) => (prev === w ? prev : w))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [songs.length])
  const lastSelectedIndexRef = useRef<number>(-1)
  const addToQueue = usePlayQueueStore((s) => s.addBatchToQueue)
  // 行内「加入歌单」与右键菜单都走全局对话框 / 菜单 store，各视图无需逐层传参
  const openAddToPlaylist = usePlaylistDialogStore((s) => s.openAdd)
  const openSongMenu = useSongMenuStore((s) => s.open)

  // 界面缩放走 webview 原生缩放：CSS px 坐标系不变，行高保持常量即可（无需再乘 factor）
  const uiScale = useUiStore((s) => s.scale)
  const songItemHeight = APP_CONFIG.ui.songItemHeight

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
  })

  // 缩放档位变化时强制重新测量，避免虚拟列表沿用旧行高导致重叠/错位
  useEffect(() => {
    virtualizer.measure()
  }, [uiScale, virtualizer])

  const items = virtualizer.getVirtualItems()

  // 可见区封面批量预取：把短时间内的可见行合并成一次 IPC
  // （逐行各自请求会为每一行发一次往返）。prefetchCovers 内部会跳过已缓存
  // 与已在请求中的路径，并做 60ms 合并，因此这里可以直接跟随 items 变化调用。
  useLayoutEffect(() => {
    const paths = items
      .map((item) => songs[item.index]?.path)
      .filter((p): p is string => Boolean(p))
    prefetchCovers(paths)
  }, [items, songs])

  // 用 ref 持有最新 songs，使 handlePlay 引用稳定，避免列表项因 onPlay 变化全量重渲染
  const songsRef = useRef(songs)
  songsRef.current = songs

  useEffect(() => {
    return () => {
      if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
    }
  }, [])

  const scrollToIndex = useCallback(
    (
      index: number,
      options?: { align?: 'start' | 'center' | 'end' | 'auto'; pulse?: boolean }
    ): boolean => {
      if (index < 0 || index >= songsRef.current.length) return false
      virtualizer.scrollToIndex(index, {
        align: options?.align ?? 'center',
        behavior: 'smooth',
      })
      if (options?.pulse !== false) {
        const path = songsRef.current[index]?.path ?? null
        if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
        setLocatedPath(path)
        locateTimerRef.current = setTimeout(() => setLocatedPath(null), 1600)
      }
      return true
    },
    [virtualizer]
  )

  const scrollToPath = useCallback(
    (
      path: string,
      options?: { align?: 'start' | 'center' | 'end' | 'auto'; pulse?: boolean }
    ): boolean => {
      const index = songsRef.current.findIndex((song) => song.path === path)
      if (index < 0) return false
      return scrollToIndex(index, options)
    },
    [scrollToIndex]
  )

  useImperativeHandle(ref, () => ({ scrollToPath, scrollToIndex }), [scrollToPath, scrollToIndex])

  const handlePlay = useCallback(
    (song: Song) => {
      onPlay(song, songsRef.current, source)
    },
    [onPlay, source]
  )

  const clearSelection = useCallback(() => {
    setSelectedPaths(new Set())
    lastSelectedIndexRef.current = -1
    setSelectionMode(false)
  }, [])

  // 列表重新挂载时回到顶部，避免 WebView 恢复上一次滚动位置造成「自动锁定当前歌曲」的错觉
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = 0
  }, [])

  // 侧栏重复点击「本地 / 我喜欢」：只回到顶部并退出多选，不调用「正在播放」定位
  useEffect(() => {
    const onResetScroll = () => {
      const el = scrollRef.current
      if (el) el.scrollTop = 0
      clearSelection()
      setActiveIndex(-1)
      activeIndexRef.current = -1
    }
    window.addEventListener(RESET_SONG_LIST_SCROLL_EVENT, onResetScroll)
    return () => window.removeEventListener(RESET_SONG_LIST_SCROLL_EVENT, onResetScroll)
  }, [clearSelection])

  // ESC 清空选择 / 退出多选模式（Esc 分层栈顶层：优先于详情返回 / 清空搜索）
  useEscapeLayer(selectionMode || selectedPaths.size > 0, clearSelection)

  // 列表**内容**变化（搜索/排序/扫描）时清空选择，避免选中不存在的歌。
  //
  // 依赖用「路径序列」而不是 `songs` 引用：上游任何导致数组重建但内容相同的
  // 操作（例如点赞触发的重排）都不该清掉用户的多选 —— 那是个真实困扰，
  // 用户先多选几首、再点某一行爱心，选择会莫名消失。
  const songPathsKey = useMemo(() => songs.map((s) => s.path).join('\n'), [songs])
  useEffect(() => {
    clearSelection()
    setActiveIndex(-1)
    activeIndexRef.current = -1
  }, [songPathsKey, clearSelection])

  // 用 ref 持有最新 selectedPaths，让 handleItemClick 引用稳定，避免所有 SongItem 重渲染
  const selectedPathsRef = useRef(selectedPaths)
  selectedPathsRef.current = selectedPaths
  const selectionModeRef = useRef(selectionMode)
  selectionModeRef.current = selectionMode

  /** 行首复选框 / 多选模式整行点击：切换单首；Shift+点击从上次位置范围勾选 */
  const handleToggleSelect = useCallback((song: Song, index: number, e: React.MouseEvent) => {
    e.stopPropagation()
    setActiveIndex(index)
    activeIndexRef.current = index
    scrollRef.current?.focus({ preventScroll: true })
    if (e.shiftKey && lastSelectedIndexRef.current >= 0) {
      const start = Math.min(lastSelectedIndexRef.current, index)
      const end = Math.max(lastSelectedIndexRef.current, index)
      setSelectedPaths((prev) => {
        const next = new Set(prev)
        for (let i = start; i <= end; i++) {
          const s = songsRef.current[i]
          if (s) next.add(s.path)
        }
        return next
      })
      return
    }
    setSelectedPaths((prev) => {
      const next = new Set(prev)
      if (next.has(song.path)) next.delete(song.path)
      else next.add(song.path)
      return next
    })
    lastSelectedIndexRef.current = index
  }, [])

  const toggleSelectionMode = useCallback(() => {
    if (selectionModeRef.current) {
      clearSelection()
    } else {
      setSelectionMode(true)
    }
  }, [clearSelection])

  /**
   * 处理 SongItem 点击：
   * - 多选模式：整行点击 = 勾选/取消勾选（Shift 连选）
   * - Cmd/Ctrl+Click：切换单首选中
   * - Shift+Click：从上次点击位置到当前范围选中
   * - 普通 Click：若已有选中则清空选中；否则触发原播放
   */
  const handleItemClick = useCallback(
    (song: Song, index: number, e: React.MouseEvent) => {
      setActiveIndex(index)
      activeIndexRef.current = index
      scrollRef.current?.focus({ preventScroll: true })
      if (selectionModeRef.current) {
        handleToggleSelect(song, index, e)
        return
      }

      const cmd = e.metaKey || e.ctrlKey
      const shift = e.shiftKey

      if (cmd) {
        e.stopPropagation()
        setSelectedPaths((prev) => {
          const next = new Set(prev)
          if (next.has(song.path)) next.delete(song.path)
          else next.add(song.path)
          return next
        })
        lastSelectedIndexRef.current = index
        return
      }

      if (shift && lastSelectedIndexRef.current >= 0) {
        e.stopPropagation()
        const start = Math.min(lastSelectedIndexRef.current, index)
        const end = Math.max(lastSelectedIndexRef.current, index)
        // L1 修复：用 functional update 避免快速连击丢失更新
        setSelectedPaths((prev) => {
          const next = new Set(prev)
          for (let i = start; i <= end; i++) {
            const s = songsRef.current[i]
            if (s) next.add(s.path)
          }
          return next
        })
        return
      }

      // 普通 click：有选中则清空，否则直接播放
      if (selectedPathsRef.current.size > 0) {
        e.stopPropagation()
        clearSelection()
        return
      }
      handlePlay(song)
    },
    [clearSelection, handlePlay, handleToggleSelect]
  )

  // 稳定引用，避免破坏 SongItem 的 memo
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
    [openSongMenu, onBatchRemoveFromPlaylist, restoreOnlyContextMenu]
  )

  const selectedList = useMemo(() => Array.from(selectedPaths), [selectedPaths])
  const selectedSongs = useMemo(
    () => songs.filter((s) => selectedPaths.has(s.path)),
    [songs, selectedPaths]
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
    addToQueue(selectedSongs)
    clearSelection()
  }, [selectedSongs, addToQueue, clearSelection])

  /** 键盘导航：列表聚焦时方向键移动活动行、Shift 扩展选择、Enter 播放、Cmd/Ctrl+A 全选 */
  const handleListKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget) return
      const currentSongs = songsRef.current
      if (currentSongs.length === 0) return

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        e.stopPropagation()
        setSelectedPaths(new Set(currentSongs.map((song) => song.path)))
        return
      }

      const current = activeIndexRef.current
      if (e.key === 'Enter') {
        if (current >= 0 && current < currentSongs.length) {
          e.preventDefault()
          e.stopPropagation()
          handlePlay(currentSongs[current])
        }
        return
      }

      if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') {
        if (current < 0 || current >= currentSongs.length) return
        e.preventDefault()
        e.stopPropagation()
        const song = currentSongs[current]
        const selected = selectedPathsRef.current
        const targets = selected.has(song.path)
          ? currentSongs.filter((s) => selected.has(s.path))
          : [song]
        const row = scrollRef.current?.querySelector(
          `[data-song-index="${current}"]`
        ) as HTMLElement | null
        const rect = row?.getBoundingClientRect()
        openSongMenu({
          songs: targets,
          x: rect ? rect.left + rect.width / 2 : window.innerWidth / 2,
          y: rect ? rect.bottom : window.innerHeight / 2,
          onRemoveFromPlaylist: onBatchRemoveFromPlaylist,
        })
        return
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return
      let next = -1
      if (e.key === 'ArrowDown')
        next = current < 0 ? 0 : Math.min(currentSongs.length - 1, current + 1)
      else if (e.key === 'ArrowUp')
        next = current < 0 ? currentSongs.length - 1 : Math.max(0, current - 1)
      else if (e.key === 'Home') next = 0
      else if (e.key === 'End') next = currentSongs.length - 1
      else if (e.key === 'PageDown')
        next = Math.min(currentSongs.length - 1, (current < 0 ? 0 : current) + 10)
      else if (e.key === 'PageUp')
        next = Math.max(0, (current < 0 ? currentSongs.length - 1 : current) - 10)
      if (next < 0) return

      e.preventDefault()
      e.stopPropagation()
      setActiveIndex(next)
      activeIndexRef.current = next
      virtualizer.scrollToIndex(next, { align: 'auto' })

      if (e.shiftKey) {
        const anchor =
          lastSelectedIndexRef.current >= 0
            ? lastSelectedIndexRef.current
            : current >= 0
              ? current
              : next
        const start = Math.min(anchor, next)
        const end = Math.max(anchor, next)
        setSelectedPaths((prev) => {
          const nextSelected = new Set(prev)
          for (let i = start; i <= end; i++) {
            const s = currentSongs[i]
            if (s) nextSelected.add(s.path)
          }
          return nextSelected
        })
        lastSelectedIndexRef.current = anchor
      } else {
        lastSelectedIndexRef.current = next
      }
    },
    [handlePlay, openSongMenu, onBatchRemoveFromPlaylist, virtualizer]
  )

  if (songs.length === 0) {
    if (isLoading) {
      return <SongListSkeleton showHeader={showHeader} columnConfig={columnConfig} />
    }
    return (
      <div className="h-full flex flex-col items-center justify-center animate-card-in">
        {emptyIcon && (
          <div className="w-14 h-14 rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-1)] flex items-center justify-center text-zinc-500 mb-5">
            {emptyIcon}
          </div>
        )}
        <p className="text-[15px] font-medium text-zinc-300">{emptyTitle}</p>
        {emptyDescription && <p className="text-[12px] text-zinc-600 mt-1.5">{emptyDescription}</p>}
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {showHeader && (
        <div
          className="grid items-center h-10 px-6 eyebrow border-b border-[color:var(--hairline)] select-none flex-shrink-0"
          style={{
            gridTemplateColumns: getSongListGridColumns(columnConfig),
            gap: '16px',
            // 右内边距 = 原 px-6（1.5rem）+ 滚动条占宽，让列宽与列表行一致
            paddingRight: `calc(1.5rem + ${scrollbarWidth}px)`,
          }}
        >
          <div className="flex justify-center items-center">
            <Tooltip
              label={selectionMode ? '退出多选模式' : '批量选择歌曲'}
              side="bottom"
              align="left"
            >
              <button
                type="button"
                onClick={toggleSelectionMode}
                aria-label={selectionMode ? '退出多选模式' : '批量选择歌曲'}
                aria-pressed={selectionMode}
                className={cn(
                  'm3-state gravity-press-soft flex items-center gap-1 rounded-full px-1.5 py-1 text-[10px] font-medium transition-colors',
                  selectionMode ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'
                )}
                style={selectionMode ? { backgroundColor: 'var(--primary-container)' } : undefined}
              >
                {selectionMode ? <CheckSquare size={12} /> : <ListChecks size={12} />}
                <span>{selectionMode ? '完成' : '多选'}</span>
              </button>
            </Tooltip>
          </div>

          <div className="flex items-center gap-4 min-w-0">
            <SortButton onClick={onTitleSort} disabled={!onTitleSort}>
              <span>标题</span>
              {getSortIcon(titleSort) && (
                <span className="text-zinc-500">{getSortIcon(titleSort)}</span>
              )}
            </SortButton>

            <SortButton onClick={onArtistSort} disabled={!onArtistSort}>
              <span>歌手名</span>
              {getSortIcon(artistSort) && (
                <span className="text-zinc-500">{getSortIcon(artistSort)}</span>
              )}
            </SortButton>
          </div>

          <SortButton onClick={onAlbumSort} disabled={!onAlbumSort} className="hidden md:flex">
            <span>专辑</span>
            {getSortIcon(albumSort) && (
              <span className="text-zinc-500">{getSortIcon(albumSort)}</span>
            )}
          </SortButton>

          {columnConfig.showPlayCount && (
            <div className="hidden md:flex justify-center">
              <SortButton onClick={onPlayCountSort} disabled={!onPlayCountSort}>
                <span className="whitespace-nowrap">播放次数</span>
                {getSortIcon(playCountSort) && (
                  <span className="text-zinc-500">{getSortIcon(playCountSort)}</span>
                )}
              </SortButton>
            </div>
          )}

          {columnConfig.showAddToPlaylist && (
            <div className="flex justify-center">
              <Tooltip label="添加到歌单" side="bottom">
                <span className="inline-flex items-center justify-center" aria-label="添加到歌单">
                  <Plus size={14} />
                </span>
              </Tooltip>
            </div>
          )}

          {columnConfig.showLike && (
            <div className="flex justify-center">
              <Tooltip label="我喜欢" side="bottom">
                <span className="inline-flex items-center justify-center" aria-label="我喜欢">
                  <Heart size={14} />
                </span>
              </Tooltip>
            </div>
          )}

          {columnConfig.showHide && (
            <div className="flex justify-center">
              <Tooltip label="隐藏歌曲" side="bottom">
                <span className="inline-flex items-center justify-center" aria-label="隐藏歌曲">
                  <Eye size={14} />
                </span>
              </Tooltip>
            </div>
          )}

          {columnConfig.showRemove && (
            <div className="flex justify-center">
              <Tooltip label="从歌单移除" side="bottom">
                <span className="inline-flex items-center justify-center" aria-label="从歌单移除">
                  <X size={14} />
                </span>
              </Tooltip>
            </div>
          )}

          <div className="flex justify-center items-center">
            <Tooltip label="歌曲时长 · 点击排序" side="bottom">
              <SortButton
                onClick={onDurationSort}
                disabled={!onDurationSort}
                ariaLabel="按歌曲时长排序"
              >
                <ClockIcon size={14} />
                {getSortIcon(durationSort) && (
                  <span className="text-zinc-500">{getSortIcon(durationSort)}</span>
                )}
              </SortButton>
            </Tooltip>
          </div>
        </div>
      )}

      {/* 批量操作工具栏：两行布局，右侧操作列与表头图标列上下对齐（+ / ❤ / 眼睛 / 时长） */}
      {(selectionMode || selectedPaths.size > 0) &&
        (() => {
          const leadingColumns = 3 + (columnConfig.showPlayCount ? 1 : 0)
          const totalColumns =
            leadingColumns +
            (columnConfig.showAddToPlaylist ? 1 : 0) +
            (columnConfig.showLike ? 1 : 0) +
            (columnConfig.showHide ? 1 : 0) +
            (columnConfig.showRemove ? 1 : 0) +
            1
          let actionColumn = leadingColumns + 1
          const addToPlaylistColumn = columnConfig.showAddToPlaylist ? actionColumn++ : null
          const likeColumn = columnConfig.showLike ? actionColumn++ : null
          const hideColumn = columnConfig.showHide ? actionColumn++ : null
          const removeColumn = columnConfig.showRemove ? actionColumn : null
          const finishColumn = totalColumns
          const hasSelected = selectedPaths.size > 0

          return (
            <div
              role="toolbar"
              aria-label="批量操作"
              className="grid items-center mx-2 my-1.5 px-4 py-1.5 rounded-[20px] flex-shrink-0 animate-card-in"
              style={{
                backgroundColor: 'var(--primary-container)',
                gridTemplateColumns: getSongListGridColumns(columnConfig),
                columnGap: '16px',
                rowGap: '4px',
                paddingRight: `calc(1rem + ${scrollbarWidth}px)`,
              }}
            >
              <div
                className="flex min-w-0 flex-col justify-center gap-1.5"
                style={{ gridColumn: `1 / span ${leadingColumns}`, gridRow: '1 / span 2' }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-semibold text-white tabular-nums text-[13px] shrink-0">
                    {hasSelected ? `已选 ${selectedPaths.size} 首` : '多选模式'}
                  </span>
                  <span className="text-[11px] text-zinc-400 truncate">
                    {selectionMode
                      ? '点击歌曲勾选 · Shift 连选 · Esc 取消'
                      : 'Shift+点击多选 · Esc 取消'}
                  </span>
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    onClick={() => {
                      if (songs.length === 0) return
                      const allSelected = songs.every((song) => selectedPaths.has(song.path))
                      setSelectedPaths(
                        allSelected ? new Set<string>() : new Set(songs.map((song) => song.path))
                      )
                    }}
                    className={BATCH_BTN_CLASS}
                    title={
                      songs.length > 0 && songs.every((s) => selectedPaths.has(s.path))
                        ? '取消全选'
                        : '全选当前列表'
                    }
                    disabled={songs.length === 0}
                  >
                    <CheckSquare size={12} />
                    <span>
                      {songs.length > 0 && songs.every((s) => selectedPaths.has(s.path))
                        ? '取消全选'
                        : '全选'}
                    </span>
                  </button>
                  <button
                    onClick={() => {
                      setSelectedPaths((prev) => {
                        const next = new Set<string>()
                        for (const song of songs) {
                          if (!prev.has(song.path)) next.add(song.path)
                        }
                        return next
                      })
                    }}
                    className={BATCH_BTN_CLASS}
                    title="反选当前列表"
                    disabled={songs.length === 0}
                  >
                    <ListChecks size={12} />
                    <span>反选</span>
                  </button>
                  {hasSelected && (
                    <button
                      onClick={() => setSelectedPaths(new Set<string>())}
                      className={BATCH_BTN_CLASS}
                      title="清空选择（保留多选模式）"
                    >
                      <X size={12} />
                      <span>清空选择</span>
                    </button>
                  )}
                </div>
              </div>

              {addToPlaylistColumn !== null && (
                <div
                  className="grid grid-rows-2 gap-1"
                  style={{ gridColumn: addToPlaylistColumn, gridRow: '1 / span 2' }}
                >
                  {hasSelected && (
                    <button
                      onClick={handleBatchAddToQueue}
                      className={BATCH_GRID_BTN_CLASS}
                      title="添加到播放队列末尾"
                      aria-label="加入队列"
                    >
                      <ListPlus size={12} />
                      <span>加入队列</span>
                    </button>
                  )}
                  {hasSelected && onBatchAddToPlaylist && (
                    <button
                      onClick={(e) => {
                        // 不立即清空多选：浮层取消 / 点外部关闭后，原来的选区还在，
                        // 避免「误点加入歌单 → 取消 → 已选全没」的挫败感。
                        onBatchAddToPlaylist(selectedList, anchorFromElement(e.currentTarget))
                      }}
                      className={BATCH_GRID_BTN_CLASS}
                      title="添加到歌单"
                      aria-label="加入歌单"
                    >
                      <Plus size={12} />
                      <span>加入歌单</span>
                    </button>
                  )}
                </div>
              )}

              {likeColumn !== null && (
                <div
                  className="grid grid-rows-2 gap-1"
                  style={{ gridColumn: likeColumn, gridRow: '1 / span 2' }}
                >
                  {hasSelected && onBatchLike && showLikeButton && (
                    <>
                      <button
                        onClick={() => handleBatchLike(true)}
                        className={BATCH_GRID_BTN_CLASS}
                        title="批量添加到喜欢"
                        aria-label="喜欢"
                      >
                        <Heart size={12} fill="currentColor" />
                        <span>喜欢</span>
                      </button>
                      <button
                        onClick={() => handleBatchLike(false)}
                        className={BATCH_GRID_BTN_CLASS}
                        title="批量取消喜欢"
                        aria-label="取消喜欢"
                      >
                        <HeartOff size={12} />
                        <span>取消喜欢</span>
                      </button>
                    </>
                  )}
                </div>
              )}

              {hideColumn !== null && (
                <div
                  className="grid grid-rows-2 gap-1"
                  style={{ gridColumn: hideColumn, gridRow: '1 / span 2' }}
                >
                  {hasSelected && onBatchHide && showHiddenButton && (
                    <>
                      <button
                        onClick={() => handleBatchHide(true)}
                        className={BATCH_GRID_BTN_CLASS}
                        title="批量隐藏"
                        aria-label="隐藏"
                      >
                        <EyeOff size={12} />
                        <span>隐藏</span>
                      </button>
                      <button
                        onClick={() => handleBatchHide(false)}
                        className={BATCH_GRID_BTN_CLASS}
                        title="批量恢复（取消隐藏）"
                        aria-label="恢复"
                      >
                        <Eye size={12} />
                        <span>恢复</span>
                      </button>
                    </>
                  )}
                </div>
              )}

              {removeColumn !== null && hasSelected && onBatchRemoveFromPlaylist && (
                <button
                  onClick={() => {
                    onBatchRemoveFromPlaylist(selectedList)
                    clearSelection()
                  }}
                  className={cn(BATCH_GRID_BTN_CLASS, 'h-full')}
                  style={{ gridColumn: removeColumn, gridRow: '1 / span 2' }}
                  title="从当前歌单移除"
                  aria-label="移出歌单"
                >
                  <X size={12} />
                  <span>移出歌单</span>
                </button>
              )}

              <button
                onClick={clearSelection}
                className={cn(BATCH_GRID_BTN_CLASS, 'h-full')}
                style={{ gridColumn: finishColumn, gridRow: '1 / span 2' }}
                title={selectionMode ? '退出多选模式' : '取消选择'}
                aria-label={selectionMode ? '完成' : '取消'}
              >
                <X size={12} />
                <span>{selectionMode ? '完成' : '取消'}</span>
              </button>
            </div>
          )
        })()}

      <div
        ref={scrollRef}
        tabIndex={0}
        data-song-list
        aria-label="歌曲列表"
        onKeyDown={handleListKeyDown}
        className="flex-1 overflow-y-auto outline-none"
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
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: songItemHeight,
                  transform: `translateY(${virtualRow.start}px)`,
                  willChange: 'transform',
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
        </div>
      </div>
    </div>
  )
})

export default SongList
