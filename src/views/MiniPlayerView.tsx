import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { coverDataUrl } from '../utils/coverImage'
import { APP_CONFIG } from '../config'
import { PRIMARY_COLOR_CSS_VAR } from '../config/themes'
import { Disc3, Heart } from 'lucide-react'
import { usePlayerStore } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import {
  ensurePlayQueueHydrated,
  usePlayerSettingsStore,
  usePlayQueueStore,
} from '../stores/playQueueStore'
import { useMiniLyricsStore } from '../stores/miniLyricsStore'
import { useMiniQueueStore } from '../stores/miniQueueStore'
import { useRetainedSongCover } from '../hooks/useSongCover'
import { resolveSongAlbumCoverPath } from '../utils/albumCoverCache'
import { useMiniWindowResize } from '../hooks/useMiniWindowResize'
import { useMacWindowHoverState } from '../hooks/useMacWindowHoverState'
import { useMiniSongContextMenu } from '../hooks/useMiniSongContextMenu'
import {
  MINI_ALBUM_FRAME_RADIUS_CLASS,
  MINI_HINT_PLATFORM_CLASS,
  MINI_TITLE_AREA_PLATFORM_CLASS,
} from '../utils/miniPlayerPlatform'
import { MINI_RESIZE_HANDLES } from '../utils/miniWindowResize'
import { useCurrentLyricWindow } from '../hooks/useCurrentLyricLine'
import { cn } from '../utils/cn'
import { isWindows } from '../utils/platform'
import { toggleSongLike } from '../utils/songActions'
import Tooltip from '../components/Tooltip'
import MiniLyricsOverlay from '../components/player/MiniLyricsOverlay'
import MiniProgressBar from '../components/player/MiniProgressBar'
import MiniQueuePanel from '../components/player/MiniQueuePanel'
import CrossfadeImage from '../components/CrossfadeImage'
import PlayModeIcon from '../components/player/PlayModeIcon'
import { getCachedMiniControlBlur, preblurMiniControlCover } from '../utils/miniControlBlur'
import type { PlayMode } from '../types'

/** 与底栏 PlaybackControls 完全一致的四档播放模式：顺序 → 单曲循环 → 随机 → 随机热播 */
const PLAY_MODE_META: Record<PlayMode, { label: string; description?: string }> = {
  list: { label: '顺序播放' },
  loop: { label: '单曲循环' },
  shuffle: { label: '随机播放' },
  hot: { label: '随机热播', description: '增加高播放次数歌曲的权重' },
}

/** 与 macOS 测试10一致的强调色：主题原色向白混 12%，只比主界面稍白一点 */
const MINI_ACCENT_COLOR = 'color-mix(in srgb, var(--primary-color) 88%, white)'

/** 只保留右侧整条与右下角缩放热区（与 macOS 测试10一致）；尺寸在 240/800 之间按比例限制在 18~24 / 36~48 */
const RESIZE_HANDLE_CLASS: Record<(typeof MINI_RESIZE_HANDLES)[number], string> = {
  e: 'right-0 top-0 bottom-0 z-[5] cursor-ew-resize',
  se: 'right-0 bottom-0 z-[6] cursor-nwse-resize',
}

interface MiniPlayerViewProps {
  /** 双击专辑封面或点右上角展开按钮时触发：退回正常模式 */
  onExit?: () => void
}

/** 鼠标停留多久后在歌名 / 歌手下方追加「双击返回 · 滚轮调整进度条」提示 */
export const MINI_EXIT_HINT_DELAY_MS = 2500

/** 鼠标在标题区域停留多久后，若歌名 / 歌手被截断则弹出完整信息 */
export const MINI_TITLE_TIP_DELAY_MS = 300

/** 专辑框内滚轮调进度：停下多久后才真正 seek（与主界面 ProgressBar 一致） */
export const MINI_WHEEL_SEEK_DELAY_MS = 200

