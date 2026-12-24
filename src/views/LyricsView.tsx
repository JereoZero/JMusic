import { Minus, Plus, Minimize2, Heart, Eye, EyeOff, ListPlus } from 'lucide-react'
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
import { getMainBackgroundKind } from '../utils/mainBackground'
import { anchorFromElement } from '../utils/anchor'
import { useEntityNavStore } from '../stores/entityNavStore'
import { albumKeyOfSong } from '../utils/albums'
import { artistKeyOfName, parseArtists } from '../utils/artists'
import { ensureReadableAccent } from '../config/themes'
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
import { motion } from 'framer-motion'
import { colord } from 'colord'
import { computeLyricsViewportAnchor } from '../utils/lyricsLayout'
import { DEFAULT_COLOR_TRANSITION_MS } from '../hooks/useSmoothedColor'
import LyricsWindowsImmersive from '../components/player/LyricsWindowsImmersive'
import LyricsFlatImmersive from '../components/player/LyricsFlatImmersive'
import LyricsWildImmersive from '../components/player/LyricsWildImmersive'
import LyricsClassicImmersive from '../components/player/LyricsClassicImmersive'
import LyricsNormalLayout from '../components/player/LyricsNormalLayout'
import LyricsFontMenu from '../components/player/LyricsFontMenu'
import { useLyricsImmersive } from '../hooks/useLyricsImmersive'
import LyricsPane, { type LyricsPaneVariant } from '../components/player/LyricsPane'
import {
  clampLyricFontSize,
  LYRIC_FONT_SIZE_KEY,
  MIN_LYRIC_FONT_SIZE,
  MAX_LYRIC_FONT_SIZE,
  readLyricFontSize,
} from '../utils/lyricsFontSize'
import { buildFlatLyricsPalette } from '../utils/lyricsPalette'
import { calmLyricsAccent, calmLyricsSecondaryAccent } from '../utils/lyricsAccent'
import { type ImmersiveLyricsStyle } from '../utils/lyricsStyle'
import { useLyricOffsetValue } from '../hooks/useLyricOffset'

