import { useRef, useCallback, useMemo, useState, useEffect } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Heart, Eye, ListPlus, Plus, X } from 'lucide-react'
import type { Song } from '../types'
import type { QueueSource } from '../stores/playQueueStore'
import type { TitleSortType, AlbumSortType } from '../hooks'
import { APP_CONFIG } from '../config'
import { cn } from '../utils/cn'
import { getSongListGridColumns, type SongListColumnConfig } from './songListColumns'
import SongItem from './SongItem'
import { prefetchCovers } from '../hooks/useSongCover'
import { usePlayQueueStore } from '../stores/playQueueStore'
import { useUiStore } from '../stores/uiStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { useSongMenuStore } from '../stores/songMenuStore'
import { anchorFromElement, type AnchorRect } from '../utils/anchor'

// 批量操作栏按钮：M3 Expressive 胶囊 chip + 状态层
const BATCH_BTN_CLASS =
  'm3-state flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs text-zinc-200 hover:text-white'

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
  isLoading?: boolean
  emptyIcon?: React.ReactNode
  emptyTitle?: string
  emptyDescription?: string
  source?: QueueSource
  showHeader?: boolean
  onTitleSort?: () => void
  onAlbumSort?: () => void
  titleSort?: TitleSortType
  albumSort?: AlbumSortType
}

