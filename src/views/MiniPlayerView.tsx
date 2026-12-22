import { useCallback, useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  Disc3,
  Heart,
  ListMusic,
  Maximize2,
  MicVocal,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react'
import { usePlayerStore } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerSettingsStore, usePlayQueueStore } from '../stores/playQueueStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { useMiniLyricsStore } from '../stores/miniLyricsStore'
import { useMiniQueueStore } from '../stores/miniQueueStore'
import { toggleMiniLyricsPanel } from '../stores/miniPanels'
import { useRetainedSongCover } from '../hooks/useSongCover'
import { useMiniWindowResize } from '../hooks/useMiniWindowResize'
import { MINI_QUEUE_GAP, MINI_QUEUE_PANEL_HEIGHT } from '../hooks/useMiniWindow'
import { MINI_RESIZE_HANDLES, type MiniResizeHandle } from '../utils/miniWindowResize'
import { useCurrentLyricWindow } from '../hooks/useCurrentLyricLine'
import { cn } from '../utils/cn'
import Tooltip from '../components/Tooltip'
import CrossfadeImage from '../components/CrossfadeImage'
import PlayModeIcon from '../components/player/PlayModeIcon'
import { isMacOS, isWindows } from '../utils/platform'
import { showMiniSongMenu } from '../utils/miniContextMenu'
import type { PlayMode } from '../types'

/** 与底栏 PlaybackControls 完全一致的四档播放模式：顺序 → 单曲循环 → 随机 → 随机热播 */
const PLAY_MODE_META: Record<PlayMode, { label: string; description?: string }> = {
  list: { label: '顺序播放' },
  loop: { label: '单曲循环' },
  shuffle: { label: '随机播放' },
  hot: { label: '随机热播', description: '增加高播放次数歌曲的权重' },
}

const RESIZE_HANDLE_CLASS: Record<MiniResizeHandle, string> = {
  n: 'left-4 right-4 top-0 h-2 cursor-ns-resize',
  s: 'left-4 right-4 bottom-0 h-2 cursor-ns-resize',
  w: 'left-0 top-4 bottom-4 w-2 cursor-ew-resize',
  e: 'right-0 top-4 bottom-4 w-2 cursor-ew-resize',
  nw: 'left-0 top-0 h-4 w-4 cursor-nwse-resize',
  ne: 'right-0 top-0 h-4 w-4 cursor-nesw-resize',
  sw: 'left-0 bottom-0 h-4 w-4 cursor-nesw-resize',
  se: 'right-0 bottom-0 h-4 w-4 cursor-nwse-resize',
}

interface MiniPlayerViewProps {
  /** 双击专辑封面或点右上角展开按钮时触发：退回正常模式 */
  onExit?: () => void
}

/** 悬浮控制按钮：hover 时才出现，白色半透明，圆角胶囊热区 */
const CONTROL_BTN =
  'm3-state gravity-press flex items-center justify-center rounded-full text-white/90 hover:text-white cursor-pointer'

/**
 * mini 模式：整个窗口只剩一张专辑图（网易云那种感觉）。
 *
 * 平时只有封面本身；鼠标移上去才浮出歌名、播放控制与一条细进度线。
 * 双击封面或点右上角展开按钮退回正常模式。
 * 右键使用系统原生菜单，菜单可超出 mini 窗口边界；菜单里可切换专辑底部的
 * 「正在播放」列表，列表开关与歌词开关一样会被记住。
 *
 * 窗口本身是透明的（见 useMiniWindow），圆角由这里的容器画，
 * 所以圆角之外能透出桌面 —— 看起来就是一张悬浮的专辑图。
 */