/** 全屏歌词切歌：旧歌词淡出后延迟多久再换新歌词并淡入（ms） */
const LYRICS_SONG_SWAP_FADE_MS = 240
/** 样式 3 切歌：保留快速响应，但改为柔和的淡出 + 延迟换词 + 慢淡入，避免生硬跳变 */
const FX_SONG_SWAP_FADE_MS = 180
/** 样式 3 场景底色 / 当前句滚动也走短过渡，避免切歌时整屏背景被拉长 */
const FX_COLOR_TRANSITION_MS = 320
const FX_LYRIC_SCROLL_TRANSITION = 'transform 0.42s cubic-bezier(0.22, 1, 0.36, 1)'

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
  const {
    isImmersive,
    immersiveLeaving,
    suppressImmersiveEnter,
    immersiveStyle,
    isImmersiveRef,
    immersiveLeavingRef,
    immersiveStyleRef,
    handleEnterImmersive,
    handleExitImmersive,
    changeImmersiveStyle,
  } = useLyricsImmersive({ agentStyleRequest, setFontMenu })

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
  }, [currentSong?.path, currentSong?.title, lyricsRevision, immersiveStyleRef])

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
    [applyTransform, lineIndex, immersiveStyle, isImmersiveRef]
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
  const handleLyricsContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const MENU_W = 208
      const MENU_H = isImmersiveRef.current ? 364 : 284
      setFontMenu({
        x: Math.max(8, Math.min(e.clientX, window.innerWidth - MENU_W - 8)),
        y: Math.max(8, Math.min(e.clientY, window.innerHeight - MENU_H - 8)),
      })
    },
    [isImmersiveRef]
  )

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
  const renderLyricsPane = (variant: LyricsPaneVariant) => (
    <LyricsPane
      variant={variant}
      lyricsContainerRef={lyricsContainerRef}
      contentRef={contentRef}
      currentLineRef={currentLineRef}
      lineIndex={lineIndex}
      lyricLines={lyricLines}
      lyricsFading={lyricsFading}
      isLoading={isLoading}
      isMouseOverLyrics={isMouseOverLyrics}
      isUserScrolling={isUserScrolling}
      isPlaying={isPlaying}
      lyricFontSize={lyricFontSize}
      style2Viewport={style2Viewport}
      flatPalette={flatPalette}
      immersiveAccent={immersiveAccent}
      immersiveAccentGlow={immersiveAccentGlow}
      immersiveAccentText={immersiveAccentText}
      primaryColor={primaryColor}
      onContextMenu={handleLyricsContextMenu}
      onWheel={handleWheel}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onLyricClick={handleLyricClick}
      onResumeFollow={handleResumeFollow}
    />
  )

  // 歌词字号右键浮层：挂到 body，fixed 定位不受歌词页 overflow-hidden 裁切
  const fontMenuPortal = (
    <LyricsFontMenu
      menu={fontMenu}
      menuRef={fontMenuRef}
      isImmersive={isImmersive}
      immersiveStyle={immersiveStyle}
      styleVars={immersiveVars}
      useFlatBg={useFlatFontMenuBg}
      playerBarSurface={playerBarSurface}
      playBg={immersivePlayBg}
      lyricFontSize={lyricFontSize}
      lyricOffsetMs={lyricOffsetMs}
      songPath={currentSong?.path}
      onClose={() => setFontMenu(null)}
      onExitImmersive={handleExitImmersive}
      onEnterImmersive={handleEnterImmersive}
      onChangeStyle={changeImmersiveStyle}
      onChangeFontSize={changeLyricFontSize}
    />
  )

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

    return createPortal(
      <LyricsClassicImmersive
        accent={immersiveAccent}
        accentGlow={immersiveAccentGlow}
        accentSoft={immersiveAccentSoft}
        playBg={immersivePlayBg}
        styleVars={immersiveVars}
        bgColor={bgColor}
        coverSrc={coverSrc}
        title={title}
        album={album}
        albumRaw={albumRaw}
        artist={artist}
        artistNames={artistNames}
        isPlaying={isPlaying}
        isPaused={isPaused}
        duration={songDuration}
        leaving={immersiveLeaving}
        suppressEnter={suppressImmersiveEnter}
        closing={closing}
        onExit={handleExitImmersive}
        onContextMenu={handleLyricsContextMenu}
        onCoverClick={() => {
          void handleCoverClick()
        }}
        onOpenAlbum={handleOpenAlbum}
        onOpenArtist={handleOpenArtist}
        onPrev={() => {
          void playPrev?.()
        }}
        onNext={() => {
          void playNext?.()
        }}
        onSeek={seek}
        lyricsPane={renderLyricsPane('classic')}
        controls={renderFontSizeControls('classic')}
        actions={renderImmersiveActions(true)}
        topControls={renderImmersiveTopControls('glass')}
        fontMenuPortal={fontMenuPortal}
      />,
      document.body
    )
  }

  return (
    <LyricsNormalLayout
      rootClassName={rootClassName}
      bgColor={bgColor}
      usesThemeBackground={usesThemeBackground}
      backgroundKind={backgroundKind}
      backgroundMode={backgroundMode}
      accent={immersiveAccent}
      onContextMenu={handleLyricsContextMenu}
      onEnterImmersive={handleEnterImmersive}
      onCoverClick={() => {
        void handleCoverClick()
      }}
      onOpenAlbum={handleOpenAlbum}
      onOpenArtist={handleOpenArtist}
      isPaused={isPaused}
      coverSrc={coverSrc}
      title={title}
      album={album}
      albumRaw={albumRaw}
      artist={artist}
      artistNames={artistNames}
      primaryColor={primaryColor}
      lyricsPane={renderLyricsPane('normal')}
      fontSizeControls={renderFontSizeControls('normal')}
      fontMenuPortal={fontMenuPortal}
    />
  )
}
