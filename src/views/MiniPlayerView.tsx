import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import { coverDataUrl } from '../utils/coverImage'
import { APP_CONFIG } from '../config'
import { PRIMARY_COLOR_CSS_VAR } from '../config/themes'
import { Disc3, FolderOpen, Heart, Play } from 'lucide-react'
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
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { resolveSongAlbumCoverPath } from '../utils/albumCoverCache'
import { useMiniWindowResize } from '../hooks/useMiniWindowResize'
import { useMacWindowHoverState } from '../hooks/useMacWindowHoverState'
import { useMiniPlayerContextMenu } from '@edition-mini-menu'
import {
  MINI_ALBUM_FRAME_RADIUS_CLASS,
  MINI_HINT_PLATFORM_CLASS,
  MINI_TITLE_AREA_PLATFORM_CLASS,
} from '../utils/miniPlayerPlatform'
import { useCurrentLyricWindow } from '../hooks/useCurrentLyricLine'
import { cn } from '../utils/cn'
import { isWindows } from '../utils/platform'
import { toggleSongLike } from '../utils/songActions'
import Tooltip from '../components/Tooltip'
import MiniLyricsOverlay from '../components/player/MiniLyricsOverlay'
import { MiniLiquidGlassDefs } from '../components/player/MiniLiquidGlassDefs'
import { useMiniGlassRefraction } from '../hooks/useMiniGlassRefraction'
import { MINI_GLASS_BUTTON_SIZES } from '../utils/miniGlassRefraction'
import MiniProgressBar from '../components/player/MiniProgressBar'
import MiniQueuePanel from '../components/player/MiniQueuePanel'
import CrossfadeImage from '../components/CrossfadeImage'
import PlayModeIcon from '../components/player/PlayModeIcon'
import { getCachedMiniControlBlur, preblurMiniControlCover } from '../utils/miniControlBlur'
import { useMiniScrimTestStore } from '../stores/miniScrimTestStore'
import {
  DEFAULT_MINI_SCRIM_LEVEL_INDEX,
  MINI_SCRIM_CUSTOM_INDEX,
  MINI_SCRIM_LEVELS,
  buildMiniScrimGradients,
  collectMiniScrimTestCovers,
  resolveMiniScrimConfig,
} from '../utils/miniScrim'
import type { PlayMode } from '../types'

/** 与底栏 PlaybackControls 完全一致的四档播放模式：顺序 → 单曲循环 → 随机 → 随机热播 */
const PLAY_MODE_META: Record<PlayMode, { label: string; description?: string }> = {
  list: { label: '顺序播放' },
  loop: { label: '单曲循环' },
  shuffle: { label: '随机播放' },
  hot: { label: '随机热播', description: '增加高播放次数歌曲的权重' },
}

/** Windows 小窗玻璃上已喜欢心形的专用色：主题色在 oklab 感知空间向白混 36%（提亮并降低饱和），
    保留封面/主题色色相，避免高饱和深色在玻璃里发暗、糊成“傻黑”；比直接 88% 主题原色更清新干脆，
    在浅色玻璃（如浅灰封面）和深色玻璃上都保持可辨识。左侧模式键不再用主题色，统一纯白。 */
const MINI_LIKED_HEART_COLOR = 'color-mix(in oklab, var(--primary-color) 64%, white)'

/** 仅保留右下角缩放热区（与 macOS 原生 Mini 对齐）：240 下 96px、330+ 封顶 112px，向内收更好按 */
const MINI_RESIZE_CORNER_STYLE = 'clamp(96px, 34vw, 112px)'

export interface MiniEmptyAction {
  kind: 'choose-folder' | 'play-local'
  onTrigger: () => Promise<unknown> | void
}

interface MiniPlayerViewProps {
  /** 双击专辑封面或点右上角展开按钮时触发：标准/Pro 退回正常模式；Aura 进入全屏歌词 */
  onExit?: () => void
  /**
   * 激活语义：`exit`（默认）= 返回主界面；`lyrics` = 进入全屏歌词（如 Aura）。
   * 仅影响提示文案以及是否提供「返回主界面」，不改变双击判定与窗口行为。
   */
  activationMode?: 'exit' | 'lyrics'
  /** 空状态入口：由外层按版次注入（Aura 用于选文件夹 / 播放本地），标准版不传 */
  emptyAction?: MiniEmptyAction
}

/** 鼠标停留多久后在歌名 / 歌手下方追加「双击返回 · 滚轮调整进度条」提示 */
export const MINI_EXIT_HINT_DELAY_MS = 2500

/** 右上角返回键先播放与随机播放键一致的 260ms 轻弹反馈，再退出 Mini（同时给主界面预热留缓冲） */
export const MINI_EXIT_FEEDBACK_MS = 260

/** 双击返回的宽松判定：两次点击间隔 ≤ 600ms、位移 ≤ 12px，避免仅依赖系统/WebView 的 dblclick 计数漏判 */
export const MINI_COVER_DOUBLE_CLICK_INTERVAL_MS = 600
export const MINI_COVER_DOUBLE_CLICK_RADIUS_PX = 12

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

