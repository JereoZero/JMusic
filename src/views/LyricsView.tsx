import {
  ChevronDown,
  ChevronUp,
  Play,
  Pause,
  Minus,
  Plus,
  Maximize2,
  Minimize2,
  SkipBack,
  SkipForward,
  Heart,
  Eye,
  EyeOff,
  ListPlus,
} from 'lucide-react'
import { useState, useEffect, useRef, useCallback, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { usePlayerStore } from '../stores/playerStore'
import { useCoverStore } from '../stores/coverStore'
import { useSongCover } from '../hooks/useSongCover'
import { useSmoothedColor } from '../hooks/useSmoothedColor'
import { usePlayerBarSurface } from '../hooks/usePlayerBarSurface'
import { CLOSE_LYRICS_EVENT } from '../hooks'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { useBackgroundStore } from '../stores/backgroundStore'
import {
  buildPlaneBackgroundColor,
  getMainBackgroundKind,
  PLANE2_TOP_RIGHT_SHADE,
} from '../utils/mainBackground'
import { anchorFromElement } from '../utils/anchor'
import { useEntityNavStore } from '../stores/entityNavStore'
import { albumKeyOfSong } from '../utils/albums'
import { artistKeyOfName, parseArtists } from '../utils/artists'
import { ensureReadableAccent, getOnPrimary } from '../config/themes'
import {
  getCachedLyricSource,
  getLyricsRefreshRevision,
  loadLyricSource,
  subscribeLyricsRefresh,
} from '../utils/lyricsCache'
import LyricParser from 'lrc-file-parser'
import { createErrorHandler } from '../utils/errorHandler'
import { cn } from '../utils/cn'
import Tooltip from '../components/Tooltip'
import { useOperationLogStore } from '../stores/operationLogStore'
import { motion, AnimatePresence } from 'framer-motion'
import { colord } from 'colord'
import { GRAVITY_EASE, GRAVITY_IN_EASE } from '../utils/motion'
import {
  computeLyricsViewportAnchor,
  computeStyle2HeroFontSize,
  computeStyle4HeroLayout,
  FLAT_HERO_VARIANTS,
  getHeroCharScale,
  getStyle2VisibleRange,
  getStyle3VisibleRange,
  getStyle4VisibleRange,
  getWildCharScale,
  WILD_HERO_VARIANTS,
} from '../utils/lyricsLayout'
import { DEFAULT_COLOR_TRANSITION_MS } from '../hooks/useSmoothedColor'
import { formatDuration } from '../utils/format'
import { ProgressBar } from '../components/player'
import LyricsWindowsImmersive from '../components/player/LyricsWindowsImmersive'
import LyricsFlatImmersive from '../components/player/LyricsFlatImmersive'
import LyricsWildImmersive from '../components/player/LyricsWildImmersive'
import CrossfadeImage from '../components/CrossfadeImage'
import { buildFlatLyricsPalette } from '../utils/lyricsPalette'
import { calmLyricsAccent, calmLyricsSecondaryAccent } from '../utils/lyricsAccent'
import {
  readImmersiveLyricsStyle,
  writeImmersiveLyricsStyle,
  type ImmersiveLyricsStyle,
} from '../utils/lyricsStyle'
import {
  useLyricOffsetValue,
  setLyricOffsetMs as changeLyricOffsetMs,
  formatLyricOffset,
  LYRIC_OFFSET_STEP_MS,
  MIN_LYRIC_OFFSET_MS,
  MAX_LYRIC_OFFSET_MS,
} from '../hooks/useLyricOffset'

interface WildHeroToken {
  kind: 'word' | 'char' | 'space'
  text: string
  start: number
}

// 样式4 当前句分词：英文 / 数字单词（含内部撇号、连字符）保持为一个不可断开的整体，
// 中文与标点仍逐字做大小微扰，空白保留为可换行间隔。
function tokenizeWildHeroText(text: string): WildHeroToken[] {
  const re = /[\p{Script=Latin}\p{N}]+(?:['’-][\p{Script=Latin}\p{N}]+)*|\s+|./gsu
  const tokens: WildHeroToken[] = []
  let start = 0
  for (const match of text.matchAll(re)) {
    const raw = match[0]
    let kind: WildHeroToken['kind'] = 'char'
    if (/^\s+$/u.test(raw)) kind = 'space'
    else if (/^[\p{Script=Latin}\p{N}]/u.test(raw)) kind = 'word'
    tokens.push({ kind, text: raw, start })
    start += Array.from(raw).length
  }
  return tokens
}

/** 歌词字号（非当前行 px）：右键歌词区可调，持久化到 localStorage */
const LYRIC_FONT_SIZE_KEY = 'jlocal:lyrics-font-size'
const DEFAULT_LYRIC_FONT_SIZE = 24
const MIN_LYRIC_FONT_SIZE = 16
const MAX_LYRIC_FONT_SIZE = 40
/** 全屏歌词当前高亮行相对普通行的放大倍率（保持与原先 30/24 的视觉比例一致） */
const CURRENT_LINE_SCALE = 1.25
/** 正常歌词页当前行相对普通行的放大倍率：与上下歌词接近、只略大一点即可 */
const NORMAL_CURRENT_LINE_SCALE = 1.18
/** 全屏歌词切歌：旧歌词淡出后延迟多久再换新歌词并淡入（ms） */
const LYRICS_SONG_SWAP_FADE_MS = 240
/** 样式 3 切歌：保留快速响应，但改为柔和的淡出 + 延迟换词 + 慢淡入，避免生硬跳变 */
const FX_SONG_SWAP_FADE_MS = 180
/** 样式 3 场景底色 / 当前句滚动也走短过渡，避免切歌时整屏背景被拉长 */
const FX_COLOR_TRANSITION_MS = 320
const FX_LYRIC_SCROLL_TRANSITION = 'transform 0.42s cubic-bezier(0.22, 1, 0.36, 1)'

/** 放大歌词界面风格选项：统一在歌词右键菜单中切换，后续新增歌词格式只需往这里追加 */
const IMMERSIVE_STYLE_OPTIONS: Array<{
  value: ImmersiveLyricsStyle
  label: string
}> = [
  { value: 'classic', label: '1' },
  { value: 'flat-fx', label: '2' },
  { value: 'windows', label: '3' },
  { value: 'wild', label: '4' },
]

function clampLyricFontSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_LYRIC_FONT_SIZE
  return Math.max(MIN_LYRIC_FONT_SIZE, Math.min(MAX_LYRIC_FONT_SIZE, Math.round(size)))
}

function readLyricFontSize(): number {
  try {
    const raw = localStorage.getItem(LYRIC_FONT_SIZE_KEY)
    if (!raw) return DEFAULT_LYRIC_FONT_SIZE
    return clampLyricFontSize(Number(raw))
  } catch {
    return DEFAULT_LYRIC_FONT_SIZE
  }
}

interface LyricsViewProps {
  onClose: () => void
  /** Agent 通过白名单命令指定歌词样式时，直接进入对应沉浸样式 */
  agentStyleRequest?: { style: ImmersiveLyricsStyle; seq: number } | null
}

interface LyricLine {
  time: number
  text: string
}

export default function LyricsView({ onClose, agentStyleRequest }: LyricsViewProps) {
  const currentSong = usePlayerStore((state) => state.currentSong)
  const lyricsRevision = useSyncExternalStore(
    subscribeLyricsRefresh,
    getLyricsRefreshRevision,
    getLyricsRefreshRevision
  )
  const isPlaying = usePlayerStore((state) => state.isPlaying)
  const seek = usePlayerStore((state) => state.seek)
  const togglePlay = usePlayerStore((state) => state.togglePlay)
  const duration = usePlayerStore((state) => state.duration)
  const playNext = usePlayerStore((state) => state.playNext)
  const playPrev = usePlayerStore((state) => state.playPrev)
  const navigateEntity = useEntityNavStore((state) => state.navigate)
  // 沉浸歌词快捷操作：喜欢 / 隐藏 / 加入歌单
  const toggleLike = useLibraryStore((state) => state.toggleLike)
  const toggleHidden = useLibraryStore((state) => state.toggleHidden)
  const isLiked = useLibraryStore((state) =>
    currentSong ? state.likedPaths.has(currentSong.path) : false
  )
  const isHidden = useLibraryStore((state) =>
    currentSong ? state.hiddenPaths.has(currentSong.path) : false
  )
  const openAddToPlaylist = usePlaylistDialogStore((state) => state.openAdd)

  const [lyricLines, setLyricLines] = useState<LyricLine[]>([])
  const [lineIndex, setLineIndex] = useState(-1)
  const [isLoading, setIsLoading] = useState(false)
  const [lyricsFading, setLyricsFading] = useState(false)
  const [isUserScrolling, setIsUserScrolling] = useState(false)
  const [isMouseOverLyrics, setIsMouseOverLyrics] = useState(false)
  const [lyricFontSize, setLyricFontSize] = useState(readLyricFontSize)
  // 样式2 当前歌词字号按字数 + 歌词可用视口尺寸估算；只随窗口尺寸变化更新
  const [style2Viewport, setStyle2Viewport] = useState({ width: 0, height: 0 })
  const lyricOffsetMs = useLyricOffsetValue(currentSong?.path)
  const [fontMenu, setFontMenu] = useState<{ x: number; y: number } | null>(null)
  // 沉浸全屏歌词：独立内部状态，只影响本视图渲染方式，不改动 App 的侧栏 / 底栏状态
  const [isImmersive, setIsImmersive] = useState(false)
  const [immersiveLeaving, setImmersiveLeaving] = useState(false)
  // 沉浸样式之间切换时屏蔽根节点的入场透明度动画，避免旧根卸载后主界面从透明中闪出来
  const [suppressImmersiveEnter, setSuppressImmersiveEnter] = useState(false)
  // 放大歌词界面风格：原版（macOS 玻璃舞台）/ Windows 适配版，默认按平台选择并持久化
  const [immersiveStyle, setImmersiveStyle] =
    useState<ImmersiveLyricsStyle>(readImmersiveLyricsStyle)
  const agentStyleSeqRef = useRef<number | null>(null)
  const immersiveTimerRef = useRef<number | null>(null)
  const isImmersiveRef = useRef(false)
  const immersiveLeavingRef = useRef(false)
  const immersiveStyleRef = useRef<ImmersiveLyricsStyle>(immersiveStyle)
  isImmersiveRef.current = isImmersive
  immersiveLeavingRef.current = immersiveLeaving
  immersiveStyleRef.current = immersiveStyle
  const fontMenuRef = useRef<HTMLDivElement>(null)
  const fontMenuOpenRef = useRef(false)
  fontMenuOpenRef.current = fontMenu !== null
  // 歌词平移模式：高亮固定在中间，内容用 transform 流动
  // 直接用 ref + DOM 操作，避免 React state 渲染时序导致 transition/transform 不生效
  const lyricsContainerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null) // 被 transform 平移的内容容器
  const currentLineRef = useRef<HTMLDivElement>(null)
  const lyricParserRef = useRef<LyricParser | null>(null)
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lyricLinesRef = useRef<LyricLine[]>([])
  const autoOffsetRef = useRef(0) // 自动偏移（让当前行到容器中间）
  const manualOffsetRef = useRef(0) // 用户滚轮手动偏移（临时浏览）
  const loadedLyricPathRef = useRef<string | null>(null)
  const lastSyncedSongPathRef = useRef<string | null>(null)
  lyricLinesRef.current = lyricLines

  // C8 修复：订阅全局 coverStore，避免独立调用 useSongCover+useAlbumColor
  const coverBase64 = useCoverStore((s) => s.cover)
  const coverStorePath = useCoverStore((s) => s.path)
  const coverStoreLoading = useCoverStore((s) => s.isLoading)
  const storeLyricsColor = useCoverStore((s) => s.colors.lyrics)
  const colorsPath = useCoverStore((s) => s.colorsPath)
  const primaryColor = useThemeStore(selectPrimaryColor)
  const songPath = currentSong?.path ?? null
  // 切歌瞬间封面/取色是异步的：新颜色未解析完成前传 null，保留当前显示色（不闪回默认黑），
  // 新颜色到达后再用 useSmoothedColor 在约 1s 内缓入缓出插值；所有派生强调色 / 玻璃底色随它连续变化。
  const colorTarget = storeLyricsColor ?? (colorsPath === songPath ? '#181818' : null)
  const bgColor = useSmoothedColor(
    colorTarget,
    '#181818',
    immersiveStyle === 'flat-fx' ? FX_COLOR_TRANSITION_MS : DEFAULT_COLOR_TRANSITION_MS
  )
  // 基础歌词右键菜单位于 body 传送门内：平面主题对齐底边栏深度，其余主题跟随全局表面与毛玻璃
  const playerBarSurface = usePlayerBarSurface(DEFAULT_COLOR_TRANSITION_MS)
  const fontMenuBgMode = useBackgroundStore((s) => s.mode)
  const fontMenuGlass = useBackgroundStore((s) => s.glass)
  const useFlatFontMenuBg = getMainBackgroundKind(fontMenuBgMode) === 'plane' && !fontMenuGlass

  // 沉浸模式的强调色从专辑主色提亮得到（无封面 / 灰阶封面时回退主题色），
  // 让线条、光晕、当前歌词高亮都和当前专辑封面联动。
  let immersiveAccent = primaryColor
  try {
    const albumBase = colord(bgColor)
    if (albumBase.isValid() && albumBase.toHsl().s >= 6) {
      immersiveAccent = albumBase.lighten(0.28).saturate(0.22).toHex()
    }
  } catch {
    immersiveAccent = primaryColor
  }
  // 样式 3 的场景（画布 + 光晕 + 玻璃染色）整屏都吃专辑色，高饱和封面下仍容易刺眼：
  // 在通用护栏之上再压一档强调色与色板饱和度，只保留专辑色相和深浅层次。
  const isFxScene = immersiveStyle === 'flat-fx'
  immersiveAccent = calmLyricsAccent(immersiveAccent, isFxScene ? 0.36 : 0.6)
  const immersiveAccentSoft = colord(immersiveAccent).alpha(0.14).toRgbString()
  const immersiveAccentGlow = colord(immersiveAccent).alpha(0.3).toRgbString()
  // 平面 / 平面特效歌词的专辑色板：所有底色从专辑主色提亮并混入强调色，避免纯黑面板
  const flatPalette = buildFlatLyricsPalette(
    bgColor,
    immersiveAccent,
    isFxScene ? { maxSaturation: 0.34 } : undefined
  )
  // 液态玻璃（0.15.1.10）棱彩色散副色：从专辑强调色旋转色相派生，保证和封面同源又不跑偏
  const immersiveAccent2 = calmLyricsSecondaryAccent(
    colord(immersiveAccent).rotate(58).lighten(0.1).toHex()
  )
  const immersiveAccent3 = calmLyricsSecondaryAccent(
    colord(immersiveAccent).rotate(-68).lighten(0.16).toHex()
  )
  const immersiveAccentText = calmLyricsAccent(
    colord(immersiveAccent).lighten(0.34).saturate(0.06).toHex(),
    0.5
  )
  // 播放主按钮在专辑色基础上再提亮一档，避免深色专辑下按钮发暗
  const immersivePlayBg = ensureReadableAccent(
    calmLyricsAccent(colord(immersiveAccent).lighten(0.08).saturate(0.24).toHex(), 0.74)
  )
  const immersiveVars = {
    '--lyrics-accent': immersiveAccent,
    '--lyrics-accent-2': immersiveAccent2,
    '--lyrics-accent-3': immersiveAccent3,
    '--lyrics-accent-soft': immersiveAccentSoft,
    '--lyrics-accent-glow': immersiveAccentGlow,
  } as React.CSSProperties

  // 歌词页封面是 280×280，coverStore 里的 200px 图会被放大而发糊：
  // 单独取 512px 高清档，拿到前先用 200px 顶上（避免空白闪烁）
  const { cover: hdCover } = useSongCover(currentSong?.path, 'xlarge')
  const rawCover = hdCover ?? coverBase64
  // 切歌时新封面未就绪先保留上一张（CrossfadeImage 负责新旧淡入过渡），
  // 只有「当前歌曲已加载完且确实没有封面」时才清空回占位图标。
  const lastCoverRef = useRef<string | null>(null)
  const coverSettledEmpty = coverStorePath === songPath && !coverStoreLoading && !rawCover
  if (rawCover) {
    lastCoverRef.current = rawCover
  } else if (coverSettledEmpty) {
    lastCoverRef.current = null
  }
  const coverSrc = rawCover ?? (coverSettledEmpty ? null : lastCoverRef.current)

  // isPaused 直接派生自 isPlaying，无需独立 state（避免额外渲染）
  const isPaused = !isPlaying

  // ---- 退场：先播完淡出动画再真正卸载 ----
  // 原来点叉 / 点左边缘 / 按 Esc 都是瞬间消失，观感很突兀。
  const [closing, setClosing] = useState(false)
  const closeTimerRef = useRef<number | null>(null)

  const handleClose = useCallback(() => {
    if (closing) return
    setClosing(true)
    closeTimerRef.current = window.setTimeout(onClose, 150)
  }, [closing, onClose])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current)
    }
  }, [])

  // 进入沉浸模式：纯 CSS transform/opacity 入场
  const handleEnterImmersive = useCallback(() => {
    if (immersiveTimerRef.current) {
      window.clearTimeout(immersiveTimerRef.current)
      immersiveTimerRef.current = null
    }
    setFontMenu(null)
    setImmersiveLeaving(false)
    setSuppressImmersiveEnter(false)
    setIsImmersive(true)
    useOperationLogStore.getState().log('歌词模式', '进入沉浸全屏歌词')
  }, [])

  // 退出沉浸模式：先播 140ms 退场（只做 opacity，避免整页缩放重栅格化），再切回正常歌词页
  // 切换放大歌词界面风格：只重渲染对应布局，不动播放状态；选择持久化
  const changeImmersiveStyle = useCallback((style: ImmersiveLyricsStyle) => {
    setFontMenu(null)
    // 已经在沉浸模式下切换样式：新旧沉浸根节点瞬间交接，不播入场淡入
    if (isImmersiveRef.current) setSuppressImmersiveEnter(true)
    setImmersiveStyle(style)
    writeImmersiveLyricsStyle(style)
    useOperationLogStore
      .getState()
      .log(
        '歌词模式',
        `切换放大歌词界面：${
          style === 'windows'
            ? 'Windows 适配版 · 平面'
            : style === 'flat-fx'
              ? '平面特效版'
              : style === 'wild'
                ? '狂野平面版'
                : '原版'
        }`
      )
  }, [])

  // Agent 指定样式：写入持久化偏好并直接进入沉浸全屏；seq 变化时再次触发
  useEffect(() => {
    if (!agentStyleRequest) return
    if (agentStyleSeqRef.current === agentStyleRequest.seq) return
    agentStyleSeqRef.current = agentStyleRequest.seq
    changeImmersiveStyle(agentStyleRequest.style)
    setFontMenu(null)
    setImmersiveLeaving(false)
    setIsImmersive(true)
  }, [agentStyleRequest, changeImmersiveStyle])

  const handleExitImmersive = useCallback(() => {
    if (immersiveTimerRef.current) {
      window.clearTimeout(immersiveTimerRef.current)
      immersiveTimerRef.current = null
    }
    setFontMenu(null)
    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null
    const reduceMotion = mediaQuery?.matches === true
    if (reduceMotion) {
      setIsImmersive(false)
      setImmersiveLeaving(false)
    } else {
      setImmersiveLeaving(true)
      immersiveTimerRef.current = window.setTimeout(() => {
        immersiveTimerRef.current = null
        setIsImmersive(false)
        setImmersiveLeaving(false)
      }, 140)
    }
    useOperationLogStore.getState().log('歌词模式', '退出沉浸全屏歌词')
  }, [])

  useEffect(() => {
    return () => {
      if (immersiveTimerRef.current) {
        window.clearTimeout(immersiveTimerRef.current)
        immersiveTimerRef.current = null
      }
    }
  }, [])

  // Esc 走全局分层栈 + 退场动画；字号右键菜单开着时，第一次 Esc 只关菜单
  useEscapeLayer(true, () => {
    if (fontMenuOpenRef.current) {
      setFontMenu(null)
      return
    }
    // Esc 在沉浸模式先退回正常歌词页，不直接关闭歌词
    if (isImmersiveRef.current) {
      if (!immersiveLeavingRef.current) handleExitImmersive()
      return
    }
    handleClose()
  })

  // 外部请求关闭（如点击左侧栏空白处）：同样走退场动画，而不是被 App 直接卸载
  useEffect(() => {
    const onRequestClose = () => handleClose()
    window.addEventListener(CLOSE_LYRICS_EVENT, onRequestClose)
    return () => window.removeEventListener(CLOSE_LYRICS_EVENT, onRequestClose)
  }, [handleClose])

  const backgroundMode = useBackgroundStore((s) => s.mode)
  const backgroundKind = getMainBackgroundKind(backgroundMode)
  // 平面 1 / 平面 2 为不透明纯色页；渐变 / 模糊主题让整屏背景穿透
  const usesThemeBackground = backgroundKind !== 'plane'

  const rootClassName = cn(
    'h-full flex relative overflow-hidden',
    'transition-opacity duration-150 ease-out',
    closing ? 'opacity-0 pointer-events-none' : 'opacity-100'
  )

  // 外部订阅 currentTime，仅在歌词行变化时触发 React 重渲染（避免 60fps 重渲染）
  useEffect(() => {
    let lastLineIdx = -1

    // 根据 currentTime 计算当前行索引（二分搜索 O(log n)，歌词时间戳已排序）
    const computeLineIndex = (currentTime: number) => {
      const lines = lyricLinesRef.current
      if (lines.length === 0) return -1
      // 偏移正值 = 歌词延后显示：用更早的音频时间查行，当前行变化得晚 0.5s
      const timeMs = currentTime * 1000 - lyricOffsetMs
      // 找最大的 i 使得 lines[i].time <= timeMs
      let lo = 0,
        hi = lines.length - 1,
        result = -1
      while (lo <= hi) {
        const mid = (lo + hi) >> 1
        if (lines[mid].time <= timeMs) {
          result = mid
          lo = mid + 1
        } else {
          hi = mid - 1
        }
      }
      return result
    }

    // 立即用当前 currentTime 计算一次，不等 subscribe 触发
    // 解决：歌词加载完成后 subscribe 重新注册，若 currentTime 未变化则 lineIndex 一直是 -1
    const initialIdx = computeLineIndex(usePlayerStore.getState().currentTime)
    if (initialIdx !== lastLineIdx) {
      lastLineIdx = initialIdx
      setLineIndex(initialIdx)
    }

    const unsubscribe = usePlayerStore.subscribe((state) => {
      const currentTime = state.currentTime
      const newIdx = computeLineIndex(currentTime)
      if (newIdx !== lastLineIdx) {
        lastLineIdx = newIdx
        setLineIndex(newIdx)
      }
    })
    return unsubscribe
  }, [lyricLines, lyricOffsetMs])

  useEffect(() => {
    const songPath = currentSong?.path
    if (!songPath) {
      setLyricLines([])
      setLineIndex(-1)
      setIsLoading(false)
      setLyricsFading(false)
      loadedLyricPathRef.current = null
      return
    }

    let cancelled = false
    let fadeTimer: ReturnType<typeof setTimeout> | null = null
    const log = useOperationLogStore.getState().log
    const previousPath = loadedLyricPathRef.current
    const isSongSwitch =
      previousPath !== null && previousPath !== songPath && lyricLinesRef.current.length > 0

    const applyLyrics = (source: { content?: string } | null | undefined) => {
      if (cancelled) return
      if (source?.content) {
        if (lyricParserRef.current) {
          lyricParserRef.current.pause()
        }

        lyricParserRef.current = new LyricParser({
          onPlay: () => {},
          onSetLyric: (lines: LyricLine[]) => {
            if (!cancelled) setLyricLines(lines)
          },
          offset: 100,
          isRemoveBlankLine: true,
        })

        lyricParserRef.current.setLyric(source.content)
        log('歌词加载', `${currentSong?.title || '未知'} - ${source.content.length} 字符`)
      } else {
        setLyricLines([])
        log('歌词加载', `${currentSong?.title || '未知'} - 无歌词`)
      }
      loadedLyricPathRef.current = songPath
      setLyricsFading(false)
      setIsLoading(false)
    }

    // 切歌时旧歌词淡出再换新词：样式 3 用极短快切，其余全屏样式保留 240ms 平滑过渡
    const isFxFastSwap = immersiveStyleRef.current === 'flat-fx'
    const swapFadeMs = isFxFastSwap ? FX_SONG_SWAP_FADE_MS : LYRICS_SONG_SWAP_FADE_MS
    const scheduleApply = (source: { content?: string } | null | undefined) => {
      if (isSongSwitch) {
        setLyricsFading(true)
        fadeTimer = setTimeout(() => {
          fadeTimer = null
          applyLyrics(source)
        }, swapFadeMs)
      } else {
        applyLyrics(source)
      }
    }
    const cleanup = () => {
      cancelled = true
      if (fadeTimer) clearTimeout(fadeTimer)
      if (lyricParserRef.current) {
        lyricParserRef.current.pause()
      }
    }

    // 底栏 / 启动预加载通常已经把当前歌曲歌词放进共享缓存：命中时同步渲染，不再闪「加载歌词中...」
    const cachedSource = getCachedLyricSource(songPath)
    if (cachedSource !== undefined) {
      scheduleApply(cachedSource)
      return cleanup
    }

    setIsLoading(true)
    loadLyricSource(songPath)
      .then((source) => {
        if (cancelled) return
        scheduleApply(source)
      })
      .catch((e) => {
        console.error('Failed to load lyrics:', e)
        if (cancelled) return
        setLyricLines([])
        loadedLyricPathRef.current = songPath
        log('歌词加载', currentSong?.title, e instanceof Error ? e.message : String(e))
        setLyricsFading(false)
        setIsLoading(false)
      })

    return cleanup
  }, [currentSong?.path, currentSong?.title, lyricsRevision])

  // 直接操作 DOM 应用 transform，绕过 React state 渲染时序
  // 避免 setContentOffset 后 style 不立即生效导致 transition 动画丢失
  const applyTransform = useCallback((transition: string) => {
    const el = contentRef.current
    if (!el) return
    el.style.transition = transition
    el.style.transform = `translateY(${autoOffsetRef.current + manualOffsetRef.current}px)`
  }, [])

  // 把当前行重新对齐到视口中心，并应用到内容容器
  const syncCurrentLineTransform = useCallback(
    (transition: string, resetManual: boolean) => {
      const container = lyricsContainerRef.current
      if (!container) return

      // 还没有当前行（未开始播放 / 第一句时间戳之前）：把已渲染歌词整块居中，
      // 避免残留上一首的位移把开头几行顶出可视区。
      if (lineIndex < 0) {
        const content = contentRef.current
        const contentHeight = content?.offsetHeight ?? 0
        autoOffsetRef.current = Math.max(0, (container.clientHeight - contentHeight) / 2)
        if (resetManual) manualOffsetRef.current = 0
        applyTransform(transition)
        return
      }

      // ref 可能因 motion.div 设置时机问题为 null，用 querySelector 兜底
      let line: HTMLElement | null = currentLineRef.current
      if (!line) {
        line = container.querySelector(`[data-line-index="${lineIndex}"]`)
      }
      if (!line) return

      // offsetTop 是布局位置，不受 transform 影响（transform 是视觉变换）
      // container 是 offsetParent（有 position: relative）
      const lineCenter = line.offsetTop + line.offsetHeight / 2
      // 样式2 / 样式3 当前句上移到视口约 30% 处；其余模式保持垂直居中
      const anchorY = computeLyricsViewportAnchor(
        container.clientHeight,
        isImmersiveRef.current,
        immersiveStyle
      )
      autoOffsetRef.current = anchorY - lineCenter
      if (resetManual) manualOffsetRef.current = 0
      applyTransform(transition)
    },
    [applyTransform, lineIndex, immersiveStyle]
  )

  // 自动平移歌词内容：让当前行固定在上方约 30% 处（高亮不动，内容流动）
  // 依赖 lyricLines：歌词加载完成时也触发，解决"进入页面不滚动"问题
  useEffect(() => {
    if (isUserScrolling) return
    if (lyricLines.length === 0) return
    const currentPath = currentSong?.path ?? null
    const songChanged = lastSyncedSongPathRef.current !== currentPath
    lastSyncedSongPathRef.current = currentPath
    // 更慢、无回弹的平滑滑动：切行 / 调字号 / 切歌后歌词流顺滑归位；
    // 样式 3 走短过渡，切歌和切行都接近快切，不再被长动画拖住
    const transition =
      immersiveStyle === 'flat-fx'
        ? FX_LYRIC_SCROLL_TRANSITION
        : 'transform 0.95s cubic-bezier(0.22, 1, 0.36, 1)'
    if (songChanged) {
      // 切歌后先把位移清掉，避免从上一首的滚动位置滑到新歌当前位置
      const content = contentRef.current
      if (content) {
        content.style.transition = 'none'
        content.style.transform = 'translateY(0px)'
      }
      autoOffsetRef.current = 0
      manualOffsetRef.current = 0
      const rafId = requestAnimationFrame(() => {
        syncCurrentLineTransform(transition, true)
      })
      return () => cancelAnimationFrame(rafId)
    }
    syncCurrentLineTransform(transition, true)
  }, [
    lineIndex,
    isUserScrolling,
    lyricLines,
    lyricFontSize,
    isImmersive,
    immersiveStyle,
    style2Viewport.width,
    style2Viewport.height,
    currentSong?.path,
    syncCurrentLineTransform,
  ])

  // 样式2：监听歌词可用视口尺寸，用于按字数估算当前行字号（只在尺寸变化时更新）
  useEffect(() => {
    if (!isImmersive || (immersiveStyle !== 'windows' && immersiveStyle !== 'wild')) return
    const el = lyricsContainerRef.current
    if (!el) return
    const update = () => {
      const width = el.clientWidth
      const height = el.clientHeight
      setStyle2Viewport((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height }
      )
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    if (typeof observer.observe !== 'function') return
    observer.observe(el)
    return () => observer.disconnect()
  }, [isImmersive, immersiveStyle])

  // 窗口尺寸变化 / 切换 immersive 布局时重新居中对齐，避免高亮行被挤出可视区
  useEffect(() => {
    const container = lyricsContainerRef.current
    if (!container || typeof ResizeObserver === 'undefined') return
    let rafId = 0
    const observer = new ResizeObserver(() => {
      if (isUserScrolling || lyricLinesRef.current.length === 0) return
      cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(() => {
        syncCurrentLineTransform('transform 0.2s ease-out', false)
      })
    })
    // 测试环境的 ResizeObserver 桩可能不完整
    if (typeof observer?.observe !== 'function') return
    observer.observe(container)
    return () => {
      cancelAnimationFrame(rafId)
      observer.disconnect()
    }
  }, [
    isUserScrolling,
    isImmersive,
    immersiveStyle,
    lyricLines.length,
    lyricFontSize,
    syncCurrentLineTransform,
  ])

  // 事件委托：单一 onClick 处理所有歌词行点击
  const handleLyricClick = useCallback(
    (e: React.MouseEvent) => {
      const target = e.currentTarget as HTMLElement
      const timeStr = target.dataset.time
      if (timeStr) {
        // clamp 到 [0, duration]，防止异常 LRC 时间戳 seek 到无效位置
        // 跳转时间要把歌词偏移补回来：延后 0.5s 时实际应 seek 到 时间戳 + 0.5s
        const rawTime = Number(timeStr) / 1000 + lyricOffsetMs / 1000
        const maxTime = currentSong?.duration ?? 0
        const clampedTime =
          maxTime > 0 ? Math.max(0, Math.min(maxTime, rawTime)) : Math.max(0, rawTime)
        seek(clampedTime).catch(createErrorHandler('歌词跳转'))
        useOperationLogStore.getState().log('歌词跳转', `→ ${clampedTime.toFixed(1)}s`)
      }
    },
    [seek, currentSong, lyricOffsetMs]
  )

  const handleCoverClick = useCallback(async () => {
    await togglePlay()
  }, [togglePlay])

  // 歌词页的歌手 / 专辑名可点击：复用列表行的全局跳转通道，
  // App 收到请求后会关闭歌词页并切到专辑视图，由 AlbumsView 打开对应详情。
  const handleOpenAlbum = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      if (!currentSong?.album?.trim()) return
      navigateEntity({ type: 'album', key: albumKeyOfSong(currentSong) })
    },
    [navigateEntity, currentSong]
  )

  const handleOpenArtist = useCallback(
    (name: string) => (e: React.MouseEvent) => {
      e.stopPropagation()
      navigateEntity({ type: 'artist', key: artistKeyOfName(name) })
    },
    [navigateEntity]
  )

  // 调整歌词字号并持久化（字号变化不挂 CSS font-size 过渡：会逐帧触发布局重排）
  const changeLyricFontSize = useCallback((next: number) => {
    const clamped = clampLyricFontSize(next)
    setLyricFontSize(clamped)
    try {
      localStorage.setItem(LYRIC_FONT_SIZE_KEY, String(clamped))
    } catch {
      // localStorage 不可用时静默忽略
    }
  }, [])

  // 歌词区右键：在指针处打开字号 / 偏移调节浮层（夹到视口内，不被窗口边缘裁掉）
  const handleLyricsContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const MENU_W = 208
    const MENU_H = isImmersiveRef.current ? 364 : 284
    setFontMenu({
      x: Math.max(8, Math.min(e.clientX, window.innerWidth - MENU_W - 8)),
      y: Math.max(8, Math.min(e.clientY, window.innerHeight - MENU_H - 8)),
    })
  }, [])

  // 点击菜单外部关闭字号浮层
  useEffect(() => {
    if (!fontMenu) return
    const onPointerDown = (e: PointerEvent) => {
      if (fontMenuRef.current?.contains(e.target as Node)) return
      setFontMenu(null)
    }
    const onDismiss = () => setFontMenu(null)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('resize', onDismiss)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('resize', onDismiss)
    }
  }, [fontMenu])

  // 用户滚轮：临时手动浏览歌词（调整 manualOffset），6 秒后恢复自动跟随
  // 用 wheel 而非 onScroll：wheel 只在用户主动滚动时触发，程序 transform 不触发
  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      const wasScrolling = isUserScrolling
      setIsUserScrolling(true)
      // 滚轮向下（deltaY > 0）→ 内容向上（manualOffset 减小）
      manualOffsetRef.current -= e.deltaY
      applyTransform('transform 0.1s ease-out')

      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current)
      }

      scrollTimeoutRef.current = setTimeout(() => {
        setIsUserScrolling(false)
        useOperationLogStore.getState().log('歌词滚动', '恢复自动跟随', `lineIndex=${lineIndex}`)
      }, 6000)

      // 仅在滚动开始时记录一次，避免日志爆炸
      if (!wasScrolling) {
        useOperationLogStore.getState().log('歌词滚动', '用户手动浏览', `lineIndex=${lineIndex}`)
      }
    },
    [applyTransform, isUserScrolling, lineIndex]
  )

  // 手动回到当前播放行：清除手动偏移，立即恢复自动跟随
  const handleResumeFollow = useCallback(() => {
    if (scrollTimeoutRef.current) {
      clearTimeout(scrollTimeoutRef.current)
    }
    manualOffsetRef.current = 0
    setIsUserScrolling(false)
    useOperationLogStore.getState().log('歌词滚动', '手动归位', `lineIndex=${lineIndex}`)
  }, [lineIndex])

  const handleMouseEnter = useCallback(() => {
    setIsMouseOverLyrics(true)
  }, [])

  const handleMouseLeave = useCallback(() => {
    setIsMouseOverLyrics(false)
  }, [])

  useEffect(() => {
    return () => {
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current)
      }
    }
  }, [])

  if (!currentSong) {
    return (
      <div
        className={cn(
          'h-full flex flex-col items-center justify-center bg-black/20 text-zinc-600',
          'transition-opacity duration-200',
          closing ? 'opacity-0 pointer-events-none' : 'opacity-100'
        )}
      >
        <p>暂无歌曲</p>
        <motion.button
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.97 }}
          onClick={handleClose}
          className="mt-4 px-4 py-2 rounded-full bg-white/5 hover:bg-white/10 transition-colors text-sm"
        >
          返回
        </motion.button>
      </div>
    )
  }

  const title = currentSong.title || '未知歌曲'
  const albumRaw = currentSong.album?.trim() ?? ''
  const album = albumRaw || '未知专辑'
  const artistNames = parseArtists(currentSong.artist)
  const artist = artistNames.length ? artistNames.join(' / ') : '未知歌手'
  const songDuration = (duration && duration > 0 ? duration : currentSong.duration) || 0

  /** 标准歌词界面的简洁字号调节：只保留一个减号和一个加号，正常 / 沉浸模式共用 */
  const renderFontSizeControls = (variant: 'classic' | 'flat' | 'wild' | 'normal') => {
    const isWild = variant === 'wild'
    const btnClass = cn(
      'hit-expand-y [--hit-expand:6px] w-8 h-8 flex items-center justify-center transition-[color,background-color,transform] duration-200 disabled:opacity-30 disabled:pointer-events-none',
      isWild
        ? // 样式4：与平面海报一致的方块反馈，悬停 / 按下不再出现圆形底色
          'rounded-none hover:bg-white/15 hover:text-white focus-visible:bg-white/15 active:bg-white/25 active:scale-95'
        : 'rounded-full hover:bg-white/15 hover:text-white active:scale-90'
    )
    return (
      <div
        data-no-drag
        className={cn(
          'relative flex items-center transition-colors duration-300',
          (variant === 'classic' || variant === 'flat') &&
            'gap-0.5 rounded-full border border-white/20 p-1 text-white/85',
          variant === 'classic' && 'lg-glass',
          variant === 'flat' && 'border-white/15 bg-black/20 text-white/85',
          // 样式4：彻底去掉字号控件外圈亮框与内边距，只保留裸图标按钮
          isWild && 'gap-1 p-0 text-white/85',
          variant === 'normal' &&
            'gap-0.5 rounded-full border border-white/10 bg-black/25 p-1 text-zinc-300'
        )}
      >
        <Tooltip label="缩小歌词">
          <button
            type="button"
            data-no-drag
            aria-label="缩小歌词"
            disabled={lyricFontSize <= MIN_LYRIC_FONT_SIZE}
            onClick={() => changeLyricFontSize(lyricFontSize - 2)}
            className={btnClass}
          >
            <Minus size={15} />
          </button>
        </Tooltip>
        <span aria-hidden="true" className="w-px h-4 bg-white/10" />
        <Tooltip label="放大歌词">
          <button
            type="button"
            data-no-drag
            aria-label="放大歌词"
            disabled={lyricFontSize >= MAX_LYRIC_FONT_SIZE}
            onClick={() => changeLyricFontSize(lyricFontSize + 2)}
            className={btnClass}
          >
            <Plus size={15} />
          </button>
        </Tooltip>
      </div>
    )
  }

  /**
   * 沉浸歌词共用的右上角退出按钮：所有样式固定在同一位置。
   * 歌词样式统一在歌词区域右键菜单中切换，界面内不再常驻样式切换按钮。
   */
  const renderImmersiveTopControls = (surface: 'glass' | 'flat', extraClass?: string) => {
    const flat = surface === 'flat'
    return (
      <div
        data-no-drag
        className={cn(
          'lyrics-immersive-top-controls lyrics-flat-top-controls absolute right-6 top-5 z-30 flex items-center gap-2',
          extraClass
        )}
      >
        <Tooltip label="退出全屏歌词 (Esc)" side="bottom" align="right">
          <button
            type="button"
            data-no-drag
            onClick={handleExitImmersive}
            aria-label="退出全屏歌词"
            className={cn(
              'flex h-9 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium text-white/85 transition-[background-color,border-color,transform] duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60',
              flat
                ? 'border border-white/15 bg-black/20 hover:bg-white/12 hover:text-white'
                : 'lg-glass border border-white/20 hover:bg-white/12 hover:text-white'
            )}
          >
            <Minimize2 size={14} />
            <span>退出</span>
          </button>
        </Tooltip>
      </div>
    )
  }

  /** 歌词滚动区：正常歌词页与沉浸全屏共用同一套 DOM 引用 / 滚轮 / 点击 / 右键逻辑 */
  const renderLyricsPane = (variant: 'normal' | 'classic' | 'windows' | 'flat-fx' | 'wild') => {
    const immersive = variant !== 'normal'
    const fxStyle = variant === 'flat-fx'
    const wildStyle = variant === 'wild'
    const winStyle = variant === 'windows' || fxStyle || wildStyle
    return (
      <div
        className={cn(
          'relative h-full min-w-0 flex-1 flex flex-col',
          winStyle
            ? wildStyle
              ? 'lyrics-flat-lyrics lyrics-wild-lyrics lyrics-style4-pane'
              : fxStyle
                ? 'lyrics-flat-lyrics lyrics-liquid-lyrics lg-glass rounded-[32px] overflow-hidden lyrics-liquid-fx'
                : 'lyrics-flat-lyrics lyrics-style2-pane'
            : immersive
              ? 'lyrics-immersive-panel lg-glass rounded-[38px] overflow-hidden'
              : 'py-8 z-10'
        )}
        style={
          winStyle
            ? fxStyle
              ? {
                  backgroundColor: colord(flatPalette.panel).alpha(0.18).toRgbString(),
                  backgroundImage: `radial-gradient(110% 100% at 0% 0%, ${colord(immersiveAccent).alpha(0.09).toRgbString()} 0%, transparent 52%), linear-gradient(180deg, rgba(255,255,255,0.065) 0%, rgba(255,255,255,0.024) 100%)`,
                  borderColor: colord(immersiveAccent).alpha(0.24).toRgbString(),
                  boxShadow: `inset 0 1px 0 rgba(255,255,255,0.62), inset 0 -1px 0 rgba(255,255,255,0.08), 0 28px 64px -30px rgba(0,0,0,0.5), 0 0 56px -40px ${immersiveAccentGlow}`,
                }
              : undefined
            : immersive
              ? {
                  backgroundColor: 'rgba(255,255,255,0.035)',
                  backgroundImage: `radial-gradient(90% 70% at 92% 0%, ${colord(immersiveAccent).alpha(0.1).toRgbString()} 0%, transparent 56%), radial-gradient(70% 65% at 0% 100%, ${colord(immersiveAccent).alpha(0.06).toRgbString()} 0%, transparent 52%), linear-gradient(180deg, rgba(255,255,255,0.07) 0%, rgba(255,255,255,0.026) 100%)`,
                  borderColor: 'rgba(255,255,255,0.16)',
                  boxShadow: `inset 0 1px 0 rgba(255,255,255,0.6), inset 0 -1px 0 rgba(255,255,255,0.08), 0 30px 72px -32px rgba(0,0,0,0.52), 0 0 84px -56px ${immersiveAccentGlow}`,
                }
              : undefined
        }
        onContextMenu={handleLyricsContextMenu}
        data-context-hint
      >
        {fxStyle && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            {/* 液态特效：焦散光斑 + 漂浮棱彩玻璃带 + 折射光丝 */}
            <div
              className="lg-caustic lg-caustic-b"
              style={{ left: '82%', top: '30%', width: '34vw', height: '34vw' }}
            />
            <div
              className="lg-ribbon lg-ribbon-b"
              style={{ top: '38%', left: '-42%', opacity: 0.22 }}
            />
            <div className="lg-light-streak" style={{ left: '71%', top: '-25%', height: '150%' }} />
            <div
              className="lg-droplet"
              style={{ right: '8%', top: '18%', width: 74, height: 74, animationDelay: '-3s' }}
            />
          </div>
        )}
        {immersive && !winStyle && (
          <>
            {/* 玻璃白细线：顶部回光 + 左侧专辑色光丝 */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/60 to-transparent"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-16 bottom-0 h-px bg-gradient-to-r from-transparent via-white/12 to-transparent"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-10 bottom-10 w-px"
              style={{
                background: `linear-gradient(to bottom, transparent, ${immersiveAccent}, transparent)`,
              }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-14 h-28 w-[2px]"
              style={{
                background: `linear-gradient(to bottom, transparent, ${immersiveAccent}, transparent)`,
                boxShadow: `0 0 20px ${immersiveAccentGlow}`,
              }}
            />
          </>
        )}

        <div
          ref={lyricsContainerRef}
          data-lyrics-scroll=""
          className={cn(
            'flex-1 min-h-0 overflow-hidden relative',
            fxStyle ? 'px-3' : winStyle ? 'px-0' : immersive ? 'px-[4.5vw]' : 'px-8'
          )}
          onWheel={handleWheel}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
        >
          {/* 歌词视口：沉浸模式下用静态 mask 上下渐隐，避免边缘出现"硬切"的歌词行；
            回到当前播放按钮放在视口外，不会被 mask 影响 */}
          <div
            className={cn(
              'h-full overflow-hidden transition-opacity',
              lyricsFading
                ? fxStyle
                  ? 'opacity-0 duration-200 ease-out'
                  : 'opacity-0 duration-200 ease-out'
                : fxStyle
                  ? 'opacity-100 duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
                  : 'opacity-100 duration-[650ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
              fxStyle
                ? 'lyrics-flat-fade'
                : wildStyle
                  ? 'lyrics-wild-fade'
                  : winStyle
                    ? 'lyrics-style2-fade'
                    : immersive
                      ? 'lyrics-immersive-fade'
                      : 'lyrics-normal-fade'
            )}
          >
            {isLoading && lyricLines.length === 0 ? (
              <div className="flex items-center justify-center h-full">
                <div
                  className={cn(
                    'flex items-center gap-2',
                    immersive ? 'text-white/72' : 'text-zinc-600'
                  )}
                >
                  {/* H4 修复：用 Tailwind animate-spin 替代 motion.div，零 JS 开销 */}
                  <div
                    className={cn(
                      'w-4 h-4 border-2 border-t-transparent rounded-full animate-spin',
                      immersive ? 'border-white/40' : 'border-zinc-600'
                    )}
                  />
                  <p className="text-sm">加载歌词中...</p>
                </div>
              </div>
            ) : lyricLines.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full">
                <p className={cn('text-sm', immersive ? 'text-white/62' : 'text-zinc-600')}>
                  暂无歌词
                </p>
                <p className={cn('text-xs mt-2', immersive ? 'text-white/50' : 'text-zinc-700')}>
                  可将 .lrc 歌词文件放在歌曲同目录下
                </p>
              </div>
            ) : (
              <div
                ref={contentRef}
                data-lyrics-content=""
                className={
                  wildStyle
                    ? 'pl-8 pr-20 py-6 text-center'
                    : winStyle
                      ? fxStyle
                        ? 'pl-5 pr-14 pt-8 pb-6 text-left'
                        : 'pl-8 pr-16 py-10 text-center'
                      : immersive
                        ? 'py-24 text-center'
                        : 'py-32 text-center'
                }
              >
                {(() => {
                  const visibleRange =
                    variant === 'windows'
                      ? getStyle2VisibleRange(lineIndex, lyricLines.length)
                      : variant === 'flat-fx'
                        ? getStyle3VisibleRange(lineIndex, lyricLines.length)
                        : variant === 'wild'
                          ? getStyle4VisibleRange(lineIndex, lyricLines.length)
                          : null
                  return lyricLines.map((line, index) => {
                    if (visibleRange && (index < visibleRange.start || index > visibleRange.end)) {
                      return null
                    }
                    const isCurrent = index === lineIndex
                    const isPast = index < lineIndex
                    const distance = Math.abs(index - lineIndex)

                    let opacity = 1
                    if (!isMouseOverLyrics && distance > 2) {
                      opacity = fxStyle
                        ? index > lineIndex
                          ? Math.max(0.55, 1 - Math.max(0, index - lineIndex - 2) * 0.06)
                          : 1
                        : Math.max(0, 1 - (distance - 2) * 0.15)
                    }

                    // 样式3：平面特效，正在播放的歌词是绝对核心；下方保留 7 句上下文填满舞台空白
                    if (fxStyle) {
                      const heroSize = Math.max(48, Math.min(132, Math.round(lyricFontSize * 3.35)))
                      const idleSize = Math.max(12, Math.round(lyricFontSize * 0.6))
                      const lineNo = String(index + 1).padStart(2, '0')
                      const totalNo = String(Math.max(1, lyricLines.length)).padStart(2, '0')

                      return (
                        <div
                          key={`${line.time}-${index}`}
                          data-time={line.time}
                          data-line-index={index}
                          data-playing={isCurrent ? isPlaying : undefined}
                          ref={isCurrent ? currentLineRef : null}
                          onClick={handleLyricClick}
                          data-no-drag
                          className={cn(
                            'relative cursor-pointer group',
                            isCurrent ? 'lyrics-fx-hero-line py-2' : 'lyrics-fx-idle-line px-0 py-1'
                          )}
                          style={{
                            fontSize: isCurrent ? heroSize : idleSize,
                            ...(isCurrent ? {} : opacity < 1 ? { opacity } : {}),
                          }}
                        >
                          {isCurrent ? (
                            <div className="relative">
                              <span
                                aria-hidden="true"
                                className="lg-current-halo"
                                style={{
                                  background: `radial-gradient(ellipse at center, ${immersiveAccentGlow}, transparent 72%)`,
                                }}
                              />
                              <span className="lg-hero-label relative mb-3 inline-flex items-center gap-2.5 rounded-full px-3 py-1.5 text-[10px] font-black tracking-[0.24em] text-white/75">
                                <span
                                  aria-hidden="true"
                                  className="h-2 w-2 flex-shrink-0 rounded-full border border-white/50"
                                  style={{
                                    backgroundColor: immersiveAccent,
                                    boxShadow: `0 0 12px ${immersiveAccentGlow}, inset 0 1px 1px rgba(255,255,255,0.8)`,
                                  }}
                                />
                                <span style={{ color: immersiveAccentText }}>NOW SINGING</span>
                                <span aria-hidden="true" className="text-white/30">
                                  /
                                </span>
                                <span className="tabular-nums tracking-[0.14em] text-white/60">
                                  {lineNo} — {totalNo}
                                </span>
                              </span>
                              <span className="lyrics-fx-hero relative block max-w-full whitespace-pre-wrap break-words font-black leading-[1.05] tracking-[-0.035em]">
                                <span
                                  aria-hidden="true"
                                  className="lyrics-fx-ghost lyrics-fx-ghost-a absolute inset-0 whitespace-pre-wrap break-words"
                                >
                                  {line.text}
                                </span>
                                <span
                                  aria-hidden="true"
                                  className="lyrics-fx-ghost lyrics-fx-ghost-b absolute inset-0 whitespace-pre-wrap break-words"
                                >
                                  {line.text}
                                </span>
                                <span className="lyrics-fx-main relative z-10 whitespace-pre-wrap break-words">
                                  {line.text}
                                </span>{' '}
                              </span>
                              <span
                                aria-hidden="true"
                                className="lg-glass relative mt-4 flex h-2.5 w-full max-w-[320px] items-stretch gap-1.5 rounded-full p-0.5"
                              >
                                <span
                                  className="lg-underline-seg w-14 flex-shrink-0"
                                  style={{
                                    backgroundColor: immersiveAccent,
                                    boxShadow: `0 0 14px ${immersiveAccentGlow}`,
                                  }}
                                />
                                <span className="lg-underline-seg w-4 flex-shrink-0 bg-white/85" />
                                <span className="lg-underline-seg min-w-0 flex-1 bg-white/15" />
                              </span>
                            </div>
                          ) : (
                            <span className="flex items-start gap-3">
                              <span
                                aria-hidden="true"
                                className={cn(
                                  'lg-index-pill mt-[0.05em] flex-shrink-0',
                                  isPast ? 'text-white/48' : 'text-white/72'
                                )}
                              >
                                {lineNo}
                              </span>
                              <span
                                className={cn(
                                  'inline-block min-w-0 max-w-full whitespace-pre-wrap break-words font-medium leading-[1.5] transition-colors duration-300',
                                  isPast
                                    ? 'text-white/44 group-hover:text-white/76'
                                    : 'text-white/78 group-hover:text-white/96'
                                )}
                              >
                                {line.text}
                              </span>
                            </span>
                          )}
                        </div>
                      )
                    }

                    // 样式4：狂野平面。当前句按 1–3 行折叠并占满舞台；上下文只留极少行且非常小
                    if (wildStyle) {
                      const idleSize = Math.max(11, Math.round(lyricFontSize * 0.5))
                      const wildVariant = WILD_HERO_VARIANTS[index % WILD_HERO_VARIANTS.length]
                      const heroLayout = isCurrent
                        ? computeStyle4HeroLayout(
                            line.text,
                            style2Viewport.width,
                            style2Viewport.height
                          )
                        : null
                      const heroSize = heroLayout?.fontSize ?? idleSize

                      return (
                        <div
                          key={`${line.time}-${index}`}
                          data-time={line.time}
                          data-line-index={index}
                          data-playing={isCurrent ? isPlaying : undefined}
                          data-hero-variant={isCurrent ? wildVariant.key : undefined}
                          ref={isCurrent ? currentLineRef : null}
                          onClick={handleLyricClick}
                          data-no-drag
                          className={cn(
                            'relative cursor-pointer group',
                            isCurrent
                              ? 'lyrics-wild-hero-line pb-10 pt-2'
                              : lineIndex >= 0 && index === lineIndex + 1
                                ? 'px-0 pb-1.5 pt-7'
                                : 'px-0 py-1'
                          )}
                          style={{
                            fontSize: heroSize,
                            ...(isCurrent ? {} : opacity < 1 ? { opacity } : {}),
                          }}
                        >
                          {isCurrent ? (
                            <div className="relative flex w-full justify-center">
                              <span
                                className="lyrics-wild-hero relative inline-block max-w-full whitespace-pre-wrap break-normal text-center"
                                style={
                                  {
                                    '--hero-font': wildVariant.font,
                                    '--hero-rotate': `${wildVariant.rotate}deg`,
                                    // 双重约束：既按行数控制宽度，也绝不超过视口两侧留白，避免旋转后右侧出界
                                    maxWidth: heroLayout
                                      ? `min(${heroLayout.maxWidthEm}em, calc(100vw - 9rem))`
                                      : undefined,
                                  } as React.CSSProperties
                                }
                              >
                                <span className="lyrics-wild-hero-main relative z-10 block whitespace-pre-wrap break-normal">
                                  {tokenizeWildHeroText(line.text).map((token, tokenIndex) => {
                                    if (token.kind === 'space') {
                                      return (
                                        <span key={tokenIndex} className="whitespace-normal">
                                          {token.text}
                                        </span>
                                      )
                                    }
                                    if (token.kind === 'word') {
                                      return (
                                        <span
                                          key={tokenIndex}
                                          className="inline-block whitespace-nowrap align-baseline"
                                        >
                                          {Array.from(token.text).map((ch, offset) => (
                                            <span
                                              key={offset}
                                              className="inline-block"
                                              style={{
                                                fontSize: `${getWildCharScale(ch, token.start + offset, index)}em`,
                                              }}
                                            >
                                              {ch}
                                            </span>
                                          ))}
                                        </span>
                                      )
                                    }
                                    return (
                                      <span
                                        key={tokenIndex}
                                        className="inline-block"
                                        style={{
                                          fontSize: `${getWildCharScale(token.text, token.start, index)}em`,
                                        }}
                                      >
                                        {token.text}
                                      </span>
                                    )
                                  })}
                                </span>
                              </span>
                            </div>
                          ) : (
                            <span
                              className={cn(
                                'inline-block max-w-full whitespace-pre-wrap break-normal font-normal leading-none tracking-[-0.02em] transition-colors duration-300',
                                isPast
                                  ? 'text-white/42 group-hover:text-white/72'
                                  : 'text-white/56 group-hover:text-white/88'
                              )}
                            >
                              {line.text}
                            </span>
                          )}
                        </div>
                      )
                    }

                    // 样式2：全屏平面歌词。当前句按字数与可用空间自适应超大字号 + 逐字大小微扰；
                    // 其余显示前 3 句 + 后 5 句，弱化颜色突出当前句，并给当前句下方留出呼吸间距
                    if (variant === 'windows') {
                      const idleSize = Math.max(14, Math.round(lyricFontSize * 0.72))
                      const flatVariant = FLAT_HERO_VARIANTS[index % FLAT_HERO_VARIANTS.length]
                      const heroSize = isCurrent
                        ? computeStyle2HeroFontSize(
                            line.text,
                            style2Viewport.width,
                            style2Viewport.height
                          )
                        : idleSize

                      return (
                        <div
                          key={`${line.time}-${index}`}
                          data-time={line.time}
                          data-line-index={index}
                          data-playing={isCurrent ? isPlaying : undefined}
                          data-hero-variant={isCurrent ? flatVariant.key : undefined}
                          ref={isCurrent ? currentLineRef : null}
                          onClick={handleLyricClick}
                          data-no-drag
                          className={cn(
                            'relative cursor-pointer group',
                            isCurrent ? 'lyrics-style2-hero-line pt-2 pb-7' : 'px-0 py-2'
                          )}
                          style={{
                            fontSize: heroSize,
                            ...(isCurrent ? {} : opacity < 1 ? { opacity } : {}),
                          }}
                        >
                          {isCurrent ? (
                            <div className="relative flex w-full justify-center">
                              <span
                                className="lyrics-style2-hero relative inline-block max-w-full whitespace-pre-wrap break-words text-center"
                                style={
                                  {
                                    '--hero-font': flatVariant.font,
                                    '--hero-rotate': `${flatVariant.rotate}deg`,
                                    '--hero-y': '0px',
                                  } as React.CSSProperties
                                }
                              >
                                <span aria-hidden="true" className="lyrics-style2-hero-backdrop" />
                                {(() => {
                                  // 回声层必须套用与主句完全相同的逐字字号，否则未缩小的回声会换行成第二行大描边
                                  const chars = Array.from(line.text).map((ch, charIndex) =>
                                    /\s/.test(ch) ? (
                                      ch
                                    ) : (
                                      <span
                                        key={charIndex}
                                        className="inline-block"
                                        style={{
                                          fontSize: `${getHeroCharScale(ch, charIndex, index)}em`,
                                        }}
                                      >
                                        {ch}
                                      </span>
                                    )
                                  )
                                  return (
                                    <>
                                      <span
                                        aria-hidden="true"
                                        className="lyrics-style2-hero-echo absolute inset-0 whitespace-pre-wrap break-words"
                                      >
                                        {chars}
                                      </span>
                                      <span className="lyrics-style2-hero-main relative z-10 block whitespace-pre-wrap break-words">
                                        {chars}
                                      </span>
                                    </>
                                  )
                                })()}
                              </span>
                            </div>
                          ) : (
                            <span
                              className={cn(
                                'inline-block max-w-full whitespace-pre-wrap break-words font-medium leading-[1.45] transition-colors duration-300',
                                isPast
                                  ? 'text-white/44 group-hover:text-white/74'
                                  : 'text-white/58 group-hover:text-white/86'
                              )}
                            >
                              {line.text}
                            </span>
                          )}
                        </div>
                      )
                    }

                    // C1 修复：motion.div 改 div + CSS transition，避免长歌词每个 motion 注册订阅
                    // H14 修复：移除 filter: blur，仅保留 opacity 渐变，减少 GPU 合成层
                    return (
                      <div
                        key={`${line.time}-${index}`}
                        data-time={line.time}
                        data-line-index={index}
                        ref={isCurrent ? currentLineRef : null}
                        onClick={handleLyricClick}
                        data-no-drag
                        className={cn(
                          'relative mb-1 py-1.5 cursor-pointer group',
                          // 沉浸模式左右留出内边距，当前胶囊 scale 放大后边框不会被视口裁掉
                          immersive ? 'px-7' : 'px-2'
                        )}
                        style={{
                          fontSize: Math.round(
                            lyricFontSize *
                              (isCurrent
                                ? immersive
                                  ? CURRENT_LINE_SCALE
                                  : NORMAL_CURRENT_LINE_SCALE
                                : 1) *
                              (immersive ? 1.14 : 1)
                          ),
                          ...(opacity < 1 ? { opacity } : {}),
                        }}
                      >
                        {/* 高亮胶囊贴合歌词文字宽度，而不是整行铺满；文字太长时仍会自动换行 */}
                        <span
                          className={cn(
                            'relative inline-block max-w-full whitespace-pre-wrap break-words',
                            immersive
                              ? 'rounded-[24px] px-6 py-3 leading-[1.42]'
                              : 'rounded-[26px] px-6 py-3',
                            // 沉浸模式的颜色由 useSmoothedColor 逐帧插值，CSS 只负责文字与缩放，避免颜色二次滞后
                            immersive
                              ? 'transition-[color,transform] duration-500 ease-[cubic-bezier(0.2,0,0,1)]'
                              : 'transition-[color,transform,background-color] duration-300 ease-[cubic-bezier(0.2,0,0,1)]',
                            immersive
                              ? isCurrent
                                ? 'lg-lyric-capsule text-white font-semibold border scale-[1.06]'
                                : isPast
                                  ? 'text-white/[0.42] group-hover:text-white/68 border border-transparent group-hover:border-white/[0.05]'
                                  : 'text-white/[0.7] group-hover:text-white/94 group-hover:bg-white/[0.045] border border-transparent'
                              : isCurrent
                                ? 'text-white font-medium scale-105'
                                : isPast
                                  ? 'text-zinc-600 group-hover:text-zinc-400'
                                  : 'text-zinc-500 group-hover:text-zinc-300 group-hover:bg-white/[0.04]'
                          )}
                          style={
                            immersive && isCurrent
                              ? {
                                  backgroundColor: colord(immersiveAccent)
                                    .alpha(0.16)
                                    .toRgbString(),
                                  backgroundImage: `radial-gradient(120% 150% at 8% 0%, rgba(255,255,255,0.3) 0%, rgba(255,255,255,0.06) 34%, transparent 58%), linear-gradient(135deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.055) 42%, rgba(255,255,255,0.1) 100%)`,
                                  borderColor: 'rgba(255,255,255,0.34)',
                                  boxShadow: `0 24px 54px -28px rgba(0,0,0,0.72), 0 0 50px -14px ${immersiveAccentGlow}, inset 0 1.5px 0 rgba(255,255,255,0.6), inset 0 -1px 0 rgba(255,255,255,0.14)`,
                                  textShadow: `0 2px 20px rgba(0,0,0,0.3), 0 0 30px ${immersiveAccentGlow}`,
                                }
                              : undefined
                          }
                        >
                          <span className="relative z-10">{line.text}</span>
                        </span>
                      </div>
                    )
                  })
                })()}
              </div>
            )}
          </div>

          {/* 用户手动滚动时显示"回到当前播放"浮动按钮 */}
          <AnimatePresence>
            {isUserScrolling && (
              <motion.button
                type="button"
                data-no-drag
                initial={{ opacity: 0, y: 14, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: 10,
                  scale: 0.96,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.96 }}
                transition={{ duration: 0.34, ease: GRAVITY_EASE }}
                onClick={handleResumeFollow}
                className={cn(
                  // 不要加 m3-state：它的 position: relative 在样式表后部会覆盖 Tailwind 的 absolute，
                  // 导致按钮掉回文档流、在歌词视口下方被 overflow-hidden 裁掉半截
                  'absolute z-30 flex items-center gap-1.5 whitespace-nowrap px-4 h-9 text-xs font-semibold rounded-full cursor-pointer hover:brightness-110 active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70',
                  fxStyle
                    ? 'right-6 bottom-12 lg-glass'
                    : winStyle
                      ? 'right-6 bottom-12 border border-white/15 bg-black/25'
                      : 'shadow-[0_12px_28px_-12px_rgba(0,0,0,0.75)]',
                  // 右下角有字号控制组（z-20）；经典版浮动按钮抬到控制组上方并提高层级。
                  immersive ? (winStyle ? '' : 'right-8 bottom-28') : 'right-28 bottom-6'
                )}
                style={{
                  backgroundColor: immersive ? immersiveAccent : primaryColor,
                  color: getOnPrimary(immersive ? immersiveAccent : primaryColor),
                }}
              >
                <ChevronDown size={14} />
                回到当前播放
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </div>
    )
  }

  // 歌词字号右键浮层：挂到 body，fixed 定位不受歌词页 overflow-hidden 裁切
  const fontMenuPortal = fontMenu
    ? createPortal(
        <div
          ref={fontMenuRef}
          role="dialog"
          aria-label="歌词字号与偏移调整"
          data-no-drag
          className={cn(
            'theme-overlay lyrics-font-menu fixed z-[130] w-52 p-2 rounded-[16px] select-none animate-menu-in',
            'border border-[color:var(--hairline)]',
            'shadow-[0_16px_40px_-20px_rgba(0,0,0,0.72)]'
          )}
          style={{
            left: fontMenu.x,
            top: fontMenu.y,
            ...immersiveVars,
            // 平面主题保持底边栏同源不透明表面；渐变 / 模糊 / 玻璃主题由主题表面变量接管
            ...(useFlatFontMenuBg ? { backgroundColor: playerBarSurface } : {}),
          }}
          onContextMenu={(e) => e.preventDefault()}
        >
          {isImmersive ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setFontMenu(null)
                  handleExitImmersive()
                }}
                className="m3-state gravity-press-soft flex h-8 w-full items-center gap-2 rounded-[10px] bg-white/[0.10] px-2.5 text-left text-[12px] font-semibold text-white hover:bg-white/[0.18]"
              >
                <Minimize2 size={13} />
                返回主界面
              </button>
              <div className="mt-1.5 px-1">
                <span className="text-[11px] font-medium text-white/65">
                  切换歌词样式（开发中）
                </span>
                <div
                  role="group"
                  aria-label="切换歌词样式"
                  className="mt-1.5 flex items-center gap-1.5"
                >
                  {IMMERSIVE_STYLE_OPTIONS.map((option) => {
                    const active = immersiveStyle === option.value
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        aria-label={`切换歌词样式 ${option.label}`}
                        title={`切换歌词样式 ${option.label}`}
                        onClick={() => changeImmersiveStyle(option.value)}
                        className={cn(
                          'm3-state gravity-press-soft flex h-7 w-7 items-center justify-center whitespace-nowrap rounded-full p-0 text-[11px] font-semibold transition-colors duration-150',
                          active
                            ? 'text-white'
                            : 'bg-white/[0.06] text-white/68 hover:bg-white/[0.12] hover:text-white'
                        )}
                        style={
                          active
                            ? {
                                backgroundColor: immersivePlayBg,
                                color: getOnPrimary(immersivePlayBg),
                              }
                            : undefined
                        }
                      >
                        {option.label}
                      </button>
                    )
                  })}
                </div>
              </div>
              <div className="my-1.5 h-px bg-white/10" />
            </>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={handleEnterImmersive}
                className="m3-state gravity-press-soft flex h-8 w-full items-center gap-2 rounded-[10px] bg-white/[0.10] px-2.5 text-left text-[12px] font-semibold text-white hover:bg-white/[0.18]"
              >
                <Maximize2 size={13} />
                进入全屏歌词
              </button>
              <div className="my-1.5 h-px bg-white/10" />
            </>
          )}
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-white/78">歌词字号</span>
            <div className="flex flex-shrink-0 items-center gap-1.5">
              <span className="w-7 text-right text-[11px] text-white/60 tabular-nums">
                {lyricFontSize}px
              </span>
              <button
                type="button"
                onClick={() => changeLyricFontSize(DEFAULT_LYRIC_FONT_SIZE)}
                className="hit-expand-y [--hit-expand:8px] m3-state gravity-press-soft inline-flex h-5 w-[38px] items-center justify-end rounded-full px-0 text-right text-[10px] leading-none text-white/60 hover:bg-white/[0.10] hover:text-white"
              >
                重置
              </button>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => changeLyricFontSize(lyricFontSize - 2)}
              disabled={lyricFontSize <= MIN_LYRIC_FONT_SIZE}
              className="hit-expand [--hit-expand:3px] m3-state gravity-press flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-white/[0.10] text-white/80 hover:bg-white/[0.18] hover:text-white disabled:pointer-events-none disabled:opacity-30"
              aria-label="减小歌词字号"
            >
              <Minus size={13} />
            </button>
            <input
              type="range"
              min={MIN_LYRIC_FONT_SIZE}
              max={MAX_LYRIC_FONT_SIZE}
              step={1}
              value={lyricFontSize}
              onChange={(e) => changeLyricFontSize(Number(e.target.value))}
              className="h-1 flex-1 cursor-pointer"
              style={{ accentColor: immersivePlayBg }}
              aria-label="歌词字号"
              aria-valuetext={`${lyricFontSize}px`}
            />
            <button
              type="button"
              onClick={() => changeLyricFontSize(lyricFontSize + 2)}
              disabled={lyricFontSize >= MAX_LYRIC_FONT_SIZE}
              className="hit-expand [--hit-expand:3px] m3-state gravity-press flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-white/[0.10] text-white/80 hover:bg-white/[0.18] hover:text-white disabled:pointer-events-none disabled:opacity-30"
              aria-label="增大歌词字号"
            >
              <Plus size={13} />
            </button>
          </div>

          <div className="my-1.5 h-px bg-white/10" />
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-white/78">歌词偏移</span>
            <span className="w-[38px] text-right text-[11px] text-white/60 tabular-nums">
              {formatLyricOffset(lyricOffsetMs)}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                changeLyricOffsetMs(currentSong?.path, lyricOffsetMs - LYRIC_OFFSET_STEP_MS)
              }
              disabled={lyricOffsetMs <= MIN_LYRIC_OFFSET_MS}
              className="hit-expand-y [--hit-expand:6px] m3-state gravity-press-soft flex h-7 min-w-0 flex-1 items-center justify-center gap-0.5 rounded-full bg-white/[0.10] text-[10.5px] text-white/80 hover:bg-white/[0.18] hover:text-white disabled:pointer-events-none disabled:opacity-30"
              aria-label="歌词提前 0.5 秒"
              title="提前：歌词整体向上移"
            >
              <ChevronUp size={12} />
              0.5s
            </button>
            <button
              type="button"
              onClick={() => changeLyricOffsetMs(currentSong?.path, 0)}
              disabled={lyricOffsetMs === 0}
              aria-label="归零"
              className="hit-expand-y [--hit-expand:6px] m3-state gravity-press-soft h-7 flex-shrink-0 rounded-full bg-white/[0.10] px-2 text-[10.5px] text-white/65 hover:bg-white/[0.18] hover:text-white disabled:pointer-events-none disabled:opacity-30"
            >
              归零
            </button>
            <button
              type="button"
              onClick={() =>
                changeLyricOffsetMs(currentSong?.path, lyricOffsetMs + LYRIC_OFFSET_STEP_MS)
              }
              disabled={lyricOffsetMs >= MAX_LYRIC_OFFSET_MS}
              className="hit-expand-y [--hit-expand:6px] m3-state gravity-press-soft flex h-7 min-w-0 flex-1 items-center justify-center gap-0.5 rounded-full bg-white/[0.10] text-[10.5px] text-white/80 hover:bg-white/[0.18] hover:text-white disabled:pointer-events-none disabled:opacity-30"
              aria-label="歌词延后 0.5 秒"
              title="延后：歌词整体向下移"
            >
              <ChevronDown size={12} />
              0.5s
            </button>
          </div>
        </div>,
        document.body
      )
    : null

  const renderImmersiveActions = (compact = false, flat = false) => {
    if (!currentSong) return null
    const btnClass = cn(
      'm3-state gravity-press flex items-center justify-center rounded-full transition-colors duration-200',
      compact ? 'h-7 w-7' : 'h-8 w-8',
      flat
        ? 'border border-white/15 bg-white/[0.06] hover:bg-white/[0.16]'
        : 'lg-glass relative border border-white/20 hover:bg-white/[0.08]'
    )
    const iconSize = compact ? 13 : 15
    const idleClass = 'text-white/65 hover:text-white'
    return (
      <div className="flex items-center justify-center gap-1.5" data-no-drag>
        <Tooltip label={isLiked ? '取消喜欢' : '添加到喜欢'} side="top">
          <button
            type="button"
            data-no-drag
            onClick={() => {
              // 与底栏一致：传 true 让正在播放的隐藏歌曲在点喜欢时一并取消隐藏
              void toggleLike(currentSong.path, true)
            }}
            aria-label={isLiked ? '取消喜欢' : '添加到喜欢'}
            aria-pressed={isLiked}
            className={cn(btnClass, isLiked ? 'text-white' : idleClass)}
            style={isLiked ? { color: immersiveAccent } : undefined}
          >
            <Heart size={iconSize} fill={isLiked ? 'currentColor' : 'none'} />
          </button>
        </Tooltip>
        <Tooltip label={isHidden ? '取消隐藏' : '隐藏歌曲'} side="top">
          <button
            type="button"
            data-no-drag
            onClick={() => {
              void toggleHidden(currentSong.path)
            }}
            aria-label={isHidden ? '取消隐藏' : '隐藏歌曲'}
            aria-pressed={isHidden}
            className={cn(btnClass, isHidden ? 'text-white' : idleClass)}
          >
            {isHidden ? <EyeOff size={iconSize} /> : <Eye size={iconSize} />}
          </button>
        </Tooltip>
        <Tooltip label="加入歌单" side="top">
          <button
            type="button"
            data-no-drag
            onClick={(e) => {
              openAddToPlaylist([currentSong.path], anchorFromElement(e.currentTarget))
            }}
            aria-label="把当前歌曲加入歌单"
            className={cn(btnClass, idleClass)}
          >
            <ListPlus size={iconSize} />
          </button>
        </Tooltip>
      </div>
    )
  }

  // ---- 沉浸全屏歌词：portal 挂到 body，真正覆盖整个窗口（侧栏 + 底栏） ----
  // 用 portal 而不是留在 main 内，是因为视图入场动画的 transform 会把 fixed 子元素
  // 的定位基准变成 main 区域，无法盖住左侧栏。
  if (isImmersive) {
    // 样式2（平面版）/ 样式3（平面特效）/ 样式4（狂野平面）共用独立沉浸组件
    if (immersiveStyle === 'windows' || immersiveStyle === 'flat-fx' || immersiveStyle === 'wild') {
      const isFx = immersiveStyle === 'flat-fx'
      const isWild = immersiveStyle === 'wild'
      const immersiveProps = {
        palette: flatPalette,
        accent: immersiveAccent,
        styleVars: immersiveVars,
        coverSrc,
        title,
        album,
        albumRaw,
        artist,
        artistNames,
        isPlaying,
        duration: songDuration,
        leaving: immersiveLeaving,
        suppressEnter: suppressImmersiveEnter,
        closing,
        onExit: handleExitImmersive,
        onContextMenu: handleLyricsContextMenu,
        onCoverClick: () => {
          void handleCoverClick()
        },
        onOpenAlbum: handleOpenAlbum,
        onOpenArtist: handleOpenArtist,
        onPrev: () => {
          void playPrev?.()
        },
        onNext: () => {
          void playNext?.()
        },
        onSeek: seek,
        lyricsPane: renderLyricsPane(immersiveStyle),
        controls: renderFontSizeControls(isFx ? 'classic' : isWild ? 'wild' : 'flat'),
        actions: renderImmersiveActions(true, !isFx),
        topControls: renderImmersiveTopControls(
          isFx ? 'glass' : 'flat',
          isFx ? 'lyrics-fx-top-controls' : undefined
        ),
        fontMenuPortal,
      }
      return createPortal(
        isFx ? (
          <LyricsWindowsImmersive variant="fx" {...immersiveProps} />
        ) : isWild ? (
          <LyricsWildImmersive {...immersiveProps} variantKey="a" />
        ) : (
          <LyricsFlatImmersive {...immersiveProps} />
        ),
        document.body
      )
    }

    const coverSize = 'clamp(220px, 37vh, 360px)'
    return createPortal(
      <div
        data-lyrics-mode="immersive"
        data-lyrics-style="classic"
        data-lyrics-playing={isPlaying ? 'true' : 'false'}
        data-drag-region
        data-context-hint
        onContextMenu={handleLyricsContextMenu}
        className={cn(
          'fixed inset-0 z-[90] overflow-hidden select-none',
          !suppressImmersiveEnter &&
            'transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.3,0,0.8,0.15)]',
          immersiveLeaving
            ? 'lyrics-immersive-leave'
            : suppressImmersiveEnter
              ? undefined
              : 'lyrics-immersive-enter',
          closing && 'opacity-0 pointer-events-none'
        )}
        style={immersiveVars}
      >
        {/* 1. 专辑主色底：颜色已由 useSmoothedColor 逐帧插值，这里不再叠 CSS transition 造成二次滞后 */}
        <div className="absolute inset-0" style={{ backgroundColor: bgColor }} />

        {/* 2. 专辑封面放大 + 模糊：静态滤镜一次成像，不参与动画、不逐帧重绘；切歌时新旧封面淡入过渡 */}
        {coverSrc && (
          <CrossfadeImage
            src={`data:image/jpeg;base64,${coverSrc}`}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="lyrics-immersive-bg pointer-events-none absolute inset-[-12%] w-[124%] h-[124%] object-cover"
          />
        )}

        {/* 3. 压暗 + 专辑色氛围光：压暗遮罩保证歌词对比度，柔光让画面更通透 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(72% 84% at 72% 24%, ${immersiveAccentSoft} 0%, transparent 62%), linear-gradient(116deg, rgba(4,8,16,0.56) 0%, rgba(5,9,17,0.18) 42%, rgba(4,8,16,0.48) 100%)`,
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-48 bg-gradient-to-b from-black/40 via-black/8 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-52 bg-gradient-to-t from-black/52 via-black/12 to-transparent"
        />

        {/* 4. 专辑色双层呼吸光晕：左下 + 右上错峰，只动 opacity / transform */}
        <div
          aria-hidden="true"
          className="lyrics-immersive-orb pointer-events-none absolute -left-[10%] bottom-[-22%] w-[52vw] h-[52vw] rounded-full"
          style={{
            background: `radial-gradient(circle, ${immersiveAccentGlow} 0%, transparent 64%)`,
          }}
        />
        <div
          aria-hidden="true"
          className="lyrics-immersive-orb-b pointer-events-none absolute right-[-14%] top-[-24%] w-[46vw] h-[46vw] rounded-full"
          style={{
            background: `radial-gradient(circle, ${immersiveAccentGlow} 0%, transparent 66%)`,
          }}
        />

        {/* 5. 克制的建筑线条 + 胶片颗粒：只保留两道远景圆弧，避免与歌词抢注意力 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-[-16vw] top-[-36vw] h-[76vw] w-[76vw] rounded-full border border-white/[0.05]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-[-6vw] top-[-18vw] h-[44vw] w-[44vw] rounded-full border border-white/[0.035]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-[24vw] -top-[12%] h-[128%] w-px rotate-[20deg] bg-gradient-to-b from-transparent via-white/[0.12] to-transparent"
        />
        <div aria-hidden="true" className="lyrics-grain pointer-events-none absolute inset-0" />

        {/* 4.5 液态玻璃场景：焦散光斑 + 漂移液体球 + 玻璃棱彩带 */}
        <div aria-hidden="true" className="lg-liquid-scene">
          <div
            className="lg-caustic"
            style={{ left: '78%', top: '20%', width: '46vw', height: '46vw' }}
          />
          <div
            className="lg-caustic lg-caustic-b lg-caustic-soft"
            style={{ left: '14%', top: '80%', width: '40vw', height: '40vw' }}
          />
          <div className="lg-ribbon" style={{ top: '56%', left: '-30%' }} />
          <div className="lg-ribbon lg-ribbon-b" style={{ top: '12%', left: '12%' }} />
          <div
            className="lg-blob lg-blob-a"
            style={{
              left: '-9%',
              top: '10%',
              width: '30vw',
              height: '30vw',
              background: `radial-gradient(circle at 32% 26%, rgba(255,255,255,0.2), ${colord(immersiveAccent).alpha(0.2).toRgbString()} 44%, transparent 72%)`,
            }}
          />
          <div
            className="lg-blob lg-blob-b"
            style={{
              right: '-10%',
              bottom: '-12%',
              width: '36vw',
              height: '36vw',
              background: `radial-gradient(circle at 36% 28%, rgba(255,255,255,0.16), ${colord(immersiveAccent).alpha(0.16).toRgbString()} 46%, transparent 73%)`,
            }}
          />
          <div
            className="lg-blob lg-blob-c"
            style={{
              right: '28%',
              top: '16%',
              width: '15vw',
              height: '15vw',
              opacity: 0.4,
              background: `radial-gradient(circle at 34% 28%, rgba(255,255,255,0.26), ${colord(immersiveAccent).alpha(0.16).toRgbString()} 46%, transparent 72%)`,
            }}
          />
          <div className="lg-droplet" style={{ left: '38%', top: '17%', width: 88, height: 88 }} />
          <div
            className="lg-droplet"
            style={{ left: '43%', top: '24%', width: 34, height: 34, animationDelay: '-4s' }}
          />
          <div className="lg-light-streak" style={{ left: '57%' }} />
          <div className="lg-light-streak" style={{ left: '86%', opacity: 0.32 }} />
        </div>

        {/* 顶部左侧：玻璃胶囊模式标识 */}
        <div className="lyrics-classic-badge pointer-events-none absolute left-[5vw] z-20 flex items-center gap-3 pr-24">
          <div className="lg-glass relative flex h-10 min-w-0 items-center gap-3 rounded-full pl-4 pr-4">
            <span
              aria-hidden="true"
              className="relative flex h-2 w-2 flex-shrink-0 items-center justify-center"
            >
              <span
                className="lyrics-top-dot-pulse lg-live-dot absolute inset-[-4px] rounded-full"
                style={{ backgroundColor: immersiveAccentSoft }}
              />
              <span
                className="relative h-2 w-2 rounded-full"
                style={{
                  backgroundColor: immersiveAccent,
                  boxShadow: `0 0 12px ${immersiveAccent}`,
                }}
              />
            </span>
            <span className="whitespace-nowrap text-[10px] font-semibold tracking-[0.26em] text-white/72">
              LIQUID LYRICS
            </span>
            <span aria-hidden="true" className="h-3.5 w-px flex-shrink-0 bg-white/15" />
            <span className="max-w-[28vw] truncate text-xs font-medium text-white/75">{title}</span>
          </div>
        </div>

        {/* 主体：左侧专辑封面舞台 + 玻璃信息卡，右侧玻璃歌词卡 */}
        <div className="relative z-10 flex h-full items-center gap-[4vw] pb-20 pl-[5vw] pr-[max(5.5vw,88px)] pt-16">
          <div className="flex w-[34%] max-w-[460px] flex-shrink-0 flex-col items-center justify-center gap-5">
            <div className="relative flex-shrink-0" style={{ width: coverSize, height: coverSize }}>
              {/* 封面背后的专辑色光晕 */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-[-28%] rounded-full"
                style={{
                  background: `radial-gradient(circle, ${immersiveAccentGlow} 0%, transparent 62%)`,
                  opacity: 0.66,
                }}
              />

              {/* 单层错位玻璃方片：给封面一个克制的"陈列底座"层次 */}
              <div
                aria-hidden="true"
                className="lyrics-cover-slab lg-glass pointer-events-none"
                style={{
                  transform: 'translate(-9px, 9px) rotate(-4deg)',
                  backgroundColor: colord(immersiveAccent).alpha(0.06).toRgbString(),
                  backgroundImage:
                    'linear-gradient(140deg, rgba(255,255,255,0.1), rgba(255,255,255,0.015) 52%, rgba(255,255,255,0.05))',
                  borderColor: colord(immersiveAccent).alpha(0.22).toRgbString(),
                }}
              />

              {/* 液态玻璃光学环：静态柔环 + 缓慢旋转的棱彩折射环 */}
              <div aria-hidden="true" className="lg-orbit-soft" />
              <div
                aria-hidden="true"
                className="lg-prism-ring lg-prism-ring-spin pointer-events-none absolute left-1/2 top-1/2 h-[136%] w-[136%] -translate-x-1/2 -translate-y-1/2"
              />
              <div
                aria-hidden="true"
                className="lyrics-immersive-ring pointer-events-none absolute left-[-14%] top-[-14%] h-[128%] w-[128%] rounded-full border border-dashed border-white/[0.16]"
              />

              {/* 黑胶唱片：从封面右侧露出一弯，播放时极慢旋转；暂停时由外层壳向右弹出并停转 */}
              <div
                aria-hidden="true"
                className={cn(
                  'lyrics-vinyl-shell pointer-events-none absolute left-[19.5%] top-[1.5%] h-[97%] w-[97%]',
                  isPaused && 'is-paused'
                )}
              >
                <div
                  className="lyrics-vinyl-disc h-full w-full"
                  style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
                />
              </div>

              <div
                className={cn(
                  'relative z-10 h-full w-full',
                  isPaused ? 'lg-cover-pop-pause' : 'lg-cover-pop-play'
                )}
              >
                <button
                  type="button"
                  onClick={handleCoverClick}
                  data-no-drag
                  aria-label={isPaused ? '播放' : '暂停'}
                  className={cn(
                    'lg-cover-glass group relative h-full w-full rounded-[36px] overflow-hidden bg-white/[0.06]',
                    'flex items-center justify-center cursor-pointer select-none p-0',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70'
                  )}
                  style={{
                    transform: `scale(${isPaused ? 0.85 : 1}) rotate(${isPaused ? -2.2 : 0}deg)`,
                    transformOrigin: 'center',
                    filter: isPaused
                      ? 'saturate(0.68) brightness(0.8)'
                      : 'saturate(1) brightness(1)',
                    willChange: 'transform, filter',
                    boxShadow: isPaused
                      ? 'inset 0 1px 1px rgba(255,255,255,0.4), 0 22px 54px -28px rgba(0,0,0,0.58), 0 0 26px -22px rgba(0,0,0,0.3)'
                      : `inset 0 1px 1px rgba(255,255,255,0.52), 0 36px 84px -30px rgba(0,0,0,0.6), 0 0 68px -26px ${immersiveAccentGlow}`,
                    transition:
                      'transform 640ms cubic-bezier(0.22, 1.6, 0.36, 1), box-shadow 560ms cubic-bezier(0.22, 1, 0.36, 1), filter 460ms cubic-bezier(0.25, 1, 0.3, 1)',
                  }}
                >
                  {coverSrc ? (
                    <CrossfadeImage
                      src={`data:image/jpeg;base64,${coverSrc}`}
                      alt={title}
                      className="absolute inset-0 h-full w-full object-cover"
                      draggable={false}
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <svg
                        className="w-20 h-20 text-white/20"
                        fill="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                      </svg>
                    </div>
                  )}
                  {/* 玻璃白高光 + 缓慢扫过的细光带（transform / opacity） */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-[34px] bg-[linear-gradient(140deg,rgba(255,255,255,0.24),rgba(255,255,255,0.03)_36%,transparent_58%,rgba(255,255,255,0.06)_100%)]"
                  />
                  <span
                    aria-hidden="true"
                    className="lg-cover-sheen pointer-events-none absolute -inset-y-12 left-[-45%] w-[36%] bg-white/[0.2]"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-[36px] shadow-[inset_0_1px_0_rgba(255,255,255,0.55),inset_0_0_0_1px_rgba(255,255,255,0.16)]"
                  />
                  {/* 悬停 / 键盘聚焦时浮出播放/暂停图标 */}
                  <span
                    aria-hidden="true"
                    className={cn(
                      'pointer-events-none absolute inset-0 flex items-center justify-center',
                      'bg-black/25 opacity-0 transition-opacity duration-300 ease-out',
                      'group-hover:opacity-100 group-focus-visible:opacity-100'
                    )}
                  >
                    <span className="flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white shadow-lg backdrop-blur-md">
                      {isPaused ? (
                        <Play size={24} fill="currentColor" className="ml-0.5" />
                      ) : (
                        <Pause size={24} />
                      )}
                    </span>
                  </span>
                </button>
              </div>
            </div>

            {/* 歌曲信息液态玻璃卡（歌手 / 专辑可点击跳转对应详情） */}
            <div
              className="lyrics-track-card lg-glass relative w-full max-w-[420px] overflow-hidden rounded-[30px] px-6 pb-4 pt-5 text-center"
              style={{
                backgroundColor: colord(immersiveAccent).alpha(0.055).toRgbString(),
                backgroundImage: `radial-gradient(95% 125% at 50% 0%, ${colord(immersiveAccent).alpha(0.12).toRgbString()} 0%, transparent 56%), linear-gradient(180deg, rgba(255,255,255,0.075) 0%, rgba(255,255,255,0.028) 100%)`,
                borderColor: 'rgba(255,255,255,0.18)',
                boxShadow: `inset 0 1px 0 rgba(255,255,255,0.6), inset 0 -1px 0 rgba(255,255,255,0.08), 0 24px 56px -30px rgba(0,0,0,0.48), 0 0 44px -30px ${immersiveAccentGlow}`,
              }}
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/50 to-transparent"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-0 h-[2px] w-24 -translate-x-1/2 rounded-full"
                style={{
                  background: `linear-gradient(90deg, transparent, ${immersiveAccent}, transparent)`,
                  boxShadow: `0 0 16px ${immersiveAccentGlow}`,
                }}
              />
              <h2
                className="truncate text-[clamp(20px,2vw,28px)] font-bold leading-tight tracking-[-0.01em] text-white"
                style={{ textShadow: '0 2px 18px rgba(0,0,0,0.35)' }}
              >
                {title}
              </h2>
              <div className="mt-2 flex min-w-0 flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-[13.5px] text-white/72">
                {artistNames.length > 0 ? (
                  artistNames.map((name, index) => (
                    <span
                      key={`${name}-${index}`}
                      className="inline-flex min-w-0 items-center gap-1"
                    >
                      <button
                        type="button"
                        data-no-drag
                        onClick={handleOpenArtist(name)}
                        aria-label={`查看歌手 ${name}`}
                        title={`查看歌手「${name}」`}
                        className="max-w-[180px] truncate rounded-sm transition-colors duration-200 cursor-pointer hover:text-white hover:underline underline-offset-2 decoration-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                      >
                        {name}
                      </button>
                      {index < artistNames.length - 1 && (
                        <span aria-hidden="true" className="text-white/25">
                          /
                        </span>
                      )}
                    </span>
                  ))
                ) : (
                  <span>{artist}</span>
                )}
              </div>

              <div className="mt-2.5 flex justify-center">
                <span className="lg-glass-soft inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-white/[0.2] bg-white/[0.055] px-3 text-[11px] text-white/65">
                  <span className="flex-shrink-0 tracking-[0.14em] text-white/58">专辑</span>
                  <span aria-hidden="true" className="h-3 w-px flex-shrink-0 bg-white/15" />
                  {albumRaw ? (
                    <button
                      type="button"
                      data-no-drag
                      onClick={handleOpenAlbum}
                      aria-label={`查看专辑 ${album}`}
                      title={`查看专辑「${album}」`}
                      className="max-w-[220px] truncate rounded-sm transition-colors duration-200 cursor-pointer hover:text-white hover:underline underline-offset-2 decoration-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                    >
                      {album}
                    </button>
                  ) : (
                    <span className="truncate">{album}</span>
                  )}
                </span>
              </div>

              <div className="mt-2.5 flex justify-center">{renderImmersiveActions(true)}</div>

              <div className="mt-3.5 flex items-center justify-center gap-2.5 border-t border-white/[0.09] pt-2.5">
                <span aria-hidden="true" className="flex h-3 items-center gap-[3px]">
                  {[0, 1, 2, 3].map((i) => (
                    <span
                      key={i}
                      className={cn(
                        'eq-bar',
                        i === 1 && 'eq-bar-delay-1',
                        i === 2 && 'eq-bar-delay-2'
                      )}
                      style={{
                        height: i === 0 || i === 3 ? 8 : 12,
                        backgroundColor: immersiveAccent,
                        opacity: isPlaying ? 0.95 : 0.35,
                        animationPlayState: isPlaying ? 'running' : 'paused',
                      }}
                    />
                  ))}
                </span>
                <span className="text-[10px] font-semibold tracking-[0.24em] text-white/55">
                  {isPlaying ? 'PLAYING' : 'PAUSED'}
                </span>
                <span aria-hidden="true" className="text-white/20">
                  ·
                </span>
                <span className="text-[10px] tabular-nums tracking-[0.18em] text-white/58">
                  {formatDuration(songDuration)}
                </span>
              </div>
            </div>
          </div>

          <div className="h-[min(68vh,640px)] min-w-0 flex-1">{renderLyricsPane('classic')}</div>
        </div>

        {/* 底部迷你玻璃播放条：小封面 + 切歌 / 播放 + 进度 */}
        <div
          className="absolute bottom-5 left-1/2 z-20 w-[min(740px,54vw)] -translate-x-1/2"
          data-no-drag
        >
          <div
            className="lyrics-immersive-dock lg-glass relative flex h-[60px] items-center gap-3 rounded-full pl-3.5 pr-6"
            style={{ backgroundColor: 'rgba(255,255,255,0.065)' }}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-white/16 to-transparent"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-16 bottom-0 h-px bg-gradient-to-r from-transparent via-white/8 to-transparent"
            />
            <Tooltip label="返回普通歌词页" side="top">
              <button
                type="button"
                data-no-drag
                onClick={handleExitImmersive}
                aria-label="退出全屏歌词，返回普通歌词页"
                className="group relative flex h-9 w-9 flex-shrink-0 items-center justify-center overflow-hidden rounded-[13px] border border-white/40 p-0 transition-[transform,border-color] duration-200 hover:scale-105 hover:border-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 active:scale-95"
              >
                {coverSrc ? (
                  <CrossfadeImage
                    src={`data:image/jpeg;base64,${coverSrc}`}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    className="absolute inset-0 h-full w-full object-cover shadow-[0_6px_16px_rgba(0,0,0,0.4)]"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="flex h-full w-full items-center justify-center bg-white/[0.14]"
                  >
                    <svg className="h-4 w-4 text-white/60" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                    </svg>
                  </span>
                )}
              </button>
            </Tooltip>
            <span aria-hidden="true" className="h-6 w-px flex-shrink-0 bg-white/10" />
            <div className="flex flex-shrink-0 items-center gap-1">
              <Tooltip label="上一首">
                <button
                  type="button"
                  data-no-drag
                  aria-label="上一首"
                  onClick={() => {
                    void playPrev?.()
                  }}
                  className="hit-expand [--hit-expand:2px] flex h-8 w-8 items-center justify-center rounded-full text-white/85 transition-[color,background-color,transform] duration-150 hover:scale-110 hover:bg-white/20 hover:text-white active:scale-[0.86] active:bg-white/25"
                >
                  <SkipBack size={17} />
                </button>
              </Tooltip>
              <Tooltip label={isPlaying ? '暂停' : '播放'}>
                <button
                  type="button"
                  data-no-drag
                  aria-label={isPlaying ? '暂停播放' : '继续播放'}
                  onClick={() => {
                    void handleCoverClick()
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-white/35 transition-[transform,filter,box-shadow] duration-150 hover:scale-110 hover:brightness-110 active:scale-[0.88] active:brightness-95"
                  style={{
                    backgroundColor: immersivePlayBg,
                    backgroundImage:
                      'linear-gradient(180deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.04) 44%, rgba(255,255,255,0) 100%)',
                    color: getOnPrimary(immersivePlayBg),
                    boxShadow: `inset 0 1.5px 0 rgba(255,255,255,0.4), 0 0 24px -4px ${immersiveAccentGlow}, 0 10px 24px -8px rgba(0,0,0,0.5)`,
                  }}
                >
                  {isPlaying ? (
                    <Pause size={17} strokeWidth={2.4} />
                  ) : (
                    <Play size={17} strokeWidth={2.4} className="ml-0.5" />
                  )}
                </button>
              </Tooltip>
              <Tooltip label="下一首">
                <button
                  type="button"
                  data-no-drag
                  aria-label="下一首"
                  onClick={() => {
                    void playNext?.()
                  }}
                  className="hit-expand [--hit-expand:2px] flex h-8 w-8 items-center justify-center rounded-full text-white/85 transition-[color,background-color,transform] duration-150 hover:scale-110 hover:bg-white/20 hover:text-white active:scale-[0.86] active:bg-white/25"
                >
                  <SkipForward size={17} />
                </button>
              </Tooltip>
            </div>
            <div className="lyrics-dock-progress min-w-0 flex-1">
              <ProgressBar duration={songDuration} onSeek={seek} accentColor={immersivePlayBg} />
            </div>
          </div>
        </div>

        {/* 右下角：风格切换（原版 / Win 版）+ 字号减 / 加；矮窗口时由 CSS 挪到左下角避让歌词卡 */}
        <div className="lyrics-classic-controls absolute bottom-6 right-[4.5vw] z-20" data-no-drag>
          {renderFontSizeControls('classic')}
        </div>

        {/* 右上角：所有样式共用的固定退出按钮；歌词样式统一在右键菜单切换 */}
        {renderImmersiveTopControls('glass')}

        {fontMenuPortal}
      </div>,
      document.body
    )
  }

  return (
    // 歌词页整页可拖：关闭按钮 / 封面等交互元素会被 useDragRegion 自动排除，
    // 可滚动的歌词区也会被跳过，其余空白处按下即可拖窗口
    <div
      className={rootClassName}
      data-drag-region
      data-lyrics-mode="normal"
      data-context-hint
      onContextMenu={handleLyricsContextMenu}
      data-no-drag={undefined}
    >
      {/* 背景色已由 useSmoothedColor 平滑插值，避免再叠加 CSS transition 造成滞后；
          渐变 / 封面模糊档位下让整屏背景穿透，仅叠一层轻量专辑色保证可读性 */}
      <div
        className="absolute inset-0"
        data-lyrics-background={usesThemeBackground ? 'theme' : 'solid'}
        style={{
          backgroundColor: usesThemeBackground
            ? `color-mix(in srgb, ${bgColor} ${backgroundKind === 'gradient' ? 26 : 42}%, transparent)`
            : (buildPlaneBackgroundColor(immersiveAccent, bgColor, backgroundMode) ?? bgColor),
          backgroundImage:
            !usesThemeBackground && backgroundMode === 'plane-2'
              ? PLANE2_TOP_RIGHT_SHADE
              : undefined,
        }}
      />

      {/* 内容层 */}
      <div className="relative h-full w-full flex">
        {/* 右上角：全屏歌词（关闭歌词不再单独放 X，点侧栏其它界面即可切走） */}
        <div
          className="lyrics-normal-top-controls absolute top-8 right-8 z-30 flex items-center gap-0.5"
          data-no-drag
        >
          <Tooltip label="全屏歌词" side="bottom" align="right">
            <motion.button
              whileHover={{ scale: 1.08 }}
              whileTap={{ scale: 0.92 }}
              onClick={handleEnterImmersive}
              data-no-drag
              className="m3-state p-2.5 rounded-full text-zinc-400 hover:text-white"
              aria-label="全屏歌词"
            >
              <Maximize2 size={20} />
            </motion.button>
          </Tooltip>
        </div>

        {/* 左侧专辑区域 */}
        <div className="w-[37%] min-w-[344px] flex-shrink-0 h-full flex flex-col items-center justify-center pl-10 pr-5 z-10">
          <div className="flex flex-col items-center gap-4">
            {/* 大封面：点击切换播放 / 暂停。
                必须是真正的 <button> 并标 data-no-drag：歌词页整页是窗口拖动区，
                useDragRegion 只会放过 button 等交互元素；此前用 div 时 mousedown 被当成拖窗口，
                点击切换经常不生效。
                动画改成纯 CSS transition 的 transform: scale（不再用 framer-motion + .m3-state，
                后者的 transition: transform 会和 JS 逐帧写 transform 打架导致卡顿） */}
            <button
              type="button"
              onClick={handleCoverClick}
              data-no-drag
              aria-label={isPaused ? '播放' : '暂停'}
              className={cn(
                'group relative rounded-[24px] overflow-hidden bg-white/5 border border-white/10',
                'flex items-center justify-center cursor-pointer select-none p-0',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70'
              )}
              style={{
                width: 280,
                height: 280,
                transform: `scale(${isPaused ? 200 / 280 : 1})`,
                transformOrigin: 'center',
                willChange: 'transform',
                boxShadow: isPaused
                  ? '0 16px 44px -24px rgba(0,0,0,0.85)'
                  : '0 24px 60px -24px rgba(0,0,0,0.8)',
                transition:
                  'transform 520ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 520ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              {coverSrc ? (
                <CrossfadeImage
                  src={`data:image/jpeg;base64,${coverSrc}`}
                  alt={title}
                  className="absolute inset-0 h-full w-full object-cover"
                  draggable={false}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <svg className="w-20 h-20 text-zinc-700" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                  </svg>
                </div>
              )}
              {/* 悬停 / 键盘聚焦时浮出播放/暂停图标，提示封面可点击 */}
              <span
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute inset-0 flex items-center justify-center',
                  'bg-black/25 opacity-0 transition-opacity duration-300 ease-out',
                  'group-hover:opacity-100 group-focus-visible:opacity-100'
                )}
              >
                <span className="w-12 h-12 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center text-white shadow-lg">
                  {isPaused ? (
                    <Play size={22} fill="currentColor" className="ml-0.5" />
                  ) : (
                    <Pause size={22} />
                  )}
                </span>
              </span>
            </button>

            {/* 歌曲信息（歌手 / 专辑可点击跳转对应详情） */}
            <div className="text-center" style={{ width: '300px' }}>
              <h2 className="text-xl font-bold text-white mb-2 truncate">{title}</h2>
              <p className="text-sm text-zinc-500 mb-1 flex items-center justify-center gap-1 min-w-0">
                <span className="flex-shrink-0">专辑：</span>
                {albumRaw ? (
                  <button
                    type="button"
                    data-no-drag
                    onClick={handleOpenAlbum}
                    aria-label={`查看专辑 ${album}`}
                    title={`查看专辑「${album}」`}
                    className="truncate hover:text-white hover:underline underline-offset-2 decoration-white/40 transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-sm"
                  >
                    {album}
                  </button>
                ) : (
                  <span className="truncate">{album}</span>
                )}
              </p>
              <div className="text-sm text-zinc-500 flex items-start justify-center gap-1 min-w-0">
                <span className="flex-shrink-0">歌手：</span>
                <span className="flex flex-wrap justify-center gap-x-1 gap-y-0.5 min-w-0">
                  {artistNames.length > 0 ? (
                    artistNames.map((name, index) => (
                      <span
                        key={`${name}-${index}`}
                        className="inline-flex items-center gap-1 min-w-0"
                      >
                        <button
                          type="button"
                          data-no-drag
                          onClick={handleOpenArtist(name)}
                          aria-label={`查看歌手 ${name}`}
                          title={`查看歌手「${name}」`}
                          className="max-w-[160px] truncate hover:text-white hover:underline underline-offset-2 decoration-white/40 transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-sm"
                        >
                          {name}
                        </button>
                        {index < artistNames.length - 1 && (
                          <span aria-hidden="true" className="text-zinc-600">
                            /
                          </span>
                        )}
                      </span>
                    ))
                  ) : (
                    <span className="truncate">{artist}</span>
                  )}
                </span>
              </div>
              {/* 暂停指示条：常驻占位（不撑动上方布局），用 opacity + scaleX 平滑显隐 */}
              <div
                aria-hidden="true"
                className="mt-4 w-12 h-0.5 mx-auto rounded-full transition-[opacity,transform] duration-300 ease-out"
                style={{
                  backgroundColor: primaryColor,
                  opacity: isPaused ? 1 : 0,
                  transform: isPaused ? 'scaleX(1)' : 'scaleX(0.2)',
                }}
              />
            </div>
          </div>
        </div>

        {/* 右侧歌词区域（右键可调节歌词字号） */}
        {renderLyricsPane('normal')}

        {/* 右下角：简洁的字号减 / 加 */}
        <div className="absolute bottom-6 right-5 z-30">{renderFontSizeControls('normal')}</div>
      </div>

      {fontMenuPortal}
    </div>
  )
}
