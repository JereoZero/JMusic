import { useCallback, useState, lazy, Suspense } from 'react'
import { usePlayerStore } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerSettingsStore, usePlayQueueStore } from '../stores/playQueueStore'
import { useCoverStore } from '../stores/coverStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { getOnPrimary } from '../config/themes'
import { APP_CONFIG } from '../config'
import { ProgressBar, VolumeControl, PlaybackControls } from './player'
import { Heart, Eye, EyeOff, ListMusic, Plus, MicVocal } from 'lucide-react'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { useUiStore } from '../stores/uiStore'
import { useCurrentLyricLine } from '../hooks'
import { usePressFlash } from '../hooks/usePressFlash'
import { anchorFromElement } from '../utils/anchor'
import Tooltip from './Tooltip'
import { cn } from '../utils/cn'
import { toast } from 'sonner'
import { endSongDrag, hasSongDrag, resolveDraggedSongs } from '../utils/songDrag'

// QueuePanel 是 framer-motion 在首屏的消费者之一，首次打开播放队列才加载；
// 加载后保持挂载，AnimatePresence 的退出动画依赖组件存活
const QueuePanel = lazy(() => import('./player/QueuePanel'))

export default function PlayerBar({
  onToggleLyrics,
  backgroundColor,
}: {
  onToggleLyrics?: () => void
  /** 随专辑变化的底色（比内容区更暗）；不传则用默认表面色 */
  backgroundColor?: string
}) {
  const currentSong = usePlayerStore((s) => s.currentSong)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const duration = usePlayerStore((s) => s.duration)
  const togglePlay = usePlayerStore((s) => s.togglePlay)
  const playNext = usePlayerStore((s) => s.playNext)
  const playPrev = usePlayerStore((s) => s.playPrev)
  const seek = usePlayerStore((s) => s.seek)
  const setVolume = usePlayerStore((s) => s.setVolume)
  const [showQueue, setShowQueue] = useState(false)
  const [queueDropOver, setQueueDropOver] = useState(false)
  const queueCount = usePlayQueueStore((s) => s.queue.length)

  // 仅订阅当前歌曲的喜欢/隐藏布尔切片，避免任意歌曲状态变更都触发重渲染
  const toggleLike = useLibraryStore((s) => s.toggleLike)
  const toggleHidden = useLibraryStore((s) => s.toggleHidden)
  const isLiked = useLibraryStore((s) => (currentSong ? s.likedPaths.has(currentSong.path) : false))
  const isHidden = useLibraryStore((s) =>
    currentSong ? s.hiddenPaths.has(currentSong.path) : false
  )
  const playMode = usePlayerSettingsStore((s) => s.settings.playMode)
  const cyclePlayMode = usePlayQueueStore((s) => s.cyclePlayMode)
  const openAddToPlaylist = usePlaylistDialogStore((s) => s.openAdd)
  const primaryColor = useThemeStore(selectPrimaryColor)
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed)
  const songDuration = duration > 0 ? duration : (currentSong?.duration ?? 0)

  // C8 修复：订阅全局 coverStore，避免独立调用 useSongCover+useAlbumColor 触发 4 倍重渲染
  const cover = useCoverStore((s) => s.cover)

  // 底栏单行歌词：只取当前唱到的那一句
  const lyricLine = useCurrentLyricLine(currentSong?.path)

  // 合并档位：list → loop → shuffle → list
  const handleCycleMode = useCallback(() => {
    cyclePlayMode()
  }, [cyclePlayMode])

  // 底栏按钮的点击脉冲环（比 .m3-state 的背景色变化更明确）
  const { flashClass, trigger } = usePressFlash()

  // H1 修复：稳定引用，避免破坏 QueuePanel memo
  const handleCloseQueue = useCallback(() => setShowQueue(false), [])
  const handleOpenQueue = useCallback(() => setShowQueue(true), [])

  return (
    /* 底栏：整条铺满窗口宽度、贴底、直角 —— 用一条上边线与内容区分隔，
       不做悬浮圆角容器（那样会和左边栏显得割裂） */
    <div className="flex-shrink-0">
      <div
        data-player-bar
        className={cn(
          'h-[76px] flex items-center justify-between bg-[var(--surface-1)] border-t border-[color:var(--hairline)] transition-[padding-left,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          // 左侧封面与侧栏保持同一轴线：
          // - 侧栏收起（68px 图标栏）：封面 48px 居中 → 左右各 10px，中心与图标列中心 34px 重合
          // - 侧栏展开（192px）：封面左缘对齐侧栏 Logo / 导航文字（12px 内边距 + 8px 内缩 = 20px）
          sidebarCollapsed ? 'pl-2.5' : 'pl-5',
          'pr-4'
        )}
        style={backgroundColor ? { backgroundColor } : undefined}
        data-drag-region
      >
        {/* 左侧：专辑封面与右侧歌曲信息是两个独立可点击区域。
            封面保留 .pb-btn 的缩放 / 脉冲环互动，避免被合并成大按钮后图片失去反馈；
            右侧标题 / 歌手 / 当前歌词单独作为「打开歌词」按钮。 */}
        <div className="w-1/3 flex items-center gap-3 min-w-0">
          <Tooltip label="打开歌词" align="left" className="flex-shrink-0">
            <button
              type="button"
              data-no-drag
              onClick={() => {
                trigger('cover')
                onToggleLyrics?.()
              }}
              aria-label="打开歌词"
              className={cn(
                'pb-btn group relative w-12 h-12 rounded-[12px] overflow-hidden flex-shrink-0 cursor-pointer',
                'bg-white/5 border border-white/10 hover:border-white/30',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40',
                flashClass('cover')
              )}
            >
              {cover ? (
                <img
                  src={`data:image/jpeg;base64,${cover}`}
                  alt={currentSong?.title || ''}
                  className="w-full h-full object-cover"
                  draggable={false}
                />
              ) : (
                <span className="w-full h-full flex items-center justify-center">
                  <svg className="w-6 h-6 text-zinc-600" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                  </svg>
                </span>
              )}
              {/* 封面 hover 遮罩 + 歌词图标：不透明图片会挡住状态层，这里给明显的可点击反馈 */}
              <span
                aria-hidden
                className={cn(
                  'pointer-events-none absolute inset-0 flex items-center justify-center',
                  'bg-[var(--scrim-soft)] opacity-0 transition-opacity duration-150',
                  'group-hover:opacity-100 group-focus-visible:opacity-100'
                )}
              >
                <MicVocal
                  size={18}
                  className="translate-y-1 scale-75 text-white opacity-0 transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-y-0 group-hover:scale-100 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:scale-100 group-focus-visible:opacity-100"
                />
              </span>
            </button>
          </Tooltip>
          <Tooltip label="打开歌词" align="left" className="min-w-0 flex-1">
            <button
              type="button"
              data-no-drag
              onClick={() => onToggleLyrics?.()}
              aria-label={`打开歌词：${currentSong?.title || '未在播放'}`}
              className={cn(
                'group flex h-[56px] w-full min-w-0 cursor-pointer items-center gap-2 rounded-[12px] px-2 -mx-2 text-left',
                'transition-[background-color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
                'hover:bg-white/[0.08] active:scale-[0.985]',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40'
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold text-white truncate leading-tight tracking-[-0.01em]">
                  {currentSong?.title || '未在播放'}
                </span>
                <span className="block text-[11px] truncate text-zinc-500 mt-1">
                  {currentSong?.artist || ''}
                </span>
                {/* 当前唱到的那一句歌词：只占一行，没有歌词时整行不渲染 */}
                {lyricLine && (
                  <span className="mt-0.5 block max-w-full min-w-0 truncate text-[11px] leading-tight text-zinc-400">
                    {lyricLine}
                  </span>
                )}
              </span>
              <MicVocal
                size={15}
                aria-hidden
                className="flex-shrink-0 -translate-x-1 text-zinc-400 opacity-0 transition-[opacity,transform,color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-0 group-hover:text-white group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:text-white group-focus-visible:opacity-100"
              />
            </button>
          </Tooltip>
        </div>

        {/* 中间：播放控制 + 进度条。gap-1 + 44px 播放键让整列高度落在 72px，
            76px 的底栏上下各留 2px，不再顶到边线 */}
        <div className="w-1/3 flex flex-col items-center gap-1">
          <div className="flex items-center gap-2">
            <PlaybackControls
              isPlaying={isPlaying}
              playMode={playMode}
              onTogglePlay={togglePlay}
              onPlayPrev={playPrev}
              onPlayNext={playNext}
              onCycleMode={handleCycleMode}
            />
            <Tooltip label={isLiked ? '取消喜欢' : '添加到喜欢'}>
              <button
                // 传 true：正在播的歌可能来自「已隐藏」，点喜欢时一并取消隐藏，
                // 否则「我喜欢」列表（过滤隐藏歌）里看不到它
                onClick={() => {
                  trigger('like')
                  if (currentSong) void toggleLike(currentSong.path, true)
                }}
                className={cn('pb-btn p-2 rounded-full', flashClass('like'))}
                aria-label={isLiked ? '取消喜欢' : '添加到喜欢'}
                aria-pressed={isLiked}
              >
                <Heart
                  size={18}
                  fill={isLiked ? primaryColor : 'none'}
                  style={{ color: isLiked ? primaryColor : APP_CONFIG.theme.iconInactive }}
                />
              </button>
            </Tooltip>
          </div>
          <ProgressBar duration={songDuration} onSeek={seek} />
        </div>

        {/* 右侧：隐藏 + 加入歌单 + 队列 + 音量 */}
        <div className="w-1/3 flex items-center justify-end gap-1.5">
          <Tooltip label={isHidden ? '取消隐藏' : '隐藏歌曲'}>
            <button
              onClick={() => {
                trigger('hide')
                if (currentSong) void toggleHidden(currentSong.path)
              }}
              className={cn('pb-btn p-2 rounded-full text-zinc-400', flashClass('hide'))}
              aria-label={isHidden ? '取消隐藏' : '隐藏歌曲'}
              aria-pressed={isHidden}
            >
              {isHidden ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </Tooltip>
          <Tooltip label="加入歌单">
            <button
              onClick={(e) => {
                trigger('add')
                if (currentSong) {
                  openAddToPlaylist([currentSong.path], anchorFromElement(e.currentTarget))
                }
              }}
              disabled={!currentSong}
              className={cn('pb-btn p-2 rounded-full text-zinc-400', flashClass('add'))}
              aria-label="把当前歌曲加入歌单"
              data-no-drag
            >
              <Plus size={18} />
            </button>
          </Tooltip>
          <Tooltip label={queueDropOver ? '松开：加入播放队列' : '播放队列（可拖入歌曲）'}>
            <button
              onClick={() => {
                trigger('queue')
                handleOpenQueue()
              }}
              onDragOver={(e) => {
                if (!hasSongDrag(e)) return
                e.preventDefault()
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
                setQueueDropOver(true)
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setQueueDropOver(false)
                }
              }}
              onDrop={(e) => {
                if (!hasSongDrag(e)) return
                e.preventDefault()
                e.stopPropagation()
                setQueueDropOver(false)
                const songs = resolveDraggedSongs(e, useLibraryStore.getState().songs)
                endSongDrag()
                if (songs.length === 0) return
                usePlayQueueStore.getState().addBatchToQueue(songs)
                toast.success(
                  songs.length === 1
                    ? `已将「${songs[0].title}」加入队列`
                    : `已将 ${songs.length} 首歌曲加入队列`
                )
              }}
              className={cn(
                'pb-btn p-2 rounded-full relative',
                showQueue ? 'text-white' : 'text-zinc-400',
                queueDropOver && 'text-white ring-2 ring-white/50',
                flashClass('queue')
              )}
              style={
                showQueue || queueDropOver
                  ? { backgroundColor: 'var(--primary-container)' }
                  : undefined
              }
              aria-label="播放队列"
              data-no-drag
            >
              <ListMusic size={18} />
              {queueCount > 0 && (
                <span
                  className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full text-[9px] font-semibold flex items-center justify-center tabular-nums"
                  style={{
                    backgroundColor: primaryColor,
                    color: getOnPrimary(primaryColor),
                  }}
                >
                  {queueCount > 99 ? '99+' : queueCount}
                </span>
              )}
            </button>
          </Tooltip>
          <VolumeControl onVolumeChange={setVolume} />
        </div>

        <Suspense fallback={null}>
          <QueuePanel open={showQueue} onClose={handleCloseQueue} />
        </Suspense>
      </div>
    </div>
  )
}