/** 控制键基类：尺寸与材质由 mini-* 类接管，不再使用旧的 hover 玻璃 / 常驻 static 逻辑 */
const MINI_CONTROL_BTN =
  'relative flex shrink-0 items-center justify-center rounded-full border-0 p-0 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60'

/** 与歌词 6 一致的控键缩放节奏：hover 260ms / 离开 560ms / 按压 100ms，曲线 cubic-bezier(0.22,1,0.36,1) */
const MINI_GLASS_BTN_CLASS = 'mini-glass-btn'
/** Windows 液态玻璃重做：按钮内封面副本折射 + 顶层高光（不带 backdrop-filter） */
const MINI_GLASS_REFRACT_CLASS = 'mini-glass-btn-refract'
const MINI_SKIP_BTN_CLASS = 'mini-skip-btn'
const MINI_BARE_SKIP_BTN_CLASS = 'mini-bare-btn'

/** 玻璃圆键内与专辑封面逐像素对齐的副本：磨砂内芯 + 中间渐变层 + 外圈折射环（三层，尺寸 = 按钮直径 + 两侧各 16px 采样余量） */
function MiniGlassCopy({ size }: { size: number }) {
  return (
    <>
      <span
        aria-hidden="true"
        data-mini-glass-copy={size}
        className={`mini-glass-copy mini-glass-copy-${size}`}
      />
      <span
        aria-hidden="true"
        data-mini-glass-copy={size}
        className={`mini-glass-copy mini-glass-copy-${size} mini-glass-copy-mid`}
      />
      <span
        aria-hidden="true"
        data-mini-glass-copy={size}
        className={`mini-glass-copy mini-glass-copy-${size} mini-glass-copy-rim`}
      />
    </>
  )
}

/** 玻璃圆键顶层：细棱边 + 顶部柔高光，避免 SVG 镜面光在 8-bit 高度图上起波纹 */
function MiniGlassHighlight() {
  return <span aria-hidden="true" className="mini-glass-highlight" />
}

const MINI_HOVER_SCALE_CLASS = 'dock-hover-scale [--dock-hover-scale:1.08] [--dock-press-scale:0.9]'
const MINI_PLAY_SCALE_CLASS = 'dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.92]'
/** 上一首 / 下一首反馈比模式、喜欢键再收小：贴近播放键的 1.05 / 0.92，避免裸图标晃动过大 */
const MINI_SKIP_SCALE_CLASS = 'dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.93]'

/** 点击弹动计时器：每个按钮独立保存，连续点击时重新触发动画并避免旧定时器提前移除新状态 */
const miniPopTimers = new WeakMap<HTMLElement, number>()

/** 给播放键挂 420ms 字形弹动状态；系统开启「减少动态效果」时直接跳过 */
function pulseMiniControl(el: HTMLElement | null) {
  if (!el || typeof window === 'undefined') return
  if (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return
  }
  const previous = miniPopTimers.get(el)
  if (previous !== undefined) window.clearTimeout(previous)
  el.removeAttribute('data-apple-pop')
  void el.offsetWidth
  el.setAttribute('data-apple-pop', 'true')
  const timer = window.setTimeout(() => {
    el.removeAttribute('data-apple-pop')
    miniPopTimers.delete(el)
  }, 460)
  miniPopTimers.set(el, timer)
}

/**
 * 上一首 / 下一首图标：对齐歌词 6 的 AppleSkipIcon——24×24 两颗实心近等边圆角三角
 * （圆角来自 strokeWidth 2.5 round linejoin），不再使用旧版「竖条 + 线框三角」。
 */
function MiniSkipIcon({ direction }: { direction: 'prev' | 'next' }) {
  const isPrev = direction === 'prev'
  return (
    <svg
      aria-hidden="true"
      data-mini-skip-icon={direction}
      width={22}
      height={22}
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinejoin="round"
      className="block shrink-0 overflow-visible"
    >
      {isPrev ? (
        <>
          <path d="M22 6.8L13 12L22 17.2Z" />
          <path d="M10.8 6.8L1.8 12L10.8 17.2Z" />
        </>
      ) : (
        <>
          <path d="M2 6.8L11 12L2 17.2Z" />
          <path d="M13.2 6.8L22.2 12L13.2 17.2Z" />
        </>
      )}
    </svg>
  )
}

/** 上一首 / 下一首点击滚动字形：上下两层同图标，在 22×22 裁切窗内按方向滚出 / 滚入 */
function MiniSkipGlyph({ direction }: { direction: 'prev' | 'next' }) {
  return (
    <span
      aria-hidden="true"
      data-mini-skip-glyph={direction}
      className={cn(
        'mini-skip-glyph mini-control-icon relative z-[1] inline-flex shrink-0 items-center justify-center overflow-hidden'
      )}
    >
      <span className="mini-skip-layer mini-skip-layer-current">
        <MiniSkipIcon direction={direction} />
      </span>
      <span className="mini-skip-layer mini-skip-layer-next">
        <MiniSkipIcon direction={direction} />
      </span>
    </span>
  )
}

/**
 * 右上角扩大键图标：采用候选 B9（21px、线宽 2.45、Lucide 展开双箭头比例）——沿左下↔右上的「/」对角线
 * 向外展开的两枚箭头；外圈保持固定，点击只让内部图标做 SF Bounce。
 */
