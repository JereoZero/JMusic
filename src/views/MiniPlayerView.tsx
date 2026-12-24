import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  Disc3,
  Heart,
  ListMusic,
  Maximize2,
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
import { prewarmMiniPopup, hideMiniPopup } from '../utils/miniPopup'
import { getCachedMiniControlBlur, preblurMiniControlCover } from '../utils/miniControlBlur'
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

/** 鼠标停留多久后在歌名 / 歌手下方追加「双击返回」提示 */
export const MINI_EXIT_HINT_DELAY_MS = 2500

/** 鼠标在标题区域停留多久后，若歌名 / 歌手被截断则弹出完整信息 */
export const MINI_TITLE_TIP_DELAY_MS = 300

/** macOS 窗口当前是否处于可交互的前台状态（未被隐藏 / 失焦） */
function isMacWindowActive(): boolean {
  if (typeof document === 'undefined') return true
  if (document.hidden) return false
  if (document.documentElement.dataset.windowInactive === 'true') return false
  return typeof document.hasFocus === 'function' ? document.hasFocus() : true
}

/** 悬浮控制按钮：hover 时才出现，白色半透明，圆角胶囊热区 */
const CONTROL_BTN =
  'm3-state gravity-press flex items-center justify-center rounded-full text-white/90 hover:text-white cursor-pointer'

/**
 * 暂停 / 返回的玻璃叠层：不加左上角白色高光块（容易显得发白、像贴纸），
 * 改用低透明度玻璃色 + 方向性边缘内描边（上亮、左次之、右下更弱），
 * 模拟桌面小组件那种液态玻璃的受光边缘，让预模糊底图自然透出封面颜色。
 */
function MiniGlassHighlights() {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-full"
      style={{
        background:
          'linear-gradient(180deg, rgba(255,255,255,0.075) 0%, rgba(255,255,255,0.018) 46%, rgba(255,255,255,0.055) 100%)',
        boxShadow: [
          'inset 0 1px 0.5px rgba(255,255,255,0.52)',
          'inset 1px 0 0.5px rgba(255,255,255,0.22)',
          'inset 0 -1px 1px rgba(255,255,255,0.13)',
          'inset -1px 0 1px rgba(255,255,255,0.08)',
          'inset 0 0 0 1px rgba(255,255,255,0.045)',
          'inset 0 -8px 14px rgba(0,0,0,0.12)',
        ].join(', '),
      }}
    />
  )
}