/** Mini 进度线高 3px：非零进度至少保持 3px 宽，避免极低进度被圆角压成方形 */
function applyMiniProgressWidth(el: HTMLDivElement | null, percent: number) {
  if (!el) return
  el.style.width = `${percent}%`
  el.style.minWidth = percent > 0 ? '3px' : '0px'
}

/** 普通控制按钮：hover 才浮现玻璃圆底并做轻微放大，按压回弹；玻璃反馈由 MiniHoverGlass 单层提供 */
const CONTROL_BTN =
  'group/btn mini-control-motion relative flex items-center justify-center rounded-full text-white cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60'

/** 中央播放 / 暂停按钮：按用户明确要求悬停保持原位不变形（不套普通键的 1.07 放大），仅保留悬停 +0.05 / 按压 -0.04 亮度反馈 */
const STATIC_CONTROL_BTN =
  'mini-static-btn relative flex items-center justify-center rounded-full text-white cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60'

/** 玻璃圆外投影：对齐 Mac 原生 Mini 的克制阴影，避免多层高光加重「油光」观感 */
const MINI_GLASS_SHADOW_CLASS = 'shadow-[0_6px_16px_rgba(0,0,0,0.36),0_1px_3px_rgba(0,0,0,0.24)]'

/**
 * 暂停 / 返回 / 悬停玻璃圆的共用玻璃叠层（Windows 轻玻璃）：
 * 之前的多层径向高光 + 8 层内阴影 + 锥形折射棱边会在预模糊上叠出明显油光；
 * 这里收成一层低对比度顶光 + 1px 细描边，保留轻透边缘，不再抢封面主体。
 */
function MiniGlassHighlights({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-mini-glass-highlights
      className={cn('pointer-events-none absolute inset-0 overflow-hidden rounded-full', className)}
      style={{
        background:
          'linear-gradient(180deg, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.035) 48%, rgba(255,255,255,0.02) 100%)',
        boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.10), inset 0 1px 0 rgba(255,255,255,0.16)',
      }}
    />
  )
}

/**
 * 上一首 / 下一首描边图标：对齐当前 Mac 原生 Mini 的 SF Symbols `backward.end` /
 * `forward.end`（13pt regular，实测字形 9.25×10.0px、线宽约 1.1px）。
 */
function MiniSkipIcon({ direction }: { direction: 'prev' | 'next' }) {
  const isPrev = direction === 'prev'
  return (
    <svg
      aria-hidden="true"
      data-mini-skip-icon={direction}
      width={10}
      height={11}
      viewBox="0 0 10 11"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mini-control-icon relative z-[1] shrink-0 overflow-visible"
    >
      <path d={isPrev ? 'M0.95 1.1V9.9' : 'M9.05 1.1V9.9'} />
      <path d={isPrev ? 'M9 1.1L2.65 5.5 9 9.9Z' : 'M1 1.1L7.35 5.5 1 9.9Z'} />
    </svg>
  )
}

/**
 * 右上角返回键图标：对齐当前 Mac 原生 Mini 的 SF Symbol
 * `arrow.up.left.and.arrow.down.right`（16pt semibold，实测字形 16.0×16.9px、线宽约 2px），
 * 箭头指向左上与右下，不再沿用方向相反的 Lucide Maximize2。
 */
function MiniReturnIcon() {
  return (
    <svg
      aria-hidden="true"
      data-mini-return-icon
      width={16}
      height={17}
      viewBox="0 0 16 17"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mini-control-icon-glass relative z-[1] shrink-0"
    >
      <path d="M6.56 1H1V6" />
      <path d="M1 1L6.56 7" />
      <path d="M9.44 15.9H15V10.9" />
      <path d="M15 15.9L9.44 9.9" />
    </svg>
  )
}

/**
 * 顺序播放图标：对齐 Mac 原生 Mini 的 SF Symbol `list.bullet` 15pt semibold
 * （实测 3 个圆点 2.3×2.5px + 3 条 1.8px 圆头横线，整体 16×13px）。
 */