function MiniExpandIcon() {
  return (
    <svg
      aria-hidden="true"
      data-mini-return-icon
      width={21}
      height={21}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.45}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mini-control-icon-glass mini-exit-icon relative z-[1] block shrink-0"
    >
      <path d="M15 3h6v6" />
      <path d="M9 21H3v-6" />
      <path d="M21 3l-7 7" />
      <path d="M3 21l7-7" />
    </svg>
  )
}

/**
 * 顺序播放图标：对齐 Mac 原生 Mini 的 SF Symbol `list.bullet` 17pt semibold（16×13 视框放大到 18×15），
 * 与歌词 6 模式键的 20px 图标观感一致。
 */
function MiniListBulletIcon() {
  return (
    <svg
      aria-hidden="true"
      data-mode-icon="list"
      width={18}
      height={15}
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

/**
 * 播放 / 暂停字形：与歌词 6 的 `.lyrics-apple-play-glyph` 相同的 28×28 双伪元素形变
 * （双圆角竖条 ↔ 向右圆角三角，320ms SF Symbols Replace 式过渡 + 点击 420ms Bounce）。
 * 状态由外层按钮的 `data-playing` 驱动，CSS 在 base.css 的 mini-play-glyph 规则中实现。
 */
function MiniPlayGlyph() {
  return (
    <span
      aria-hidden="true"
      data-mini-play-glyph
      className="mini-control-icon-glass mini-play-glyph relative z-[1] block shrink-0"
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
export default function MiniPlayerView({
  onExit,
  activationMode = 'exit',
  emptyAction,
}: MiniPlayerViewProps) {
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

  // 「正在播放」列表：直接读取播放队列，点击任意一行即可切歌
  const queue = usePlayQueueStore((s) => s.queue)
  const queueIndex = usePlayQueueStore((s) => s.currentIndex)

  // 喜欢：与底栏一致，对隐藏歌曲点喜欢时一并取消隐藏（unhideWhenLiked=true）
  const isLiked = useLibraryStore((s) => (currentSong ? s.likedPaths.has(currentSong.path) : false))
  // 点击喜欢时只播一次「心形从下往上填满 / 排空」动效；切歌或首次渲染带已喜欢状态不播
  const [likeHeartFx, setLikeHeartFx] = useState<{ kind: 'like' | 'unlike'; id: number } | null>(
    null
  )
  const likeHeartFxIdRef = useRef(0)
  const likeHeartFxTimerRef = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (likeHeartFxTimerRef.current !== null) {
        window.clearTimeout(likeHeartFxTimerRef.current)
        likeHeartFxTimerRef.current = null
      }
    },
    []
  )
  const handleLikeClick = () => {
    if (!currentSong) return
    const nextLiked = !isLiked
    likeHeartFxIdRef.current += 1
    setLikeHeartFx({ kind: nextLiked ? 'like' : 'unlike', id: likeHeartFxIdRef.current })
    if (likeHeartFxTimerRef.current !== null) window.clearTimeout(likeHeartFxTimerRef.current)
    likeHeartFxTimerRef.current = window.setTimeout(
      () => {
        setLikeHeartFx(null)
        likeHeartFxTimerRef.current = null
      },
      nextLiked ? 340 : 240
    )
    void toggleSongLike(currentSong.path)
  }
  // 空状态入口完全由外层注入（Aura 传入选择文件夹 / 播放本地）；无当前歌曲时才展示
  const [emptyActionBusy, setEmptyActionBusy] = useState(false)
  const visibleEmptyAction = !currentSong && emptyAction ? emptyAction.kind : null
  const handleEmptyAction = useCallback(
    async (event: ReactMouseEvent<HTMLButtonElement>) => {
      event.stopPropagation()
      if (!emptyAction || emptyActionBusy) return
      setEmptyActionBusy(true)
      try {
        await emptyAction.onTrigger()
      } finally {
        setEmptyActionBusy(false)
      }
    },
    [emptyAction, emptyActionBusy]
  )
  const primaryColor = PRIMARY_COLOR_CSS_VAR

  // 临时遮罩测试：启用时用曲库里的多张本地封面覆盖预览，不改变真实播放队列
  const scrimTestEnabled = useMiniScrimTestStore((s) => s.enabled)
  const scrimLevelIndex = useMiniScrimTestStore((s) => s.levelIndex)
  const scrimCoverIndex = useMiniScrimTestStore((s) => s.coverIndex)
  const scrimCustomTopPeak = useMiniScrimTestStore((s) => s.customTopPeak)
  const scrimCustomBottomPeak = useMiniScrimTestStore((s) => s.customBottomPeak)
  const scrimCustomLyricsPeak = useMiniScrimTestStore((s) => s.customLyricsPeak)
  const stepScrimLevel = useMiniScrimTestStore((s) => s.stepLevel)
  const stepScrimCover = useMiniScrimTestStore((s) => s.stepCover)
  const setScrimTestEnabled = useMiniScrimTestStore((s) => s.setEnabled)
  // 遮罩测试开启时由 Esc 分层栈优先消费 Esc，只关 HUD，不触发全局退出小窗
  useEscapeLayer(scrimTestEnabled, () => setScrimTestEnabled(false))
  const librarySongs = useLibraryStore((s) => s.songs)
  const testCoverSongs = useMemo(
    () => (scrimTestEnabled ? collectMiniScrimTestCovers(librarySongs) : []),
    [scrimTestEnabled, librarySongs]
  )
  const testCoverPosition = testCoverSongs.length > 0 ? scrimCoverIndex % testCoverSongs.length : 0
  const testSong = testCoverSongs[testCoverPosition]
  const scrimConfig = useMemo(
    () =>
      resolveMiniScrimConfig(scrimTestEnabled ? scrimLevelIndex : DEFAULT_MINI_SCRIM_LEVEL_INDEX, {
        topPeak: scrimCustomTopPeak,
        bottomPeak: scrimCustomBottomPeak,
        lyricsPeak: scrimCustomLyricsPeak,
      }),
    [
      scrimTestEnabled,
      scrimLevelIndex,
      scrimCustomTopPeak,
      scrimCustomBottomPeak,
      scrimCustomLyricsPeak,
    ]
  )
  const scrimGradients = useMemo(() => buildMiniScrimGradients(scrimConfig), [scrimConfig])
  const scrimLevelMeta =
    scrimTestEnabled && scrimLevelIndex === MINI_SCRIM_CUSTOM_INDEX
      ? { id: '自定义', name: '手动' }
      : MINI_SCRIM_LEVELS[scrimTestEnabled ? scrimLevelIndex : DEFAULT_MINI_SCRIM_LEVEL_INDEX]

  const displaySong = scrimTestEnabled && testSong ? testSong : currentSong
  const { cover } = useRetainedSongCover(
    displaySong ? resolveSongAlbumCoverPath(displaySong) : undefined,
    'xlarge'
  )
  const { startResize } = useMiniWindowResize()

  // 右键菜单：平台差异（Windows 自定义弹窗 / macOS 原生菜单）收在独立 hook 内
  const enteringLyrics = activationMode === 'lyrics'
  const doubleClickHint = enteringLyrics ? '双击进入歌词' : '双击返回'
  const actionLabel = enteringLyrics ? '进入歌词' : '返回正常模式'
  const coverAriaLabel = onExit
    ? enteringLyrics
      ? '双击专辑封面进入歌词'
      : '双击专辑封面返回正常模式'
    : undefined
  // 进入歌词形态没有可见主界面，右键菜单不提供“返回主界面”；菜单实现按版次由 @edition-mini-menu 解析
  const { handleContextMenu } = useMiniPlayerContextMenu(
    currentSong ?? null,
    enteringLyrics ? undefined : onExit
  )

  // 歌词 / 正在播放列表开关（共享 store；歌词进入 mini 时恢复上次记忆，播放列表默认收起）
  const showLyrics = useMiniLyricsStore((s) => s.open)
  const showQueue = useMiniQueueStore((s) => s.open)
  // 两个面板互斥；列表优先显示，避免异常状态下互相遮挡
  const showLyricsOverlay = showLyrics && !showQueue
  const lyricWindow = useCurrentLyricWindow(currentSong?.path, 1)

  // Windows 液态玻璃重做：仅 Windows 且当前有封面时启用按钮内折射副本；
  // 无封面或非 Windows（Mac 原生 Mini / Web 回退）继续使用旧薄白玻璃。
  const glassCoverUrl = isWindows ? coverDataUrl(cover) : null
  const glassRefractEnabled = Boolean(glassCoverUrl)
  const glassLayoutKey = glassRefractEnabled
    ? `${showQueue ? 'queue' : showLyricsOverlay ? 'lyrics' : 'normal'}:${onExit ? 'exit' : 'no-return'}`
    : null
  const glassRefractClass = glassRefractEnabled ? MINI_GLASS_REFRACT_CLASS : undefined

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

  // 蒙版圆严格贴合按钮圆角（暂停 46px 半径 23px、返回 36px 半径 18px），不向外扩散模糊光晕。
  // 只在鼠标靠近对应按钮时才亮起该按钮的预模糊层，不再整张封面悬停就同时糊两块。
  const pauseCenterBottom = showLyricsOverlay ? 96 + 23 : 20 + 23
  const pauseBlurMask = `radial-gradient(circle 23px at 50% calc(100% - ${pauseCenterBottom}px), rgba(0,0,0,1) 0%, rgba(0,0,0,1) 95%, rgba(0,0,0,0.9) 98%, transparent 100%)`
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
  const rootRef = useRef<HTMLDivElement>(null)
  const albumFrameRef = useRef<HTMLDivElement>(null)
  useMiniGlassRefraction(rootRef, albumFrameRef, glassLayoutKey, glassCoverUrl)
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

  const title = displaySong?.title || '未在播放'
  const subtitle = displaySong?.artist || ''

  // 上一首 / 下一首点击滚动：a/b 交替重启 CSS 动画，360ms 后移除状态；减少动态效果时直接跳过
  const [skipFlash, setSkipFlash] = useState<{
    token: 'a' | 'b'
    direction: 'prev' | 'next'
  } | null>(null)
  const skipFlashTokenRef = useRef<'a' | 'b'>('b')
  const skipFlashTimerRef = useRef<number | null>(null)
  const triggerSkipRoll = useCallback((direction: 'prev' | 'next') => {
    if (typeof window === 'undefined') return
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return
    }
    if (skipFlashTimerRef.current !== null) window.clearTimeout(skipFlashTimerRef.current)
    const token: 'a' | 'b' = skipFlashTokenRef.current === 'a' ? 'b' : 'a'
    skipFlashTokenRef.current = token
    setSkipFlash({ token, direction })
    skipFlashTimerRef.current = window.setTimeout(() => {
      skipFlashTimerRef.current = null
      setSkipFlash(null)
    }, 380)
  }, [])
  useEffect(
    () => () => {
      if (skipFlashTimerRef.current !== null) window.clearTimeout(skipFlashTimerRef.current)
    },
    []
  )
  const skipFlashProps = (direction: 'prev' | 'next') =>
    skipFlash?.direction === direction
      ? { 'data-skip-flash': skipFlash.token, 'data-skip-direction': direction }
      : {}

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

  const exitFeedbackTimerRef = useRef<number | null>(null)
  const requestExitWithFeedback = useCallback(() => {
    if (!onExit) return
    if (exitFeedbackTimerRef.current !== null) return
    exitFeedbackTimerRef.current = window.setTimeout(() => {
      exitFeedbackTimerRef.current = null
      onExit()
    }, MINI_EXIT_FEEDBACK_MS)
  }, [onExit])
  useEffect(
    () => () => {
      if (exitFeedbackTimerRef.current !== null) {
        window.clearTimeout(exitFeedbackTimerRef.current)
        exitFeedbackTimerRef.current = null
      }
    },
    []
  )

  // 鼠标停留在 mini 上：先显示歌名 / 歌手，停留一段时间后追加「双击返回 · 滚轮调整进度条」
  const [showExitHint, setShowExitHint] = useState(false)
  // 双击返回：除原生 dblclick 外，再用「两次点击的时间 + 位移」兜底，允许手抖与略慢的第二下
  const lastCoverClickRef = useRef<{ x: number; y: number; at: number } | null>(null)
  const lastCoverExitAtRef = useRef(0)
  const exitFromCover = useCallback(() => {
    if (!onExit) return
    const now = Date.now()
    if (now - lastCoverExitAtRef.current < 400) return
    lastCoverExitAtRef.current = now
    lastCoverClickRef.current = null
    onExit()
  }, [onExit])
  const handleCoverClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (!onExit || event.button !== 0) return
      const now = Date.now()
      const last = lastCoverClickRef.current
      if (
        last &&
        now - last.at <= MINI_COVER_DOUBLE_CLICK_INTERVAL_MS &&
        (event.clientX - last.x) ** 2 + (event.clientY - last.y) ** 2 <=
          MINI_COVER_DOUBLE_CLICK_RADIUS_PX * MINI_COVER_DOUBLE_CLICK_RADIUS_PX
      ) {
        exitFromCover()
        return
      }
      lastCoverClickRef.current = { x: event.clientX, y: event.clientY, at: now }
    },
    [exitFromCover, onExit]
  )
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

  // 临时遮罩测试快捷键：Ctrl+Alt+Shift+T 开关（小窗里也可直接切换），
  // 开启后 [ / ] 切档，, / . 切本地封面，Esc 退出测试
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.altKey && event.shiftKey && event.code === 'KeyT') {
        event.preventDefault()
        setScrimTestEnabled(!useMiniScrimTestStore.getState().enabled)
        return
      }
      if (!useMiniScrimTestStore.getState().enabled) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const total = testCoverSongs.length
      if (event.key === '[') {
        event.preventDefault()
        stepScrimLevel(-1)
      } else if (event.key === ']') {
        event.preventDefault()
        stepScrimLevel(1)
      } else if (event.key === ',') {
        event.preventDefault()
        stepScrimCover(-1, total)
      } else if (event.key === '.') {
        event.preventDefault()
        stepScrimCover(1, total)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [testCoverSongs.length, stepScrimLevel, stepScrimCover, setScrimTestEnabled])

  return (
    <div
      ref={rootRef}
      className="relative h-screen w-screen select-none overflow-hidden bg-transparent"
      style={
        showQueue
          ? undefined
          : {
              // 与专辑表面同一圆角再裁一层整个窗口内容：拖动时即使内层裁剪失效，四角也不会漏成矩形
              clipPath: 'inset(0 round 18px)',
              WebkitClipPath: 'inset(0 round 18px)',
            }
      }
      data-drag-region
      data-mini-player-root
      data-mini-hover-paused={macWindowInactive ? 'true' : undefined}
      data-mini-scrim-test={scrimTestEnabled ? scrimLevelMeta.id : undefined}
      onContextMenu={handleContextMenu}
    >
      <MiniLiquidGlassDefs />

      {/* 专辑框外壳：本身不裁切，让右下角缩放热区能命中；
          视觉圆角、封面与悬浮层由内层 surface 裁切。 */}
      <div
        ref={albumFrameRef}
        className="group relative aspect-square w-full shrink-0"
        data-mini-album-frame
        data-context-hint
        onMouseEnter={handleMiniMouseEnter}
        onMouseLeave={handleMiniMouseLeave}
        onMouseMove={handleFramePointerMove}
      >
        <div
          className={cn(
            'relative h-full w-full overflow-hidden',
            MINI_ALBUM_FRAME_RADIUS_CLASS,
            'bg-[var(--surface-2)]'
          )}
          data-mini-album-surface
        >
          {/* 封面铺满整个专辑框；双击退回正常模式 */}
          <div
            className="relative h-full w-full cursor-pointer overflow-hidden"
            onClick={handleCoverClick}
            onDoubleClick={exitFromCover}
            aria-label={coverAriaLabel}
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
                {visibleEmptyAction ? (
                  <div className="flex flex-col items-center justify-center gap-2.5">
                    <Disc3
                      className="h-[18vw] max-h-[144px] min-h-[40px] w-[18vw] max-w-[144px] min-w-[40px] opacity-60"
                      strokeWidth={1.5}
                      style={{ color: 'rgba(255, 255, 255, 0.72)' }}
                    />
                    <button
                      type="button"
                      data-no-drag
                      data-mini-empty-action={visibleEmptyAction}
                      disabled={emptyActionBusy}
                      onClick={(event) => void handleEmptyAction(event)}
                      onDoubleClick={(event) => event.stopPropagation()}
                      aria-label={
                        visibleEmptyAction === 'choose-folder' ? '选择音乐文件夹' : '播放本地音乐'
                      }
                      className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/45 px-3 py-1.5 text-[11px] font-medium text-white shadow-[0_8px_24px_-10px_rgba(0,0,0,0.8)] transition-colors hover:bg-black/60 disabled:opacity-60"
                    >
                      {visibleEmptyAction === 'choose-folder' ? (
                        <FolderOpen size={14} aria-hidden="true" />
                      ) : (
                        <Play size={14} fill="currentColor" aria-hidden="true" />
                      )}
                      <span>
                        {visibleEmptyAction === 'choose-folder' ? '选择音乐文件夹' : '播放本地音乐'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <Disc3
                    className="h-[21vw] max-h-[168px] min-h-[42px] w-[21vw] max-w-[168px] min-w-[42px]"
                    strokeWidth={1.5}
                    style={{ color: 'rgba(255, 255, 255, 0.72)' }}
                  />
                )}
              </div>
            )}
          </div>

          {/* macOS 原生 Mini 风格：封面外沿一层 8% 白色细描边，浅色封面上也能看清圆角边界；
              Windows 会隐藏这层，改用下面的极薄微光暗棱，避免两圈描边叠在一起 */}
          <span
            aria-hidden="true"
            data-mini-album-outline
            className="pointer-events-none absolute inset-0 z-[2] rounded-[inherit] ring-1 ring-white/[0.08] ring-inset"
          />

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

          {/* 标题被折叠时悬停弹出的完整歌名 / 歌手 */}
          {showFullTitleTip && (
            <div
              data-mini-full-title-tip
              className="mini-glass-panel pointer-events-none absolute inset-x-3 top-14 z-30 rounded-xl px-2.5 py-2"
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
          不加毛玻璃或底框，只保留底部过渡渐变与贴近字形的单层轻投影，
          不再用大半径双层 drop-shadow，避免小字号每个字后出现硬边黑块 */}
          {showLyricsOverlay && (
            <MiniLyricsOverlay lines={lyricWindow.lines} activeIndex={lyricWindow.activeIndex} />
          )}
        </div>

        {/* mini 模式关闭了系统原生边缘缩放：仅右下角一个热区接管拖拽，全程只按正方形等比缩放。
          热区向内放大到控制条上方，右侧整条和其他方向不再提供缩放；z-50 交互浮层里的按钮
          （返回 / 喜欢 / 底栏控制）始终高于该热区，按钮之外才进入缩放。 */}
        <div
          data-no-drag
          data-mini-resize-handle="se"
          aria-hidden="true"
          onPointerDown={(e) => startResize(e)}
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute right-0 bottom-0 z-[6] touch-none cursor-default"
          style={{ width: MINI_RESIZE_CORNER_STYLE, height: MINI_RESIZE_CORNER_STYLE }}
        />
        {/* 交互浮层提到裁切层与缩放热区之上：surface 的 clip-path / isolation 会建立独立
          层叠上下文，原先把 hover 图层压在右侧缩放把手下方，导致右上返回键、右下喜欢键
          被缩放热区截获。外层保持 pointer-events-none，只有按钮本身接收点击；缩放热区
          仍在按钮之外生效。 */}
        <div
          data-mini-interaction-layer
          className="pointer-events-none absolute inset-0 z-50"
          style={{
            clipPath: 'inset(0 round 18px)',
            WebkitClipPath: 'inset(0 round 18px)',
          }}
        >
          {/* hover 才出现的浮层：上=歌名 + 展开，下=播放控制（层级高于歌词，长歌词不会压住按钮） */}
          <div
            data-mini-hover-layer
            className={cn(
              'pointer-events-none absolute inset-0 z-20 flex flex-col justify-between',
              'opacity-0 transition-opacity duration-[220ms] ease-out',
              'group-hover:opacity-100'
            )}
          >
            {/* 仅贴边托底：顶带 clamp(46px,20%,60px)、底带 clamp(36px,19%,56px)，中段完全不铺遮罩；
                歌词打开时隐藏底带，避免与歌词底部渐变叠加压黑 */}
            <div
              aria-hidden="true"
              data-mini-hover-scrim="top"
              className="pointer-events-none absolute inset-x-0 top-0"
              style={{
                height: 'clamp(46px, 20%, 60px)',
                background: scrimGradients.top,
              }}
            />
            {!showLyricsOverlay && (
              <div
                aria-hidden="true"
                data-mini-hover-scrim="bottom"
                className="pointer-events-none absolute inset-x-0 bottom-0"
                style={{
                  height: 'clamp(36px, 19%, 56px)',
                  background: scrimGradients.bottom,
                }}
              />
            )}
            <div className="relative flex items-start gap-2 p-3">
              {/* macOS 左侧留出交通灯位置并右移一点，避免第三个系统键与歌名挤在一起；
                  Windows 下标题区不参与命中测试，让右下角缩放热区 / 封面双击拖动始终可点，提示由窗口级 hover 驱动 */}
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
                    <span>{doubleClickHint}</span>
                    <span aria-hidden="true" className="h-[9px] w-px shrink-0 bg-white/25" />
                    <span>滚轮调整进度条</span>
                  </p>
                )}
              </div>
              {onExit && (
                <div className="flex items-center gap-1.5">
                  <Tooltip
                    label={actionLabel}
                    side="bottom"
                    align="right"
                    disabled={macWindowInactive}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        requestExitWithFeedback()
                      }}
                      ref={returnButtonRef}
                      data-mini-control="return"
                      data-mini-return-glass="visible"
                      className={cn(
                        MINI_CONTROL_BTN,
                        MINI_GLASS_BTN_CLASS,
                        glassRefractClass,
                        'mini-exit-btn hit-expand [--hit-expand:3px] pointer-events-auto h-9 w-9'
                      )}
                      aria-label={actionLabel}
                    >
                      {glassRefractEnabled && (
                        <MiniGlassCopy size={MINI_GLASS_BUTTON_SIZES.return} />
                      )}
                      <MiniExpandIcon />
                      {glassRefractEnabled && <MiniGlassHighlight />}
                    </button>
                  </Tooltip>
                </div>
              )}
            </div>

            {/* 与 Mac 原生 Mini 对齐（歌词 6 手感）：控制行 38/38/46/38/38、间距 4px；
                上一首/下一首均为裸双三角、模式/喜欢/播放/右上退出为玻璃圆；
                四个玻璃圆键点击统一为整键按下压缩、松手弹性回正（播放 46px 下压略深，并叠加 420ms 字形 Bounce） */}
            <div
              data-mini-controls
              className={cn(
                'relative flex items-center justify-center gap-1 transition-[padding,opacity] duration-200 ease-out',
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
                  onClick={() => {
                    cyclePlayMode()
                  }}
                  data-mini-control="mode"
                  className={cn(
                    MINI_CONTROL_BTN,
                    MINI_GLASS_BTN_CLASS,
                    glassRefractClass,
                    MINI_HOVER_SCALE_CLASS,
                    'hit-expand [--hit-expand:2px] pointer-events-auto h-[38px] w-[38px]'
                  )}
                  aria-label={modeMeta.label}
                >
                  {glassRefractEnabled && <MiniGlassCopy size={MINI_GLASS_BUTTON_SIZES.mode} />}
                  <span className="mini-control-icon relative z-[1] flex items-center justify-center">
                    {playMode === 'list' ? (
                      <MiniListBulletIcon />
                    ) : (
                      <PlayModeIcon mode={playMode} size={20} />
                    )}
                  </span>
                  {glassRefractEnabled && <MiniGlassHighlight />}
                </button>
              </Tooltip>
              <Tooltip label="上一首" side="top" disabled={macWindowInactive}>
                <button
                  type="button"
                  onClick={() => {
                    triggerSkipRoll('prev')
                    void playPrev()
                  }}
                  data-mini-control="prev"
                  {...skipFlashProps('prev')}
                  className={cn(
                    MINI_CONTROL_BTN,
                    MINI_SKIP_BTN_CLASS,
                    MINI_BARE_SKIP_BTN_CLASS,
                    MINI_SKIP_SCALE_CLASS,
                    'hit-expand [--hit-expand:2px] pointer-events-auto h-[38px] w-[38px]'
                  )}
                  aria-label="上一首"
                >
                  <MiniSkipGlyph direction="prev" />
                </button>
              </Tooltip>
              <Tooltip label={isPlaying ? '暂停' : '播放'} side="top" disabled={macWindowInactive}>
                <button
                  type="button"
                  ref={pauseButtonRef}
                  data-mini-control="pause"
                  data-playing={isPlaying ? 'true' : 'false'}
                  onClick={(event) => {
                    pulseMiniControl(event.currentTarget)
                    void togglePlay()
                  }}
                  className={cn(
                    MINI_CONTROL_BTN,
                    MINI_GLASS_BTN_CLASS,
                    glassRefractClass,
                    MINI_PLAY_SCALE_CLASS,
                    'mini-play-btn hit-expand [--hit-expand:2px] pointer-events-auto h-[46px] w-[46px]'
                  )}
                  aria-label={isPlaying ? '暂停' : '播放'}
                >
                  {glassRefractEnabled && <MiniGlassCopy size={MINI_GLASS_BUTTON_SIZES.pause} />}
                  <MiniPlayGlyph />
                  {glassRefractEnabled && <MiniGlassHighlight />}
                </button>
              </Tooltip>
              <Tooltip label="下一首" side="top" disabled={macWindowInactive}>
                <button
                  type="button"
                  onClick={() => {
                    triggerSkipRoll('next')
                    void playNext()
                  }}
                  data-mini-control="next"
                  {...skipFlashProps('next')}
                  className={cn(
                    MINI_CONTROL_BTN,
                    MINI_SKIP_BTN_CLASS,
                    MINI_BARE_SKIP_BTN_CLASS,
                    MINI_SKIP_SCALE_CLASS,
                    'hit-expand [--hit-expand:2px] pointer-events-auto h-[38px] w-[38px]'
                  )}
                  aria-label="下一首"
                >
                  <MiniSkipGlyph direction="next" />
                </button>
              </Tooltip>
              <Tooltip
                label={isLiked ? '取消喜欢' : '添加到喜欢'}
                side="top"
                disabled={macWindowInactive}
              >
                <button
                  type="button"
                  onClick={handleLikeClick}
                  data-mini-control="like"
                  className={cn(
                    MINI_CONTROL_BTN,
                    MINI_GLASS_BTN_CLASS,
                    glassRefractClass,
                    MINI_HOVER_SCALE_CLASS,
                    'hit-expand [--hit-expand:2px] pointer-events-auto h-[38px] w-[38px]'
                  )}
                  style={isLiked ? { color: MINI_LIKED_HEART_COLOR } : undefined}
                  aria-label={isLiked ? '取消喜欢' : '添加到喜欢'}
                  aria-pressed={isLiked}
                >
                  {glassRefractEnabled && <MiniGlassCopy size={MINI_GLASS_BUTTON_SIZES.like} />}
                  <span
                    key={likeHeartFx ? `mini-like-heart-${likeHeartFx.id}` : 'mini-like-heart'}
                    aria-hidden="true"
                    data-mini-heart
                    data-liked={isLiked ? 'true' : 'false'}
                    data-mini-heart-anim={likeHeartFx?.kind}
                    className="relative z-[1] inline-flex h-[22px] w-[22px] items-center justify-center"
                  >
                    <Heart
                      size={isLiked ? 22 : 21}
                      strokeWidth={isLiked ? 2.4 : 2.3}
                      fill="none"
                      className="mini-control-icon mini-like-heart-outline"
                    />
                    <Heart
                      size={22}
                      strokeWidth={2.4}
                      fill="currentColor"
                      className="mini-control-icon mini-like-heart-fill"
                    />
                  </span>
                  {glassRefractEnabled && <MiniGlassHighlight />}
                </button>
              </Tooltip>
            </div>
          </div>

          <MiniProgressBar progressRef={progressRef} />
        </div>

        {/* Windows 整窗外沿：0.5px 级克制薄玻璃边，只留左上一点微光和细暗沿，
            第一眼几乎察觉不到；不做整圈白描边、不做透明或雾化带。macOS 不显示。 */}
        <span
          aria-hidden="true"
          data-mini-window-edge
          className={cn(
            'pointer-events-none absolute inset-0 z-[70] hidden',
            MINI_ALBUM_FRAME_RADIUS_CLASS
          )}
        />
      </div>

      {/* 临时遮罩测试 HUD：只在设置里开启测试后显示；支持按钮与 [ ] , . 快捷键 */}
      {scrimTestEnabled && (
        <div
          data-mini-scrim-test-hud
          data-no-drag
          role="group"
          aria-label="小窗遮罩测试"
          title="[ / ] 切档，, / . 换封面，Esc 退出"
          className="absolute left-1/2 top-1/2 z-[80] flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border border-white/15 bg-black/60 px-2 py-1 text-[10px] font-medium leading-none text-white shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-md"
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            aria-label="上一档"
            className="flex h-5 w-5 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
            onClick={() => stepScrimLevel(-1)}
          >
            ‹
          </button>
          <span className="min-w-[58px] whitespace-nowrap text-center">
            {scrimLevelMeta.id} {scrimLevelMeta.name}
          </span>
          <button
            type="button"
            aria-label="下一档"
            className="flex h-5 w-5 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
            onClick={() => stepScrimLevel(1)}
          >
            ›
          </button>
          <span aria-hidden="true" className="mx-0.5 h-3 w-px bg-white/20" />
          <button
            type="button"
            aria-label="上一张封面"
            disabled={testCoverSongs.length <= 1}
            className="flex h-5 w-5 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40"
            onClick={() => stepScrimCover(-1, testCoverSongs.length)}
          >
            ‹
          </button>
          <span className="min-w-[30px] whitespace-nowrap text-center">
            {testCoverSongs.length > 0
              ? `${testCoverPosition + 1}/${testCoverSongs.length}`
              : '无封面'}
          </span>
          <button
            type="button"
            aria-label="下一张封面"
            disabled={testCoverSongs.length <= 1}
            className="flex h-5 w-5 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40"
            onClick={() => stepScrimCover(1, testCoverSongs.length)}
          >
            ›
          </button>
        </div>
      )}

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