/**
 * mini 模式：整个窗口只剩一张专辑图（网易云那种感觉）。
 *
 * 平时只有封面本身；鼠标移上去才浮出歌名、播放控制与一条细进度线。
 * 双击封面或点右上角展开按钮退回正常模式。
 * 右键使用系统原生菜单，菜单可超出 mini 窗口边界；菜单里可切换专辑底部的
 * 「正在播放列表」面板，列表开关与歌词开关一样会被记住。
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

  // Windows mini 右键菜单常驻弹窗：进入 mini 就后台预创建，右键时只需事件更新并 show
  useEffect(() => {
    if (!isWindows) return
    void prewarmMiniPopup()
    return () => {
      void hideMiniPopup()
    }
  }, [])

  // 右键不弹 WebView 原生菜单（另存为 / 复制图像等），改用可超出 mini 窗口的原生歌曲菜单；
  // Windows mini 标题栏隐藏后，「最小化」也收进这里。
  const handleContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault()
      void showMiniSongMenu(currentSong ?? null, {
        x: event.clientX,
        y: event.clientY,
        ...(onExit ? { onBackToMain: onExit } : {}),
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
    [currentSong, onExit]
  )

  // 歌词 / 正在播放列表开关（共享 store，进入 mini 时恢复上次记忆）
  const showLyrics = useMiniLyricsStore((s) => s.open)
  const showQueue = useMiniQueueStore((s) => s.open)
  // 两个面板互斥；列表优先显示，避免异常状态下互相遮挡
  const showLyricsOverlay = showLyrics && !showQueue
  const lyricWindow = useCurrentLyricWindow(currentSong?.path, 1)

  // 暂停 / 右上角返回按钮的毛玻璃：不在 hover 时临时做 backdrop-filter（WebKit 首次会闪黑灰），
  // 而是在封面就绪后立即把模糊封面预计算成小图；鼠标还没靠近按钮时素材就已备好，hover 只过渡 opacity。
  const [controlBlur, setControlBlur] = useState<string | null>(() =>
    cover ? getCachedMiniControlBlur(cover) : null
  )
  useEffect(() => {
    if (!cover) {
      setControlBlur(null)
      return
    }
    const cached = getCachedMiniControlBlur(cover)
    if (cached) {
      setControlBlur(cached)
      return
    }
    setControlBlur(null)
    let cancelled = false
    void preblurMiniControlCover(cover).then((url) => {
      if (!cancelled && url) setControlBlur(url)
    })
    return () => {
      cancelled = true
    }
  }, [cover])

  // 蒙版圆严格贴合按钮圆角（暂停 44px 半径 22px、返回 28px 半径 14px），不向外扩散模糊光晕。
  // 只在鼠标靠近对应按钮时才亮起该按钮的预模糊层，不再整张封面悬停就同时糊两块。
  const pauseCenterBottom = showLyricsOverlay ? 96 + 22 : 16 + 22
  const pauseBlurMask = `radial-gradient(circle 22px at 50% calc(100% - ${pauseCenterBottom}px), rgba(0,0,0,1) 0%, rgba(0,0,0,1) 95%, rgba(0,0,0,0.9) 98%, transparent 100%)`
  const returnBlurMask =
    'radial-gradient(circle 14px at calc(100% - 26px) 26px, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 95%, rgba(0,0,0,0.9) 98%, transparent 100%)'
  const pauseButtonRef = useRef<HTMLButtonElement>(null)
  const returnButtonRef = useRef<HTMLButtonElement>(null)
  const [nearPause, setNearPause] = useState(false)
  const [nearReturn, setNearReturn] = useState(false)
  // macOS 台前调度把 mini 收到侧边缩略图后，WebKit 仍可能把鼠标移动 / hover 派发进来。
  // 此时窗口已经不是 key window；暂停所有悬停反应，等重新激活窗口后再恢复，避免侧边缩略图里
  // 还跟着鼠标亮控制条 / 触发就近模糊，也避免点击缩略图时误点到隐藏按钮。
  const [macWindowInactive, setMacWindowInactive] = useState(
    () => isMacOS && typeof document !== 'undefined' && !isMacWindowActive()
  )
  const syncWindowHoverActive = useCallback(() => {
    if (!isMacOS) return true
    const active = isMacWindowActive()
    setMacWindowInactive((prev) => (prev === !active ? prev : !active))
    return active
  }, [])
  const handleFramePointerMove = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (!syncWindowHoverActive()) {
        setNearPause(false)
        setNearReturn(false)
        return
      }
      const isNear = (el: HTMLButtonElement | null, extraRadius: number) => {
        if (!el) return false
        const rect = el.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return false
        const cx = rect.left + rect.width / 2
        const cy = rect.top + rect.height / 2
        const radius = Math.max(rect.width, rect.height) / 2 + extraRadius
        const dx = event.clientX - cx
        const dy = event.clientY - cy
        return dx * dx + dy * dy <= radius * radius
      }
      const pauseNear = isNear(pauseButtonRef.current, 32)
      const returnNear = isNear(returnButtonRef.current, 28)
      setNearPause((prev) => (prev === pauseNear ? prev : pauseNear))
      setNearReturn((prev) => (prev === returnNear ? prev : returnNear))
    },
    [syncWindowHoverActive]
  )
  useEffect(() => {
    if (!isMacOS) return
    const sync = () => {
      syncWindowHoverActive()
    }
    sync()
    window.addEventListener('focus', sync)
    window.addEventListener('blur', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      window.removeEventListener('focus', sync)
      window.removeEventListener('blur', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [syncWindowHoverActive])

  // 进度线走 ref 直接改 DOM：currentTime 每 250ms 由后端进度事件更新一次（不做 CSS 过渡，避免主线程逐帧重算），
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

  // 标题区域被截断时，悬停停留一小会儿弹出完整歌名与歌手
  const [showFullTitleTip, setShowFullTitleTip] = useState(false)
  const titleRef = useRef<HTMLParagraphElement>(null)
  const subtitleRef = useRef<HTMLParagraphElement>(null)
  const titleHoveredRef = useRef(false)
  const titleTipTimerRef = useRef<number | null>(null)
  const clearTitleTipTimer = useCallback(() => {
    if (titleTipTimerRef.current !== null) {
      window.clearTimeout(titleTipTimerRef.current)
      titleTipTimerRef.current = null
    }
  }, [])
  const scheduleTitleTipCheck = useCallback(() => {
    clearTitleTipTimer()
    titleTipTimerRef.current = window.setTimeout(() => {
      titleTipTimerRef.current = null
      if (!titleHoveredRef.current) return
      const titleEl = titleRef.current
      const subtitleEl = subtitleRef.current
      const truncated =
        Boolean(titleEl && titleEl.scrollWidth > titleEl.clientWidth + 1) ||
        Boolean(subtitleEl && subtitleEl.scrollWidth > subtitleEl.clientWidth + 1)
      setShowFullTitleTip(truncated)
    }, MINI_TITLE_TIP_DELAY_MS)
  }, [clearTitleTipTimer])
  const hideFullTitleTip = useCallback(() => {
    titleHoveredRef.current = false
    clearTitleTipTimer()
    setShowFullTitleTip(false)
  }, [clearTitleTipTimer])
  const handleTitleMouseEnter = useCallback(() => {
    if (!syncWindowHoverActive()) return
    titleHoveredRef.current = true
    setShowFullTitleTip(false)
    scheduleTitleTipCheck()
  }, [scheduleTitleTipCheck, syncWindowHoverActive])
  useEffect(() => clearTitleTipTimer, [clearTitleTipTimer])
  // 指针仍停在歌名区域时切歌 / 歌名更新：重新检测截断并刷新完整信息提示，
  // 不能只隐藏提示，否则 mouseenter 不会再次触发，悬停显示会消失
  useEffect(() => {
    if (!titleHoveredRef.current) {
      setShowFullTitleTip(false)
      return
    }
    setShowFullTitleTip(false)
    scheduleTitleTipCheck()
  }, [title, subtitle, scheduleTitleTipCheck])

  // 鼠标停留在 mini 上：先显示歌名 / 歌手，停留一段时间后再显示「双击返回」
  const [showExitHint, setShowExitHint] = useState(false)
  const exitHintTimerRef = useRef<number | null>(null)
  const clearExitHintTimer = useCallback(() => {
    if (exitHintTimerRef.current !== null) {
      window.clearTimeout(exitHintTimerRef.current)
      exitHintTimerRef.current = null
    }
  }, [])
  const handleMiniMouseEnter = useCallback(() => {
    if (!syncWindowHoverActive()) return
    clearExitHintTimer()
    setShowExitHint(false)
    if (!onExit) return
    exitHintTimerRef.current = window.setTimeout(() => {
      exitHintTimerRef.current = null
      setShowExitHint(true)
    }, MINI_EXIT_HINT_DELAY_MS)
  }, [clearExitHintTimer, onExit, syncWindowHoverActive])
  const handleMiniMouseLeave = useCallback(() => {
    clearExitHintTimer()
    setShowExitHint(false)
    hideFullTitleTip()
    setNearPause(false)
    setNearReturn(false)
  }, [clearExitHintTimer, hideFullTitleTip])
  useEffect(() => clearExitHintTimer, [clearExitHintTimer])
  // 窗口失焦 / 被台前调度收回时把所有悬停状态清空：恢复后必须重新移动鼠标才会触发，
  // 不会残留上一次悬停时的控制条、就近模糊或「双击返回」提示。
  useEffect(() => {
    if (!macWindowInactive) return
    clearExitHintTimer()
    setShowExitHint(false)
    setNearPause(false)
    setNearReturn(false)
    titleHoveredRef.current = false
    clearTitleTipTimer()
    setShowFullTitleTip(false)
  }, [macWindowInactive, clearExitHintTimer, clearTitleTipTimer])

  return (
    <div
      className="relative h-screen w-screen select-none overflow-hidden bg-transparent"
      data-drag-region
      data-mini-player-root
      data-mini-hover-paused={macWindowInactive ? 'true' : undefined}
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
        onMouseEnter={handleMiniMouseEnter}
        onMouseLeave={handleMiniMouseLeave}
        onMouseMove={handleFramePointerMove}
      >
        {/* 封面铺满整个专辑框；双击退回正常模式 */}
        <div
          className="relative h-full w-full cursor-pointer overflow-hidden"
          onDoubleClick={onExit}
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

        {/* 后台预计算的悬浮按钮毛玻璃层：分别跟随暂停 / 右上角返回按钮的就近悬停；
           只过渡 opacity（200ms），不在交互时触发 backdrop-filter，模糊由后台提前算好 */}
        {controlBlur && (
          <>
            <div
              aria-hidden="true"
              data-mini-control-blur="pause"
              className={cn(
                'pointer-events-none absolute inset-0 z-[9] bg-cover bg-center transition-opacity duration-200 ease-out',
                nearPause ? 'opacity-100' : 'opacity-0'
              )}
              style={{
                backgroundImage: `url(${controlBlur})`,
                WebkitMaskImage: pauseBlurMask,
                maskImage: pauseBlurMask,
                WebkitMaskRepeat: 'no-repeat',
                maskRepeat: 'no-repeat',
              }}
            />
            {onExit && (
              <div
                aria-hidden="true"
                data-mini-control-blur="return"
                className={cn(
                  'pointer-events-none absolute inset-0 z-[9] bg-cover bg-center transition-opacity duration-200 ease-out',
                  nearReturn ? 'opacity-100' : 'opacity-0'
                )}
                style={{
                  backgroundImage: `url(${controlBlur})`,
                  WebkitMaskImage: returnBlurMask,
                  maskImage: returnBlurMask,
                  WebkitMaskRepeat: 'no-repeat',
                  maskRepeat: 'no-repeat',
                }}
              />
            )}
          </>
        )}

        {/* hover 才出现的浮层：上=歌名 + 展开，下=播放控制 */}
        <div
          data-mini-hover-layer
          className={cn(
            'pointer-events-none absolute inset-0 z-10 flex flex-col justify-between',
            'bg-gradient-to-b from-black/60 via-black/10 to-black/70',
            'opacity-0 transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
            'group-hover:opacity-100'
          )}
        >
          <div className="flex items-start gap-2 p-3">
            {/* macOS 左侧留出交通灯位置并右移一点，避免第三个系统键与歌名挤在一起 */}
            <div
              className={cn('pointer-events-auto min-w-0 flex-1', isMacOS && 'pl-20')}
              data-mini-title-area
              onMouseEnter={handleTitleMouseEnter}
              onMouseLeave={hideFullTitleTip}
              onDoubleClick={onExit}
            >
              <p ref={titleRef} className="truncate text-[12px] font-semibold text-white">
                {title}
              </p>
              {subtitle && (
                <p ref={subtitleRef} className="truncate text-[11px] text-white/70">
                  {subtitle}
                </p>
              )}
              {showExitHint && onExit && (
                <p
                  data-mini-exit-hint
                  className="mt-0.5 truncate text-[10px] font-medium text-white/72"
                >
                  双击返回
                </p>
              )}
            </div>
            {onExit && (
              <div className="flex items-center gap-1.5">
                <Tooltip
                  label="返回正常模式"
                  side="bottom"
                  align="right"
                  disabled={macWindowInactive}
                >
                  <button
                    type="button"
                    onClick={onExit}
                    ref={returnButtonRef}
                    className={cn(
                      CONTROL_BTN,
                      'hit-expand [--hit-expand:3px] pointer-events-auto relative h-7 w-7 bg-black/10',
                      'shadow-[0_10px_24px_rgba(0,0,0,0.44),0_2px_6px_rgba(0,0,0,0.30)]'
                    )}
                    aria-label="返回正常模式"
                  >
                    <MiniGlassHighlights />
                    <Maximize2 size={14} className="relative z-[1]" />
                  </button>
                </Tooltip>
              </div>
            )}
          </div>

          {/* 开启歌词时控制条下移并居中于专辑框（pb-24 让按钮行中心贴近画框中心），底部仍给三行歌词留出空间；
              所有底部控制统一使用上方 Tooltip；正在播放列表已在框外，不再遮挡控制条 */}
          <div
            data-mini-controls
            className={cn(
              'flex items-center justify-center gap-2 transition-[padding,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
              showLyricsOverlay ? 'pb-24' : 'pb-4'
            )}
          >
            <Tooltip
              label={modeMeta.label}
              description={modeMeta.description}
              descriptionDelay={500}
              side="top"
              disabled={macWindowInactive}
            >
              <button
                type="button"
                onClick={cyclePlayMode}
                className={cn(
                  CONTROL_BTN,
                  'hit-expand [--hit-expand:4px] pointer-events-auto h-9 w-9',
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
            <Tooltip label="上一首" side="top" disabled={macWindowInactive}>
              <button
                type="button"
                onClick={() => void playPrev()}
                className={cn(
                  CONTROL_BTN,
                  'hit-expand [--hit-expand:4px] pointer-events-auto h-9 w-9'
                )}
                aria-label="上一首"
              >
                <SkipBack size={18} fill="currentColor" />
              </button>
            </Tooltip>
            <Tooltip label={isPlaying ? '暂停' : '播放'} side="top" disabled={macWindowInactive}>
              <button
                type="button"
                ref={pauseButtonRef}
                onClick={() => void togglePlay()}
                className={cn(
                  CONTROL_BTN,
                  'pointer-events-auto relative h-11 w-11 bg-black/10',
                  'shadow-[0_12px_28px_rgba(0,0,0,0.46),0_2px_6px_rgba(0,0,0,0.30)]'
                )}
                aria-label={isPlaying ? '暂停' : '播放'}
              >
                <MiniGlassHighlights />
                {isPlaying ? (
                  <Pause size={20} fill="currentColor" className="relative z-[1]" />
                ) : (
                  <Play size={20} fill="currentColor" className="relative z-[1] ml-0.5" />
                )}
              </button>
            </Tooltip>
            <Tooltip label="下一首" side="top" disabled={macWindowInactive}>
              <button
                type="button"
                onClick={() => void playNext()}
                className={cn(
                  CONTROL_BTN,
                  'hit-expand [--hit-expand:4px] pointer-events-auto h-9 w-9'
                )}
                aria-label="下一首"
              >
                <SkipForward size={18} fill="currentColor" />
              </button>
            </Tooltip>
            <Tooltip
              label={isLiked ? '取消喜欢' : '添加到喜欢'}
              side="top"
              disabled={macWindowInactive}
            >
              <button
                type="button"
                onClick={() => {
                  if (currentSong) void toggleLike(currentSong.path, true)
                }}
                className={cn(
                  CONTROL_BTN,
                  'hit-expand [--hit-expand:4px] pointer-events-auto h-9 w-9',
                  isLiked && 'bg-white/30'
                )}
                aria-label={isLiked ? '取消喜欢' : '添加到喜欢'}
                aria-pressed={isLiked}
              >
                <Heart
                  size={18}
                  fill={isLiked ? primaryColor : 'none'}
                  style={isLiked ? { color: primaryColor } : undefined}
                />
              </button>
            </Tooltip>
          </div>
        </div>

        {/* 标题被折叠时悬停弹出的完整歌名 / 歌手 */}
        {showFullTitleTip && (
          <div
            data-mini-full-title-tip
            className="pointer-events-none absolute inset-x-3 top-14 z-30 rounded-xl border border-white/10 bg-black/80 px-2.5 py-2 shadow-[0_10px_24px_-12px_rgba(0,0,0,0.95)]"
          >
            <p className="whitespace-normal break-words text-[11px] font-semibold leading-snug text-white">
              {title}
            </p>
            {subtitle && (
              <p className="mt-0.5 whitespace-normal break-words text-[10px] leading-snug text-white/70">
                {subtitle}
              </p>
            )}
          </div>
        )}

        {/* 三行歌词：开启后常驻在专辑底部（不随 hover 显隐）。
          不加毛玻璃或底框，只把底部过渡阴影加深并给文字叠两层黑色阴影，
          保证亮色封面上白字清晰，同时保持封面干净；当前句高亮并允许换行 */}
        {showLyricsOverlay && (
          <div
            data-mini-lyrics
            className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/95 via-black/62 via-40% to-transparent px-4 pt-14 pb-3.5"
          >
            {lyricWindow.lines.length === 0 ? (
              <p className="text-center text-[12px] font-medium text-white/92 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] drop-shadow-[0_0_10px_rgba(0,0,0,0.8)]">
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
                        'max-w-full whitespace-normal break-words text-center leading-snug [text-wrap:balance]',
                        'drop-shadow-[0_1px_4px_rgba(0,0,0,0.98)] drop-shadow-[0_0_12px_rgba(0,0,0,0.85)]',
                        active
                          ? 'text-[12.5px] font-semibold text-white'
                          : 'text-[11.5px] font-medium text-white/85'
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

        {/* 细进度线：常驻，默认压低亮度避免抢封面；鼠标进入专辑框附近时恢复清晰 */}
        <div
          data-mini-progress
          className={cn(
            'pointer-events-none absolute inset-x-3 bottom-2 z-20 h-[3px] overflow-hidden rounded-full bg-white/10',
            'opacity-40 transition-opacity duration-300 ease-out group-hover:opacity-100'
          )}
        >
          <div
            ref={progressRef}
            className="h-full w-full origin-left scale-x-0 rounded-full bg-white/75 group-hover:bg-white/90"
          />
        </div>
      </div>

      {/* 正在播放列表：显示在专辑框正下方，不再占用专辑框内部空间 */}
      {showQueue && (
        <div
          data-no-drag
          data-mini-queue-panel
          className="theme-overlay flex w-full flex-shrink-0 flex-col overflow-hidden rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-1)] shadow-[0_18px_40px_-20px_rgba(0,0,0,0.9)]"
          style={{
            height: MINI_QUEUE_PANEL_HEIGHT,
            marginTop: MINI_QUEUE_GAP,
            textShadow: '0 1px 2px rgba(0, 0, 0, 0.55), 0 2px 6px rgba(0, 0, 0, 0.35)',
          }}
        >
          <div className="flex h-9 flex-shrink-0 items-center justify-between gap-2 px-3">
            <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-white/85">
              <ListMusic size={13} className="flex-shrink-0 text-white/60" />
              <span className="truncate">正在播放列表</span>
              <span className="flex-shrink-0 text-[10px] font-medium tabular-nums text-white/58">
                {queue.length} 首
              </span>
            </div>
            <Tooltip label="隐藏正在播放列表" side="top" align="right" disabled={macWindowInactive}>
              <button
                type="button"
                data-no-drag
                onClick={() => useMiniQueueStore.getState().setOpen(false)}
                aria-label="隐藏正在播放列表"
                className="hit-expand [--hit-expand:4px] flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
              >
                <X size={13} />
              </button>
            </Tooltip>
          </div>
          <div
            ref={queueListRef}
            role="list"
            aria-label="正在播放列表"
            className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2 [scrollbar-width:thin]"
          >
            {queue.length === 0 ? (
              <p className="px-2 py-5 text-center text-[11px] text-white/62">播放队列为空</p>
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
                    <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center text-[10px] font-semibold tabular-nums text-white/58">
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
                      <span className="mt-0.5 block truncate text-[10px] leading-tight text-white/58">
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