export default function MiniPlayerView({ onExit }: MiniPlayerViewProps) {
  const currentSong = usePlayerStore((s) => s.currentSong)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const togglePlay = usePlayerStore((s) => s.togglePlay)
  const playNext = usePlayerStore((s) => s.playNext)
  const playPrev = usePlayerStore((s) => s.playPrev)
  const playSongAtIndex = usePlayerStore((s) => s.playSongAtIndex)

  // 与底栏共用同一套四档播放模式（顺序 / 单曲循环 / 随机 / 随机热播），点击循环切换
  const playMode = usePlayerSettingsStore((s) => s.settings.playMode)
  const cyclePlayMode = usePlayQueueStore((s) => s.cyclePlayMode)
  const modeMeta = PLAY_MODE_META[playMode]
  const isModeActive = playMode !== 'list'

  // 「正在播放」列表：直接读取播放队列，点击任意一行即可切歌
  const queue = usePlayQueueStore((s) => s.queue)
  const queueIndex = usePlayQueueStore((s) => s.currentIndex)

  // 喜欢：与底栏一致，对隐藏歌曲点喜欢时一并取消隐藏（unhideWhenLiked=true）
  const toggleLike = useLibraryStore((s) => s.toggleLike)
  const isLiked = useLibraryStore((s) => (currentSong ? s.likedPaths.has(currentSong.path) : false))
  const primaryColor = useThemeStore(selectPrimaryColor)

  const { cover } = useRetainedSongCover(currentSong?.path, 'xlarge')
  const { startResize } = useMiniWindowResize()

  // 右键不弹 WebView 原生菜单（另存为 / 复制图像等），改用可超出 mini 窗口的原生歌曲菜单；
  // Windows mini 标题栏隐藏后，「最小化」也收进这里。
  const handleContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault()
      void showMiniSongMenu(currentSong ?? null, {
        x: event.clientX,
        y: event.clientY,
        ...(isWindows
          ? {
              onMinimize: () => {
                void getCurrentWindow()
                  .minimize()
                  .catch((err) => {
                    console.error('[mini] 最小化窗口失败:', err)
                  })
              },
            }
          : {}),
      })
    },
    [currentSong]
  )

  // 歌词 / 正在播放列表开关（共享 store，进入 mini 时恢复上次记忆）
  const showLyrics = useMiniLyricsStore((s) => s.open)
  const showQueue = useMiniQueueStore((s) => s.open)
  // 两个面板互斥；列表优先显示，避免异常状态下互相遮挡
  const showLyricsOverlay = showLyrics && !showQueue
  const lyricWindow = useCurrentLyricWindow(currentSong?.path, 1)

  // 进度线走 ref 直接改 DOM：currentTime 每 100ms 更新一次，
  // 订阅进 state 会让整个 mini 视图反复重渲染
  const progressRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const apply = () => {
      const el = progressRef.current
      if (!el) return
      const { currentTime, duration, currentSong: song } = usePlayerStore.getState()
      const total = duration || song?.duration || 0
      const percent = total > 0 ? Math.min(100, Math.max(0, (currentTime / total) * 100)) : 0
      el.style.transform = `scaleX(${percent / 100})`
    }
    apply()
    return usePlayerStore.subscribe(apply)
  }, [])

  // 打开列表时把当前歌曲滚到可视区域中间
  const queueListRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!showQueue) return
    const scrollCurrent = () => {
      const current = queueListRef.current?.querySelector<HTMLElement>(
        '[data-queue-current="true"]'
      )
      if (current && typeof current.scrollIntoView === 'function') {
        current.scrollIntoView({ block: 'center' })
      }
    }
    if (typeof window.requestAnimationFrame === 'function') {
      const frame = window.requestAnimationFrame(scrollCurrent)
      return () => window.cancelAnimationFrame(frame)
    }
    scrollCurrent()
  }, [showQueue, queueIndex, queue.length])

  const title = currentSong?.title || '未在播放'
  const subtitle = currentSong?.artist || ''

  return (
    <div
      className="relative h-screen w-screen select-none overflow-hidden bg-transparent"
      data-drag-region
      onContextMenu={handleContextMenu}
    >
      {/* 专辑框：固定正方形，位于窗口顶部；悬浮控制 / 歌词 / 进度线都在框内 */}
      <div
        className={cn(
          'group relative aspect-square w-full flex-shrink-0 overflow-hidden',
          isMacOS ? 'rounded-[18px]' : 'rounded-none',
          'bg-[var(--surface-2)]'
        )}
        data-mini-album-frame
        data-context-hint
      >
        {/* 封面铺满整个专辑框；双击退回正常模式 */}
        <div
          className="relative h-full w-full cursor-pointer overflow-hidden"
          onDoubleClick={onExit}
          title={onExit ? '双击返回正常模式' : undefined}
          aria-label={onExit ? '双击专辑封面返回正常模式' : undefined}
        >
          {cover ? (
            <CrossfadeImage
              src={`data:image/jpeg;base64,${cover}`}
              alt={title}
              className="absolute inset-0 h-full w-full object-cover"
              draggable={false}
            />
          ) : (
            <div
              className="flex h-full w-full items-center justify-center"
              style={{
                background:
                  'linear-gradient(145deg, color-mix(in srgb, var(--primary-color) 26%, var(--surface-2)), var(--surface-2) 72%)',
              }}
            >
              <Disc3 size={72} strokeWidth={1.5} style={{ color: 'var(--on-primary-container)' }} />
            </div>
          )}
        </div>

        {/* mini 模式关闭了系统原生边缘缩放：8 个透明热区接管拖拽，全程只按正方形等比缩放。
          z-5 位于封面之上、hover 浮层（z-10）之下，浮层按钮仍可直接点击。 */}
        {MINI_RESIZE_HANDLES.map((handle) => (
          <div
            key={handle}
            data-no-drag
            data-mini-resize-handle={handle}
            aria-hidden="true"
            onPointerDown={(e) => startResize(handle, e)}
            onMouseDown={(e) => e.stopPropagation()}
            className={cn(
              'absolute z-[5] touch-none transition-colors hover:bg-white/15',
              RESIZE_HANDLE_CLASS[handle]
            )}
          />
        ))}

        {/* hover 才出现的浮层：上=歌名 + 展开，下=播放控制 */}
        <div
          className={cn(
            'pointer-events-none absolute inset-0 z-10 flex flex-col justify-between',
            'bg-gradient-to-b from-black/60 via-black/10 to-black/70',
            'opacity-0 transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
            'group-hover:opacity-100'
          )}
        >
          <div className="flex items-start gap-2 p-3">
            {/* macOS 左侧留出交通灯位置；Windows 原生标题栏在窗口上方，不占内容区 */}
            <div className={cn('min-w-0 flex-1', isMacOS && 'pl-16')}>
              <p className="truncate text-[12px] font-semibold text-white" title={title}>
                {title}
              </p>
              {subtitle && (
                <p className="truncate text-[11px] text-white/70" title={subtitle}>
                  {subtitle}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleMiniLyricsPanel}
                className={cn(
                  CONTROL_BTN,
                  'pointer-events-auto h-7 w-7 backdrop-blur-sm',
                  showLyrics ? 'bg-white/35 text-white' : 'bg-black/35'
                )}
                aria-label="歌词"
                aria-pressed={showLyrics}
                title={showLyrics ? '隐藏歌词' : '显示歌词'}
              >
                <MicVocal size={14} />
              </button>
              {onExit && (
                <button
                  type="button"
                  onClick={onExit}
                  className={cn(
                    CONTROL_BTN,
                    'pointer-events-auto h-7 w-7 bg-black/35 backdrop-blur-sm'
                  )}
                  aria-label="返回正常模式"
                  title="返回正常模式"
                >
                  <Maximize2 size={14} />
                </button>
              )}
            </div>
          </div>

          {/* 开启歌词时控制条上移，给底部三行歌词留出空间；正在播放列表已在框外，不再遮挡控制条 */}
          <div
            className={cn(
              'flex items-center justify-center gap-2 transition-[padding,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
              showLyricsOverlay ? 'pb-[104px]' : 'pb-4'
            )}
          >
            <Tooltip
              label={modeMeta.label}
              description={modeMeta.description}
              descriptionDelay={500}
            >
              <button
                type="button"
                onClick={cyclePlayMode}
                className={cn(
                  CONTROL_BTN,
                  'pointer-events-auto h-9 w-9',
                  isModeActive && 'bg-white/20 text-white'
                )}
                style={
                  isModeActive
                    ? { backgroundColor: 'var(--primary-container-strong)', color: primaryColor }
                    : undefined
                }
                aria-label={modeMeta.label}
              >
                <PlayModeIcon mode={playMode} size={17} />
              </button>
            </Tooltip>
            <button
              type="button"
              onClick={() => void playPrev()}
              className={cn(CONTROL_BTN, 'pointer-events-auto h-9 w-9')}
              aria-label="上一首"
              title="上一首"
            >
              <SkipBack size={18} fill="currentColor" />
            </button>
            <button
              type="button"
              onClick={() => void togglePlay()}
              className={cn(
                CONTROL_BTN,
                'pointer-events-auto h-11 w-11 bg-white/15 backdrop-blur-sm'
              )}
              aria-label={isPlaying ? '暂停' : '播放'}
              title={isPlaying ? '暂停' : '播放'}
            >
              {isPlaying ? (
                <Pause size={20} fill="currentColor" />
              ) : (
                <Play size={20} fill="currentColor" className="ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void playNext()}
              className={cn(CONTROL_BTN, 'pointer-events-auto h-9 w-9')}
              aria-label="下一首"
              title="下一首"
            >
              <SkipForward size={18} fill="currentColor" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (currentSong) void toggleLike(currentSong.path, true)
              }}
              className={cn(CONTROL_BTN, 'pointer-events-auto h-9 w-9', isLiked && 'bg-white/30')}
              aria-label={isLiked ? '取消喜欢' : '添加到喜欢'}
              aria-pressed={isLiked}
              title={isLiked ? '取消喜欢' : '添加到喜欢'}
            >
              <Heart
                size={18}
                fill={isLiked ? primaryColor : 'none'}
                style={isLiked ? { color: primaryColor } : undefined}
              />
            </button>
          </div>
        </div>

        {/* 三行歌词：开启后常驻在专辑底部（不随 hover 显隐）。
          当前句高亮并允许换行，避免长歌词被截断；上下句弱化显示 */}
        {showLyricsOverlay && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-5 pt-8 pb-3">
            {lyricWindow.lines.length === 0 ? (
              <p className="text-center text-[12px] font-medium text-white/80 drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
                暂无歌词
              </p>
            ) : (
              <div role="list" aria-label="歌词" className="flex flex-col items-center gap-1">
                {lyricWindow.lines.map((line, i) => {
                  const active = i === lyricWindow.activeIndex
                  return (
                    <p
                      key={`${i}-${line}`}
                      role="listitem"
                      className={cn(
                        'max-w-full whitespace-normal break-words text-center leading-snug drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)] [text-wrap:balance]',
                        active
                          ? 'text-[12px] font-semibold text-white'
                          : 'text-[11px] font-medium text-white/55'
                      )}
                    >
                      {line}
                    </p>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* 细进度线：常驻，不打扰 */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[2px] bg-white/15">
          <div
            ref={progressRef}
            className="h-full w-full origin-left scale-x-0 bg-white/80 transition-transform duration-200 ease-linear"
          />
        </div>
      </div>

      {/* 正在播放列表：显示在专辑框正下方，不再占用专辑框内部空间 */}
      {showQueue && (
        <div
          data-no-drag
          data-mini-queue-panel
          className="flex w-full flex-shrink-0 flex-col overflow-hidden rounded-[16px] border border-white/15 bg-[rgba(16,16,22,0.94)] shadow-[0_18px_40px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl"
          style={{ height: MINI_QUEUE_PANEL_HEIGHT, marginTop: MINI_QUEUE_GAP }}
        >
          <div className="flex h-9 flex-shrink-0 items-center justify-between gap-2 px-3">
            <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-white/85">
              <ListMusic size={13} className="flex-shrink-0 text-white/60" />
              <span className="truncate">正在播放</span>
              <span className="flex-shrink-0 text-[10px] font-medium tabular-nums text-white/40">
                {queue.length} 首
              </span>
            </div>
            <button
              type="button"
              data-no-drag
              onClick={() => useMiniQueueStore.getState().setOpen(false)}
              aria-label="隐藏正在播放列表"
              title="隐藏正在播放列表"
              className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <X size={13} />
            </button>
          </div>
          <div
            ref={queueListRef}
            role="list"
            aria-label="正在播放列表"
            className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2 [scrollbar-width:thin]"
          >
            {queue.length === 0 ? (
              <p className="px-2 py-5 text-center text-[11px] text-white/45">播放队列为空</p>
            ) : (
              queue.map((song, index) => {
                const active =
                  index === queueIndex || (queueIndex < 0 && song.path === currentSong?.path)
                return (
                  <button
                    key={`${song.path}-${index}`}
                    type="button"
                    role="listitem"
                    data-no-drag
                    data-queue-current={active ? 'true' : undefined}
                    onClick={() => void playSongAtIndex(index)}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60',
                      active ? 'text-white' : 'text-white/80 hover:bg-white/10 hover:text-white'
                    )}
                    style={
                      active
                        ? {
                            backgroundColor:
                              'color-mix(in srgb, var(--primary-color) 20%, rgba(255,255,255,0.10))',
                          }
                        : undefined
                    }
                  >
                    <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center text-[10px] font-semibold tabular-nums text-white/40">
                      {active ? (
                        <Play
                          size={9}
                          fill="currentColor"
                          style={{ color: primaryColor }}
                          aria-hidden="true"
                        />
                      ) : (
                        index + 1
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          'block truncate text-[11.5px] leading-tight',
                          active ? 'font-semibold text-white' : 'font-medium text-white/78'
                        )}
                      >
                        {song.title}
                      </span>
                      <span className="mt-0.5 block truncate text-[10px] leading-tight text-white/42">
                        {song.artist || '未知歌手'}
                      </span>
                    </span>
                    {active && (
                      <span
                        className="flex-shrink-0 text-[9px] font-bold tracking-[0.08em]"
                        style={{ color: primaryColor }}
                      >
                        播放中
                      </span>
                    )}
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}