function MiniListBulletIcon() {
  return (
    <svg
      aria-hidden="true"
      data-mode-icon="list"
      width={16}
      height={13}
      viewBox="0 0 16 13"
      fill="none"
      className="relative z-[1] block shrink-0"
    >
      {[1.285, 6.435, 11.595].map((y) => (
        <line
          key={y}
          x1={4.95}
          x2={15.1}
          y1={y}
          y2={y}
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      ))}
      {[1.28, 6.47, 11.63].map((cy) => (
        <ellipse key={cy} cx={1.15} cy={cy} rx={1.15} ry={1.28} fill="currentColor" />
      ))}
    </svg>
  )
}

/** 暂停键字形：对齐 SF Symbol `pause.fill` 19pt semibold（实测 13.75×16px，双圆角竖条）。 */
function MiniPauseIcon() {
  return (
    <svg
      aria-hidden="true"
      data-mini-pause-icon
      width={14}
      height={16}
      viewBox="0 0 14 16"
      className="mini-control-icon-glass relative z-[1]"
    >
      <rect x={0.125} y={0} width={5.5} height={16} rx={2.4} fill="currentColor" />
      <rect x={8.375} y={0} width={5.5} height={16} rx={2.4} fill="currentColor" />
    </svg>
  )
}

/** 播放键字形：对齐 SF Symbol `play.fill` 19pt semibold（实测 15.88×16.25px，圆角三角）。 */
function MiniPlayIcon() {
  return (
    <svg
      aria-hidden="true"
      data-mini-play-icon
      width={16}
      height={16.25}
      viewBox="0 0 16 16.25"
      className="mini-control-icon-glass relative z-[1] translate-x-[1.5px]"
    >
      <path
        d="M2 2L13.88 8.125 2 14.25Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * 普通控制键（模式 / 上一首 / 下一首 / 喜欢）的悬停玻璃圆：
 * 与 macOS 原生 Mini 常驻挂载、只切换透明度与缩放一致，hover 时从 0.84 弹到 1.0；
 * 激活态（非顺序播放 / 已喜欢）叠一层主题原色暖色玻璃底，不再常驻白底圆圈。
 * Windows 下调低模糊强度与饱和度，去掉偏油的高亮和重投影。
 */
function MiniHoverGlass({ active = false }: { active?: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-mini-hover-glass={active ? 'active' : 'idle'}
      className={cn(
        'pointer-events-none absolute inset-0 scale-[0.84] overflow-hidden rounded-full opacity-0',
        'bg-white/[0.06] backdrop-blur-[6px] backdrop-saturate-[1.15] backdrop-brightness-[1.03]',
        MINI_GLASS_SHADOW_CLASS,
        'transition-[opacity,scale,filter] duration-[120ms] ease-out',
        'group-hover/btn:scale-100 group-hover/btn:opacity-100'
      )}
    >
      {active && (
        <span
          className="absolute inset-0 rounded-full"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--primary-color) 36%, transparent)',
          }}
        />
      )}
      {!isWindows && <MiniGlassHighlights />}
    </span>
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
  const isLiked = useLibraryStore((s) => (currentSong ? s.likedPaths.has(currentSong.path) : false))
  const primaryColor = PRIMARY_COLOR_CSS_VAR

  const { cover } = useRetainedSongCover(
    currentSong ? resolveSongAlbumCoverPath(currentSong) : undefined,
    'xlarge'
  )
  const { startResize } = useMiniWindowResize()

  // 右键菜单：平台差异（Windows 自定义弹窗 / macOS 原生菜单）收在独立 hook 内
  const { handleContextMenu } = useMiniSongContextMenu(currentSong ?? null, onExit)

  // 歌词 / 正在播放列表开关（共享 store；歌词进入 mini 时恢复上次记忆，播放列表默认收起）
  const showLyrics = useMiniLyricsStore((s) => s.open)
  const showQueue = useMiniQueueStore((s) => s.open)
  // 两个面板互斥；列表优先显示，避免异常状态下互相遮挡
  const showLyricsOverlay = showLyrics && !showQueue
  const lyricWindow = useCurrentLyricWindow(currentSong?.path, 1)

  // 暂停 / 右上角返回按钮的毛玻璃：Windows 使用按钮自身的 CSS backdrop-filter（Chromium 可
  // 模糊页面内的封面），不再烘焙整图预模糊；非 Windows Web 回退仍保留预计算小图，避免
  // WebKit 首次 hover 临时做 backdrop-filter 时闪黑灰。
  const [controlBlur, setControlBlur] = useState<string | null>(() =>
    !isWindows && cover ? getCachedMiniControlBlur(cover) : null
  )
  useEffect(() => {
    if (isWindows) {
      setControlBlur(null)
      return
    }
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

  // 蒙版圆严格贴合按钮圆角（暂停 44px 半径 22px、返回 36px 半径 18px），不向外扩散模糊光晕。
  // 只在鼠标靠近对应按钮时才亮起该按钮的预模糊层，不再整张封面悬停就同时糊两块。
  const pauseCenterBottom = showLyricsOverlay ? 96 + 22 : 20 + 22
  const pauseBlurMask = `radial-gradient(circle 22px at 50% calc(100% - ${pauseCenterBottom}px), rgba(0,0,0,1) 0%, rgba(0,0,0,1) 95%, rgba(0,0,0,0.9) 98%, transparent 100%)`
  const returnBlurMask =
    'radial-gradient(circle 18px at calc(100% - 30px) 30px, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 95%, rgba(0,0,0,0.9) 98%, transparent 100%)'
  const pauseButtonRef = useRef<HTMLButtonElement>(null)
  const returnButtonRef = useRef<HTMLButtonElement>(null)
  const [nearPause, setNearPause] = useState(false)
  const [nearReturn, setNearReturn] = useState(false)
  const { macWindowInactive, syncWindowHoverActive } = useMacWindowHoverState()
  const handleFramePointerMove = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (!syncWindowHoverActive()) {
        setNearPause(false)
        setNearReturn(false)
        return
      }
      // Windows 已改用按钮自身的 CSS 玻璃材质，不再需要按指针就近切换预模糊层。
      if (isWindows) return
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
      // 指针落在任意控制键上时只认该键自己的反馈：避免播放键 54px 的旧判定范围
      // 扫到相邻的上一首 / 下一首，造成鼠标在下一首附近播放键闪一下模糊。
      const targetControl = (event.target as Element | null)?.closest?.(
        '[data-mini-control]'
      ) as HTMLElement | null
      const activeControl = targetControl?.getAttribute('data-mini-control') ?? null
      const pauseNear =
        activeControl === 'pause' || (activeControl === null && isNear(pauseButtonRef.current, 6))
      const returnNear =
        activeControl === 'return' || (activeControl === null && isNear(returnButtonRef.current, 8))
      setNearPause((prev) => (prev === pauseNear ? prev : pauseNear))
      setNearReturn((prev) => (prev === returnNear ? prev : returnNear))
    },
    [syncWindowHoverActive]
  )
  // 进度线走 ref 直接改 DOM：currentTime 每 250ms 由后端进度事件更新一次（不做 CSS 过渡，避免主线程逐帧重算），
  // 订阅进 state 会让整个 mini 视图反复重渲染
  const progressRef = useRef<HTMLDivElement>(null)
  const albumFrameRef = useRef<HTMLDivElement>(null)
  // 滚轮调进度：只先移动进度条预览，停下 200ms 后才真正 seek 一次；等待后端回位期间不被旧进度覆盖
  const wheelTimerRef = useRef<number | null>(null)
  const wheelPreviewTimeRef = useRef<number | null>(null)
  const wheelRequestIdRef = useRef(0)
  useEffect(() => {
    const apply = () => {
      const state = usePlayerStore.getState()
      const el = progressRef.current
      if (!el) return
      if (wheelPreviewTimeRef.current !== null) return
      const { currentTime, duration, currentSong: song } = state
      const total = duration || song?.duration || 0
      const percent = total > 0 ? Math.min(100, Math.max(0, (currentTime / total) * 100)) : 0
      applyMiniProgressWidth(el, percent)
    }
    apply()
    return usePlayerStore.subscribe((state, prevState) => {
      // 切歌时丢弃上一首尚未提交的滚轮预览，避免把旧位置 seek 到新歌
      if (state.currentSong?.path !== prevState.currentSong?.path) {
        wheelRequestIdRef.current += 1
        if (wheelTimerRef.current !== null) {
          window.clearTimeout(wheelTimerRef.current)
          wheelTimerRef.current = null
        }
        wheelPreviewTimeRef.current = null
      }
      apply()
    })
  }, [])

  // 左键不再控制进度条；滚轮在整个专辑框内都可调进度，与主界面一致：
  // 每次滚轮先只移动进度条预览，停下 200ms 后合并成一次 seek。
  const handleAlbumWheel = useCallback((event: WheelEvent) => {
    const state = usePlayerStore.getState()
    const total = state.duration || state.currentSong?.duration || 0
    if (!(total > 0)) return
    event.preventDefault()
    event.stopPropagation()
    if (!Number.isFinite(event.deltaY) || event.deltaY === 0) return
    const step =
      event.deltaY > 0 ? -APP_CONFIG.player.seekWheelStepSecs : APP_CONFIG.player.seekWheelStepSecs
    const base = wheelPreviewTimeRef.current ?? state.currentTime
    const target = Math.min(total, Math.max(0, base + step))
    wheelPreviewTimeRef.current = target
    wheelRequestIdRef.current += 1
    const requestId = wheelRequestIdRef.current
    const progressEl = progressRef.current
    if (progressEl) {
      applyMiniProgressWidth(progressEl, Math.min(100, Math.max(0, (target / total) * 100)))
    }
    if (wheelTimerRef.current !== null) window.clearTimeout(wheelTimerRef.current)
    wheelTimerRef.current = window.setTimeout(() => {
      wheelTimerRef.current = null
      if (requestId !== wheelRequestIdRef.current) return
      const seekTarget = wheelPreviewTimeRef.current
      if (seekTarget === null) return
      let pending: void | Promise<void>
      try {
        pending = usePlayerStore.getState().seek(seekTarget)
      } catch (err) {
        pending = Promise.reject(err)
      }
      Promise.resolve(pending)
        .catch(() => {})
        .finally(() => {
          if (requestId !== wheelRequestIdRef.current) return
          wheelPreviewTimeRef.current = null
          const latest = usePlayerStore.getState()
          const latestTotal = latest.duration || latest.currentSong?.duration || 0
          const el = progressRef.current
          if (el) {
            const percent =
              latestTotal > 0
                ? Math.min(100, Math.max(0, (latest.currentTime / latestTotal) * 100))
                : 0
            applyMiniProgressWidth(el, percent)
          }
        })
    }, MINI_WHEEL_SEEK_DELAY_MS)
  }, [])

  useEffect(() => {
    const frame = albumFrameRef.current
    if (!frame) return
    const onWheel = (event: WheelEvent) => handleAlbumWheel(event)
    frame.addEventListener('wheel', onWheel, { passive: false })
    return () => frame.removeEventListener('wheel', onWheel)
  }, [handleAlbumWheel])

  useEffect(
    () => () => {
      wheelRequestIdRef.current += 1
      if (wheelTimerRef.current !== null) {
        window.clearTimeout(wheelTimerRef.current)
        wheelTimerRef.current = null
      }
      wheelPreviewTimeRef.current = null
    },
    []
  )

  // 打开列表时把当前歌曲滚到可视区域中间；播放中切歌时按 macOS 原生 Mini
  // 的 easeOut 0.18s 节奏平滑滚动，首次打开/队列长度变化则瞬时定位且不弹出滚动条。
  const queueListRef = useRef<HTMLDivElement>(null)
  const queueScrollStateRef = useRef<{ queueIndex: number; queueLength: number } | null>(null)
  useEffect(() => {
    if (showQueue) ensurePlayQueueHydrated()
  }, [showQueue])
  useEffect(() => {
    if (!showQueue) {
      queueScrollStateRef.current = null
      return
    }
    const previous = queueScrollStateRef.current
    queueScrollStateRef.current = { queueIndex, queueLength: queue.length }
    const animated =
      previous !== null &&
      previous.queueIndex !== queueIndex &&
      previous.queueLength === queue.length
    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const scrollCurrent = () => {
      const current = queueListRef.current?.querySelector<HTMLElement>(
        '[data-queue-current="true"]'
      )
      if (current && typeof current.scrollIntoView === 'function') {
        current.scrollIntoView({
          block: 'center',
          behavior: animated && !prefersReducedMotion ? 'smooth' : 'auto',
        })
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

  // 鼠标停留在 mini 上：先显示歌名 / 歌手，停留一段时间后追加「双击返回 · 滚轮调整进度条」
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
    // 与 macOS 测试10一致：悬停在小窗内任意位置都检测标题/歌手是否截断，不再要求指针正好停在标题文字上
    titleHoveredRef.current = true
    setShowFullTitleTip(false)
    scheduleTitleTipCheck()
    if (!onExit) return
    exitHintTimerRef.current = window.setTimeout(() => {
      exitHintTimerRef.current = null
      setShowExitHint(true)
    }, MINI_EXIT_HINT_DELAY_MS)
  }, [clearExitHintTimer, onExit, scheduleTitleTipCheck, syncWindowHoverActive])
  const handleMiniMouseLeave = useCallback(() => {
    clearExitHintTimer()
    setShowExitHint(false)
    hideFullTitleTip()
    setNearPause(false)
    setNearReturn(false)
  }, [clearExitHintTimer, hideFullTitleTip])
  useEffect(() => clearExitHintTimer, [clearExitHintTimer])
  // 窗口失焦 / 被台前调度收回时把所有悬停状态清空：恢复后必须重新移动鼠标才会触发，
  // 不会残留上一次悬停时的控制条、就近模糊或「双击返回 · 滚轮调整进度条」提示。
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
        ref={albumFrameRef}
        className={cn(
          'group relative aspect-square w-full shrink-0 overflow-hidden',
          MINI_ALBUM_FRAME_RADIUS_CLASS,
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
              src={coverDataUrl(cover) ?? ''}
              alt={title}
              className="absolute inset-0 h-full w-full object-cover"
              draggable={false}
            />
          ) : (
            <div
              className="flex h-full w-full items-center justify-center"
              style={{
                background:
                  'linear-gradient(145deg, color-mix(in srgb, var(--primary-color) 42%, transparent), rgb(28, 28, 33))',
              }}
            >
              <Disc3
                className="h-[21vw] max-h-[168px] min-h-[42px] w-[21vw] max-w-[168px] min-w-[42px]"
                strokeWidth={1.5}
                style={{ color: 'rgba(255, 255, 255, 0.72)' }}
              />
            </div>
          )}
        </div>

        {/* 与 macOS 原生 Mini 一致：封面外沿一层 8% 白色细描边，浅色封面上也能看清圆角边界 */}
        <span
          aria-hidden="true"
          data-mini-album-outline
          className="pointer-events-none absolute inset-0 z-[2] rounded-[inherit] ring-1 ring-white/[0.08] ring-inset"
        />

        {/* mini 模式关闭了系统原生边缘缩放：仅右侧整条 + 右下角透明热区接管拖拽，全程只按正方形等比缩放。
          z-5/z-6 位于封面之上、hover 浮层（z-10）之下，返回键与底栏按钮永远优先。 */}
        {MINI_RESIZE_HANDLES.map((handle) => (
          <div
            key={handle}
            data-no-drag
            data-mini-resize-handle={handle}
            aria-hidden="true"
            onPointerDown={(e) => startResize(handle, e)}
            onMouseDown={(e) => e.stopPropagation()}
            className={cn('absolute touch-none', RESIZE_HANDLE_CLASS[handle])}
            style={
              handle === 'e'
                ? { width: 'clamp(18px, 7.5vw, 24px)' }
                : {
                    width: 'clamp(36px, 15vw, 48px)',
                    height: 'clamp(36px, 15vw, 48px)',
                  }
            }
          />
        ))}

        {/* 后台预计算的悬浮按钮毛玻璃层：只做更克制的低强度预模糊，不再额外提亮；
            返回键常驻玻璃圆底，但预模糊仍只在鼠标靠近时淡入，避免静态小窗顶部一直糊一块；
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

        {/* hover 才出现的浮层：上=歌名 + 展开，下=播放控制（层级高于歌词，长歌词不会压住按钮） */}
        <div
          data-mini-hover-layer
          className={cn(
            'pointer-events-none absolute inset-0 z-20 flex flex-col justify-between',
            'bg-linear-to-b from-black/[0.58] via-black/10 to-black/[0.68]',
            'opacity-0 transition-opacity duration-[220ms] ease-out',
            'group-hover:opacity-100'
          )}
        >
          <div className="flex items-start gap-2 p-3">
            {/* macOS 左侧留出交通灯位置并右移一点，避免第三个系统键与歌名挤在一起；
                Windows 下标题区不参与命中测试，让右侧缩放条 / 封面双击拖动始终可点，提示由窗口级 hover 驱动 */}
            <div
              className={cn('pointer-events-none min-w-0 flex-1', MINI_TITLE_AREA_PLATFORM_CLASS)}
              data-mini-title-area
            >
              <p ref={titleRef} className="truncate text-[12px] font-semibold text-white">
                {title}
              </p>
              {subtitle && (
                <p ref={subtitleRef} className="mt-0.5 truncate text-[11px] text-white/72">
                  {subtitle}
                </p>
              )}
              {showExitHint && onExit && (
                <p
                  data-mini-exit-hint
                  className={cn(
                    'mt-0.5 flex items-center gap-1.5 whitespace-nowrap text-[10px] font-medium leading-[14px] text-white/76',
                    MINI_HINT_PLATFORM_CLASS
                  )}
                >
                  <span>双击返回</span>
                  <span aria-hidden="true" className="h-[9px] w-px shrink-0 bg-white/25" />
                  <span>滚轮调整进度条</span>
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
                    data-mini-control="return"
                    data-mini-return-glass="visible"
                    className={cn(
                      CONTROL_BTN,
                      'hit-expand [--hit-expand:3px] pointer-events-auto h-9 w-9',
                      'bg-black/[0.06]',
                      MINI_GLASS_SHADOW_CLASS
                    )}
                    aria-label="返回正常模式"
                  >
                    {!isWindows && <MiniGlassHighlights />}
                    <MiniReturnIcon />
                  </button>
                </Tooltip>
              </div>
            )}
          </div>

          {/* 与 macOS 测试10一致：控制条默认贴底 20px，开启歌词时抬到 96px；
              悬浮玻璃圆在 hover 时才出现，激活态只叠加主题色并换图标强调色，不铺常驻白底圆圈 */}
          <div
            data-mini-controls
            className={cn(
              'flex items-center justify-center gap-2 transition-[padding,opacity] duration-200 ease-out',
              showLyricsOverlay ? 'pb-24' : 'pb-5'
            )}
          >
            <Tooltip
              label={modeMeta.label}
              description={modeMeta.description}
              side="top"
              disabled={macWindowInactive}
            >
              <button
                type="button"
                onClick={cyclePlayMode}
                data-mini-control="mode"
                className={cn(
                  CONTROL_BTN,
                  'mini-control-motion hit-expand [--hit-expand:4px] pointer-events-auto h-9 w-9'
                )}
                style={isModeActive ? { color: MINI_ACCENT_COLOR } : undefined}
                aria-label={modeMeta.label}
              >
                <MiniHoverGlass active={isModeActive} />
                <span className="mini-control-icon relative z-[1] flex items-center justify-center">
                  {playMode === 'list' ? (
                    <MiniListBulletIcon />
                  ) : (
                    <PlayModeIcon mode={playMode} size={17} />
                  )}
                </span>
              </button>
            </Tooltip>
            <Tooltip label="上一首" side="top" disabled={macWindowInactive}>
              <button
                type="button"
                onClick={() => void playPrev()}
                data-mini-control="prev"
                className={cn(
                  CONTROL_BTN,
                  'mini-control-motion hit-expand [--hit-expand:4px] pointer-events-auto h-9 w-9'
                )}
                aria-label="上一首"
              >
                <MiniHoverGlass />
                <MiniSkipIcon direction="prev" />
              </button>
            </Tooltip>
            <Tooltip label={isPlaying ? '暂停' : '播放'} side="top" disabled={macWindowInactive}>
              <button
                type="button"
                ref={pauseButtonRef}
                data-mini-control="pause"
                onClick={() => void togglePlay()}
                className={cn(
                  STATIC_CONTROL_BTN,
                  'pointer-events-auto h-11 w-11 bg-black/[0.06]',
                  MINI_GLASS_SHADOW_CLASS
                )}
                aria-label={isPlaying ? '暂停' : '播放'}
              >
                {!isWindows && <MiniGlassHighlights />}
                {isPlaying ? <MiniPauseIcon /> : <MiniPlayIcon />}
              </button>
            </Tooltip>
            <Tooltip label="下一首" side="top" disabled={macWindowInactive}>
              <button
                type="button"
                onClick={() => void playNext()}
                data-mini-control="next"
                className={cn(
                  CONTROL_BTN,
                  'mini-control-motion hit-expand [--hit-expand:4px] pointer-events-auto h-9 w-9'
                )}
                aria-label="下一首"
              >
                <MiniHoverGlass />
                <MiniSkipIcon direction="next" />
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
                  if (currentSong) void toggleSongLike(currentSong.path)
                }}
                data-mini-control="like"
                className={cn(
                  CONTROL_BTN,
                  'mini-control-motion hit-expand [--hit-expand:4px] pointer-events-auto h-9 w-9'
                )}
                style={isLiked ? { color: MINI_ACCENT_COLOR } : undefined}
                aria-label={isLiked ? '取消喜欢' : '添加到喜欢'}
                aria-pressed={isLiked}
              >
                <MiniHoverGlass active={isLiked} />
                <Heart
                  size={19}
                  strokeWidth={isLiked ? 1.8 : 1.45}
                  fill={isLiked ? 'currentColor' : 'none'}
                  className="mini-control-icon relative z-[1]"
                />
              </button>
            </Tooltip>
          </div>
        </div>

        {/* 标题被折叠时悬停弹出的完整歌名 / 歌手 */}
        {showFullTitleTip && (
          <div
            data-mini-full-title-tip
            className="pointer-events-none absolute inset-x-3 top-14 z-30 rounded-xl border border-white/10 bg-black/80 px-2.5 py-2 shadow-[0_8px_24px_rgba(0,0,0,0.6)]"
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
          <MiniLyricsOverlay lines={lyricWindow.lines} activeIndex={lyricWindow.activeIndex} />
        )}

        <MiniProgressBar progressRef={progressRef} />
      </div>

      {/* 正在播放列表：显示在专辑框正下方，不再占用专辑框内部空间 */}
      {showQueue && (
        <MiniQueuePanel
          queue={queue}
          queueIndex={queueIndex}
          currentSong={currentSong}
          primaryColor={primaryColor}
          macWindowInactive={macWindowInactive}
          listRef={queueListRef}
          onPlayIndex={(index) => void playSongAtIndex(index)}
        />
      )}
    </div>
  )
}
