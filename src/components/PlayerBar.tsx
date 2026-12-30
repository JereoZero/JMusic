import { memo, useCallback, lazy, Suspense, useState } from 'react'
import { coverDataUrl } from '../utils/coverImage'
import type { MouseEvent } from 'react'
import { usePlayerStore } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerSettingsStore, usePlayQueueStore } from '../stores/playQueueStore'
import CrossfadeImage from './CrossfadeImage'
import { useCoverStore } from '../stores/coverStore'
import { PRIMARY_COLOR_CSS_VAR, getOnPrimary } from '../config/themes'
import { APP_CONFIG } from '../config'
import { IS_PRO_EDITION } from '../config/edition'
import { ProgressBar, VolumeControl, PlaybackControls } from './player'
import PlayModeMenu from './player/PlayModeMenu'
import { Heart, Eye, EyeOff, ListMusic, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { useSongMenuStore } from '../stores/songMenuStore'
import { useUiStore } from '../stores/uiStore'
import { useCurrentLyricLine } from '../hooks'
import { usePressFlash } from '../hooks/usePressFlash'
import { useCrispHoverCover } from '../hooks/useCrispHoverCover'
import { anchorFromElement } from '../utils/anchor'
import Tooltip from './Tooltip'
import { cn } from '../utils/cn'
import { toggleSongLike, toggleSongHidden } from '../utils/songActions'
import { playNextWithFeedback, playPrevWithFeedback } from '../utils/playbackFeedback'

// QueuePanel 是 framer-motion 在首屏的消费者之一，首次打开播放队列才加载；
// 加载后保持挂载，AnimatePresence 的退出动画依赖组件存活
const QueuePanel = lazy(() => import('./player/QueuePanel'))

function PlayerBar({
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
  const seek = usePlayerStore((s) => s.seek)
  const setVolume = usePlayerStore((s) => s.setVolume)
  // 播放队列面板状态提升到 uiStore，供 Agent 白名单与底栏按钮共用
  const showQueue = useUiStore((s) => s.queuePanelOpen)
  const setQueuePanelOpen = useUiStore((s) => s.setQueuePanelOpen)
  const queueCount = usePlayQueueStore((s) => s.queue.length)

  // 仅订阅当前歌曲的喜欢/隐藏布尔切片，避免任意歌曲状态变更都触发重渲染
  const isLiked = useLibraryStore((s) => (currentSong ? s.likedPaths.has(currentSong.path) : false))
  const isHidden = useLibraryStore((s) =>
    currentSong ? s.hiddenPaths.has(currentSong.path) : false
  )
  const playMode = usePlayerSettingsStore((s) => s.settings.playMode)
  const cyclePlayMode = usePlayQueueStore((s) => s.cyclePlayMode)
  const applyPlayMode = usePlayQueueStore((s) => s.applyPlayMode)
  const producerMode = usePlayerStore((s) => s.producerMode)
  const [modeMenuPoint, setModeMenuPoint] = useState<{ x: number; y: number } | null>(null)
  const openAddToPlaylist = usePlaylistDialogStore((s) => s.openAdd)
  const openSongMenu = useSongMenuStore((s) => s.open)
  const primaryColor = PRIMARY_COLOR_CSS_VAR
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

  const handleModeContextMenu = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.stopPropagation()
    setModeMenuPoint({ x: event.clientX, y: event.clientY })
  }, [])

  const handleCloseModeMenu = useCallback(() => setModeMenuPoint(null), [])

  const handleSelectPlayMode = useCallback(
    (mode: Parameters<typeof applyPlayMode>[0]) => {
      setModeMenuPoint(null)
      applyPlayMode(mode)
    },
    [applyPlayMode]
  )

  const handleToggleProducerMode = useCallback(async () => {
    setModeMenuPoint(null)
    const next = !usePlayerStore.getState().producerMode
    try {
      await usePlayerStore.getState().setProducerMode(next)
      toast.success(next ? '制作人模式已开启' : '制作人模式已关闭')
    } catch (error) {
      console.error('[切换制作人模式]', error)
      toast.error('切换制作人模式失败')
    }
  }, [])

  const handlePlayPrev = useCallback(() => {
    void playPrevWithFeedback()
  }, [])

  const handlePlayNext = useCallback(() => {
    void playNextWithFeedback()
  }, [])

  // 底栏左下角右键：阻止 WebView2 原生「将图像另存为 / 复制图像」菜单，
  // 改为与歌曲列表一致的全局歌曲右键菜单（加入歌单 / 喜欢 / 隐藏等）
  const handleLeftContextMenu = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      event.preventDefault()
      event.stopPropagation()
      if (!currentSong) return
      openSongMenu({
        songs: [currentSong],
        x: event.clientX,
        y: event.clientY,
      })
    },
    [currentSong, openSongMenu]
  )

  // 底栏按钮的点击脉冲环（比 .m3-state 的背景色变化更明确）
  const { flashClass, flashStyle, trigger } = usePressFlash()
  // 封面外框用布局尺寸做清晰缩放，避免 Windows 下 scale 放大位图时模糊
  const { ref: coverScaleRef, handlers: coverScaleHandlers } =
    useCrispHoverCover<HTMLButtonElement>({ hoverScale: 1.1, pressScale: 0.94 })

  // H1 修复：稳定引用，避免破坏 QueuePanel memo
  const handleCloseQueue = useCallback(() => setQueuePanelOpen(false), [setQueuePanelOpen])
  const handleOpenQueue = useCallback(() => setQueuePanelOpen(true), [setQueuePanelOpen])

  return (
    /* 底栏：整条铺满窗口宽度、贴底、直角 —— 用一条上边线与内容区分隔，
       不做悬浮圆角容器（那样会和左边栏显得割裂） */
    <div className="shrink-0">
      <div
        data-player-bar
        className={cn(
          'h-[76px] flex items-center justify-between bg-[var(--surface-1)] border-t border-[color:var(--hairline)] transition-[padding-left,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          // 左侧封面与侧栏保持同一轴线：
          // - 侧栏收起（68px 图标栏）：封面 48px 居中 → 左右各 10px，中心与图标列中心 34px 重合
          // - 侧栏展开（148px）：封面左缘对齐侧栏 Logo / 导航文字（20px）
          sidebarCollapsed ? 'pl-2.5' : 'pl-5',
          'pr-4'
        )}
        style={{
          ...(backgroundColor ? { backgroundColor } : {}),
          // 左侧内边距跟随侧栏 300ms 收起；专辑底色与全局 320ms 表面色通道对齐
          transition:
            'padding-left 300ms cubic-bezier(0.22, 1, 0.36, 1), background-color 320ms cubic-bezier(0.33, 0, 0.67, 1)',
        }}
        data-drag-region
      >
        {/* 左侧：专辑封面与右侧歌曲信息是两个独立可点击区域。
            封面保留 .pb-btn 的缩放 / 脉冲环互动，避免被合并成大按钮后图片失去反馈；
            右侧标题 / 歌手 / 当前歌词单独作为「打开歌词」按钮。 */}
        <div
          className="w-1/3 flex items-center gap-3 min-w-0"
          data-context-hint
          onContextMenu={handleLeftContextMenu}
        >
          <Tooltip label="打开歌词" align="left" className="shrink-0">
            <span className="pb-cover-frame flex h-12 w-12 shrink-0 items-center justify-center">
              <button
                ref={coverScaleRef}
                type="button"
                data-no-drag
                data-playerbar-cover
                {...coverScaleHandlers}
                onClick={() => {
                  trigger('cover')
                  onToggleLyrics?.()
                }}
                aria-label="打开歌词"
                className={cn(
                  'pb-btn pb-btn-cover crisp-cover-scale group relative w-12 h-12 rounded-[12px] overflow-hidden cursor-pointer',
                  'bg-white/5 border border-white/10 hover:border-white/30',
                  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/40',
                  flashClass('cover')
                )}
                style={flashStyle}
              >
                {cover ? (
                  <CrossfadeImage
                    src={coverDataUrl(cover) ?? ''}
                    alt={currentSong?.title || ''}
                    className="absolute inset-0 w-full h-full object-cover"
                    draggable={false}
                  />
                ) : (
                  <span className="w-full h-full flex items-center justify-center">
                    <svg className="w-6 h-6 text-zinc-600" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                    </svg>
                  </span>
                )}
              </button>
            </span>
          </Tooltip>
          <Tooltip label="打开歌词" align="left" className="min-w-0 flex-1">
            <button
              type="button"
              data-no-drag
              onClick={() => onToggleLyrics?.()}
              aria-label={`打开歌词：${currentSong?.title || '未在播放'}`}
              className={cn(
                'pb-song-info flex h-16 w-full min-w-0 cursor-pointer items-center gap-2 rounded-[12px] px-2 py-1.5 text-left',
                'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/40'
              )}
            >
              <span aria-hidden="true" className="pb-song-info-bg bg-white/[0.08]" />
              <span className="relative z-10 min-w-0 flex-1">
                {/* 切歌时整组淡入上移，避免标题 / 歌手瞬间硬切；同一首歌内不重复触发 */}
                <span key={currentSong?.path ?? 'empty'} className="pb-track-info-swap block">
                  <span className="block text-[13px] font-semibold text-white truncate leading-tight tracking-[-0.01em]">
                    {currentSong?.title || '未在播放'}
                  </span>
                  <span className="block text-[11px] truncate text-zinc-500 mt-1">
                    {currentSong?.artist || ''}
                  </span>
                </span>
                {/* 当前唱到的那一句歌词：只占一行，没有歌词时整行不渲染 */}
                {lyricLine && (
                  <span
                    key={lyricLine}
                    className="pb-lyric-line-swap mt-0.5 block max-w-full min-w-0 truncate text-[11px] leading-tight text-zinc-400"
                  >
                    {lyricLine}
                  </span>
                )}
              </span>
            </button>
          </Tooltip>
        </div>

        {/* 中间：播放控制 + 进度条。恢复 76px 底栏后整体向下轻移 3px，
            避免 44px 播放键贴住顶边，进度条仍收在底栏内 */}
        <div className="w-1/3 flex translate-y-[3px] flex-col items-center gap-1">
          <div className="flex items-center gap-2">
            <PlaybackControls
              isPlaying={isPlaying}
              playMode={playMode}
              onTogglePlay={togglePlay}
              onPlayPrev={handlePlayPrev}
              onPlayNext={handlePlayNext}
              onCycleMode={handleCycleMode}
              onModeContextMenu={IS_PRO_EDITION ? handleModeContextMenu : undefined}
            />
            <Tooltip label={isLiked ? '取消喜欢' : '添加到喜欢'}>
              <button
                // 传 true：正在播的歌可能来自「已隐藏」，点喜欢时一并取消隐藏，
                // 否则「我喜欢」列表（过滤隐藏歌）里看不到它
                onClick={() => {
                  trigger('like')
                  if (currentSong) void toggleSongLike(currentSong.path)
                }}
                className={cn('pb-btn p-2 rounded-full', flashClass('like'))}
                style={flashStyle}
                aria-label={isLiked ? '取消喜欢' : '添加到喜欢'}
                aria-pressed={isLiked}
              >
                <span aria-hidden="true" className="hit-proxy [--hit-expand:4px]" />
                <Heart
                  size={18}
                  fill={isLiked ? 'currentColor' : 'none'}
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
                if (currentSong) void toggleSongHidden(currentSong.path)
              }}
              className={cn('pb-btn p-2 rounded-full text-zinc-400', flashClass('hide'))}
              style={flashStyle}
              aria-label={isHidden ? '取消隐藏' : '隐藏歌曲'}
              aria-pressed={isHidden}
            >
              <span aria-hidden="true" className="hit-proxy [--hit-expand:3px]" />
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
              style={flashStyle}
              aria-label="把当前歌曲加入歌单"
              data-no-drag
            >
              <span aria-hidden="true" className="hit-proxy [--hit-expand:3px]" />
              <Plus size={18} />
            </button>
          </Tooltip>
          <Tooltip label="播放队列">
            <button
              onClick={() => {
                trigger('queue')
                handleOpenQueue()
              }}
              className={cn(
                'pb-btn p-2 rounded-full relative',
                showQueue ? 'text-white' : 'text-zinc-400',
                flashClass('queue')
              )}
              style={{
                ...(showQueue ? { backgroundColor: 'var(--primary-container)' } : {}),
                ...flashStyle,
              }}
              aria-label="播放队列"
              aria-expanded={showQueue}
              data-no-drag
            >
              <span aria-hidden="true" className="hit-proxy [--hit-expand:3px]" />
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
        {IS_PRO_EDITION && (
          <PlayModeMenu
            point={modeMenuPoint}
            playMode={playMode}
            producerMode={producerMode}
            onClose={handleCloseModeMenu}
            onSelectMode={handleSelectPlayMode}
            onToggleProducerMode={() => void handleToggleProducerMode()}
          />
        )}
      </div>
    </div>
  )
}

export default memo(PlayerBar)