function getSortIcon(sort?: TitleSortType | AlbumSortType) {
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
}: {
  children: React.ReactNode
  onClick?: () => void
  disabled?: boolean
  className?: string
}) {
  return (
    <button
      className={cn(
        'flex items-center gap-1.5 text-left transition-colors duration-200',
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

export default function SongList({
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
  isLoading = false,
  emptyIcon,
  emptyTitle = '暂无歌曲',
  emptyDescription = '',
  source = 'local',
  showHeader = true,
  onTitleSort,
  onAlbumSort,
  titleSort = 'default',
  albumSort = 'default',
}: SongListProps) {
  // 滚动容器：必须是真正产生滚动的内层 flex-1 overflow-y-auto 元素。
  // 外层 overflow-hidden 只做布局裁剪、永远不滚动，绑它会让 scrollOffset 恒为 0，
  // 超出首屏 + overscan 的行滚动后全空白。
  const scrollRef = useRef<HTMLDivElement>(null)
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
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
      showAddToPlaylist: true,
      showRemove: showRemoveFromPlaylist && Boolean(onRemoveFromPlaylist),
    }),
    [showLikeButton, showHiddenButton, showRemoveFromPlaylist, onRemoveFromPlaylist]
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
  useEffect(() => {
    const paths = items
      .map((item) => songs[item.index]?.path)
      .filter((p): p is string => Boolean(p))
    prefetchCovers(paths)
  }, [items, songs])

  // 用 ref 持有最新 songs，使 handlePlay 引用稳定，避免列表项因 onPlay 变化全量重渲染
  const songsRef = useRef(songs)
  songsRef.current = songs

  const handlePlay = useCallback(
    (song: Song) => {
      onPlay(song, songsRef.current, source)
    },
    [onPlay, source]
  )

  const clearSelection = useCallback(() => {
    setSelectedPaths(new Set())
    lastSelectedIndexRef.current = -1
  }, [])

  // ESC 清空选择
  useEffect(() => {
    if (selectedPaths.size === 0) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        clearSelection()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedPaths.size, clearSelection])

  // 列表**内容**变化（搜索/排序/扫描）时清空选择，避免选中不存在的歌。
  //
  // 依赖用「路径序列」而不是 `songs` 引用：上游任何导致数组重建但内容相同的
  // 操作（例如点赞触发的重排）都不该清掉用户的多选 —— 那是个真实困扰，
  // 用户先多选几首、再点某一行爱心，选择会莫名消失。
  const songPathsKey = useMemo(() => songs.map((s) => s.path).join('\n'), [songs])
  useEffect(() => {
    clearSelection()
  }, [songPathsKey, clearSelection])

  // 用 ref 持有最新 selectedPaths，让 handleItemClick 引用稳定，避免所有 SongItem 重渲染
  const selectedPathsRef = useRef(selectedPaths)
  selectedPathsRef.current = selectedPaths

  /**
   * 处理 SongItem 点击：
   * - Cmd/Ctrl+Click：切换单首选中
   * - Shift+Click：从上次点击位置到当前范围选中
   * - 普通 Click：若已有选中则清空选中；否则触发原播放
   */
  const handleItemClick = useCallback(
    (song: Song, index: number, e: React.MouseEvent) => {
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
    [clearSelection, handlePlay]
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
      })
    },
    [openSongMenu, onBatchRemoveFromPlaylist]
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
          }}
        >
          <div className="flex justify-center items-center">#</div>

          <SortButton onClick={onTitleSort} disabled={!onTitleSort}>
            <span>标题</span>
            {getSortIcon(titleSort) && (
              <span className="text-zinc-500">{getSortIcon(titleSort)}</span>
            )}
          </SortButton>

          <SortButton onClick={onAlbumSort} disabled={!onAlbumSort} className="hidden md:flex">
            <span>专辑</span>
            {getSortIcon(albumSort) && (
              <span className="text-zinc-500">{getSortIcon(albumSort)}</span>
            )}
          </SortButton>

          {columnConfig.showAddToPlaylist && (
            <div className="flex justify-center">
              <Plus size={14} />
            </div>
          )}

          {columnConfig.showLike && (
            <div className="flex justify-center">
              <Heart size={14} />
            </div>
          )}

          {columnConfig.showHide && (
            <div className="flex justify-center">
              <Eye size={14} />
            </div>
          )}

          {columnConfig.showRemove && (
            <div className="flex justify-center">
              <X size={14} />
            </div>
          )}

          <div className="flex justify-center items-center">
            <ClockIcon size={14} />
          </div>
        </div>
      )}

      {/* 批量操作工具栏：M3 tonal container 胶囊条 */}
      {selectedPaths.size > 0 && (
        <div
          className="flex items-center justify-between gap-3 mx-2 my-1.5 px-4 py-2 rounded-full flex-shrink-0"
          style={{ backgroundColor: 'var(--primary-container)' }}
        >
          <div className="flex items-center gap-3 text-sm">
            <span className="font-semibold text-white tabular-nums">
              已选 {selectedPaths.size} 首
            </span>
            <span className="text-xs text-zinc-400">Shift+点击多选 · Esc 取消</span>
          </div>
          <div className="flex items-center gap-1">
            {onBatchLike && showLikeButton && (
              <button
                onClick={() => handleBatchLike(true)}
                className={BATCH_BTN_CLASS}
                title="批量添加到喜欢"
              >
                <Heart size={14} />
                <span>喜欢</span>
              </button>
            )}
            {onBatchLike && showLikeButton && (
              <button
                onClick={() => handleBatchLike(false)}
                className={BATCH_BTN_CLASS}
                title="批量取消喜欢"
              >
                <Heart size={14} className="opacity-50" />
                <span>取消喜欢</span>
              </button>
            )}
            {onBatchHide && showHiddenButton && (
              <button
                onClick={() => handleBatchHide(true)}
                className={BATCH_BTN_CLASS}
                title="批量隐藏"
              >
                <Eye size={14} className="opacity-50" />
                <span>隐藏</span>
              </button>
            )}
            {onBatchHide && showHiddenButton && (
              <button
                onClick={() => handleBatchHide(false)}
                className={BATCH_BTN_CLASS}
                title="批量取消隐藏"
              >
                <Eye size={14} />
                <span>恢复</span>
              </button>
            )}
            <button
              onClick={handleBatchAddToQueue}
              className={BATCH_BTN_CLASS}
              title="添加到播放队列末尾"
            >
              <ListPlus size={14} />
              <span>加入队列</span>
            </button>
            {onBatchAddToPlaylist && (
              <button
                onClick={(e) => {
                  onBatchAddToPlaylist(selectedList, anchorFromElement(e.currentTarget))
                  clearSelection()
                }}
                className={BATCH_BTN_CLASS}
                title="添加到歌单"
              >
                <Plus size={14} />
                <span>加入歌单</span>
              </button>
            )}
            {onBatchRemoveFromPlaylist && (
              <button
                onClick={() => {
                  onBatchRemoveFromPlaylist(selectedList)
                  clearSelection()
                }}
                className={BATCH_BTN_CLASS}
                title="从当前歌单移除"
              >
                <X size={14} />
                <span>移出歌单</span>
              </button>
            )}
            <button onClick={clearSelection} className={BATCH_BTN_CLASS} title="取消选择">
              <X size={14} />
              <span>取消</span>
            </button>
          </div>
        </div>
      )}

      <div ref={scrollRef} className="flex-1 overflow-y-auto">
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
                  columnConfig={columnConfig}
                  onToggleLike={onToggleLike}
                  onToggleHidden={onToggleHidden}
                  onAddToPlaylist={handleAddToPlaylist}
                  onContextMenu={handleContextMenu}
                  onRemoveFromPlaylist={onRemoveFromPlaylist}
                  onItemClick={handleItemClick}
                />
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
