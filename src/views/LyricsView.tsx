import {
  X,
  ChevronDown,
  Play,
  Pause,
  Minus,
  Plus,
  Maximize2,
  Minimize2,
  SkipBack,
  SkipForward,
} from 'lucide-react'
import { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { usePlayerStore } from '../stores/playerStore'
import { useCoverStore } from '../stores/coverStore'
import { useSongCover } from '../hooks/useSongCover'
import { CLOSE_LYRICS_EVENT } from '../hooks'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { useEntityNavStore } from '../stores/entityNavStore'
import { albumKeyOfSong } from '../utils/albums'
import { artistKeyOfName, parseArtists } from '../utils/artists'
import { getOnPrimary } from '../config/themes'
import api from '../api'
import LyricParser from 'lrc-file-parser'
import { createErrorHandler } from '../utils/errorHandler'
import { cn } from '../utils/cn'
import Tooltip from '../components/Tooltip'
import { useOperationLogStore } from '../stores/operationLogStore'
import { motion, AnimatePresence } from 'framer-motion'
import { colord } from 'colord'
import { GRAVITY_EASE, GRAVITY_IN_EASE } from '../utils/motion'
import { formatDuration } from '../utils/format'
import { ProgressBar } from '../components/player'
import LyricsWindowsImmersive from '../components/player/LyricsWindowsImmersive'
import {
  readImmersiveLyricsStyle,
  writeImmersiveLyricsStyle,
  type ImmersiveLyricsStyle,
} from '../utils/lyricsStyle'

/** 歌词字号（非当前行 px）：右键歌词区可调，持久化到 localStorage */
const LYRIC_FONT_SIZE_KEY = 'jlocal:lyrics-font-size'
const DEFAULT_LYRIC_FONT_SIZE = 24
const MIN_LYRIC_FONT_SIZE = 16
const MAX_LYRIC_FONT_SIZE = 40
/** 当前高亮行相对普通行的放大倍率（保持与原先 30/24 的视觉比例一致） */
const CURRENT_LINE_SCALE = 1.25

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
}

interface LyricLine {
  time: number
  text: string
}

export default function LyricsView({ onClose }: LyricsViewProps) {
  const currentSong = usePlayerStore((state) => state.currentSong)
  const isPlaying = usePlayerStore((state) => state.isPlaying)
  const seek = usePlayerStore((state) => state.seek)
  const togglePlay = usePlayerStore((state) => state.togglePlay)
  const duration = usePlayerStore((state) => state.duration)
  const playNext = usePlayerStore((state) => state.playNext)
  const playPrev = usePlayerStore((state) => state.playPrev)
  const navigateEntity = useEntityNavStore((state) => state.navigate)

  const [lyricLines, setLyricLines] = useState<LyricLine[]>([])
  const [lineIndex, setLineIndex] = useState(-1)
  const [isLoading, setIsLoading] = useState(false)
  const [isUserScrolling, setIsUserScrolling] = useState(false)
  const [isMouseOverLyrics, setIsMouseOverLyrics] = useState(false)
  const [lyricFontSize, setLyricFontSize] = useState(readLyricFontSize)
  const [fontMenu, setFontMenu] = useState<{ x: number; y: number } | null>(null)
  // 沉浸全屏歌词：独立内部状态，只影响本视图渲染方式，不改动 App 的侧栏 / 底栏状态
  const [isImmersive, setIsImmersive] = useState(false)
  const [immersiveLeaving, setImmersiveLeaving] = useState(false)
  // 放大歌词界面风格：原版（macOS 玻璃舞台）/ Windows 适配版，默认按平台选择并持久化
  const [immersiveStyle, setImmersiveStyle] =
    useState<ImmersiveLyricsStyle>(readImmersiveLyricsStyle)
  const immersiveTimerRef = useRef<number | null>(null)
  const isImmersiveRef = useRef(false)
  const immersiveLeavingRef = useRef(false)
  isImmersiveRef.current = isImmersive
  immersiveLeavingRef.current = immersiveLeaving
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
  lyricLinesRef.current = lyricLines

  // C8 修复：订阅全局 coverStore，避免独立调用 useSongCover+useAlbumColor
  const coverBase64 = useCoverStore((s) => s.cover)
  const bgColor = useCoverStore((s) => s.colors.lyrics) || '#181818'
  const primaryColor = useThemeStore(selectPrimaryColor)

  // 沉浸模式的强调色从专辑主色提亮得到（无封面 / 灰阶封面时回退主题色），
  // 让线条、光晕、当前歌词高亮都和当前专辑封面联动。
  let immersiveAccent = primaryColor
  try {
    const albumBase = colord(bgColor)
    if (albumBase.isValid() && albumBase.toHsl().s >= 0.06) {
      immersiveAccent = albumBase.lighten(0.28).saturate(0.22).toHex()
    }
  } catch {
    immersiveAccent = primaryColor
  }
  const immersiveAccentSoft = colord(immersiveAccent).alpha(0.14).toRgbString()
  const immersiveAccentGlow = colord(immersiveAccent).alpha(0.36).toRgbString()
  // v2 设计层：专辑色描边 / 当前歌词胶囊底色 / 卡片外发光，统一从 accent 派生
  const immersiveAccentBorder = colord(immersiveAccent).alpha(0.32).toRgbString()
  const immersiveAccentLine = colord(immersiveAccent).alpha(0.22).toRgbString()
  const immersiveVars = {
    '--lyrics-accent': immersiveAccent,
    '--lyrics-accent-soft': immersiveAccentSoft,
    '--lyrics-accent-glow': immersiveAccentGlow,
  } as React.CSSProperties

  // 歌词页封面是 280×280，coverStore 里的 200px 图会被放大而发糊：
  // 单独取 512px 高清档，拿到前先用 200px 顶上（避免空白闪烁）
  const { cover: hdCover } = useSongCover(currentSong?.path, 'xlarge')
  const coverSrc = hdCover ?? coverBase64

  // isPaused 直接派生自 isPlaying，无需独立 state（避免额外渲染）
  const isPaused = !isPlaying

  // ---- 退场：先播完淡出动画再真正卸载 ----
  // 原来点叉 / 点左边缘 / 按 Esc 都是瞬间消失，观感很突兀。
  const [closing, setClosing] = useState(false)
  const closeTimerRef = useRef<number | null>(null)

  const handleClose = useCallback(() => {
    if (closing) return
    setClosing(true)
    closeTimerRef.current = window.setTimeout(onClose, 200)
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
    setIsImmersive(true)
    useOperationLogStore.getState().log('歌词模式', '进入沉浸全屏歌词')
  }, [])

  // 退出沉浸模式：先播 220ms 退场（只有 transform/opacity），再切回正常歌词页
  // 切换放大歌词界面风格：只重渲染对应布局，不动播放状态；选择持久化
  const changeImmersiveStyle = useCallback((style: ImmersiveLyricsStyle) => {
    setFontMenu(null)
    setImmersiveStyle(style)
    writeImmersiveLyricsStyle(style)
    useOperationLogStore
      .getState()
      .log('歌词模式', `切换放大歌词界面：${style === 'windows' ? 'Windows 适配版' : '原版'}`)
  }, [])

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
      }, 220)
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

  // Esc 也走退场动画；capture 阶段先于全局 ESC 热键（清空搜索 / 退出设置）
  // 字号右键菜单开着时，第一次 Esc 只关菜单，不退出歌词页
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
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
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [handleClose, handleExitImmersive])

  // 外部请求关闭（如点击左侧栏空白处）：同样走退场动画，而不是被 App 直接卸载
  useEffect(() => {
    const onRequestClose = () => handleClose()
    window.addEventListener(CLOSE_LYRICS_EVENT, onRequestClose)
    return () => window.removeEventListener(CLOSE_LYRICS_EVENT, onRequestClose)
  }, [handleClose])

  const rootClassName = cn(
    'h-full flex relative overflow-hidden',
    'transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.3,0,0.8,0.15)]',
    closing ? 'opacity-0 scale-[0.985] translate-y-2 pointer-events-none' : 'opacity-100'
  )

  // 外部订阅 currentTime，仅在歌词行变化时触发 React 重渲染（避免 60fps 重渲染）
  useEffect(() => {
    let lastLineIdx = -1

    // 根据 currentTime 计算当前行索引（二分搜索 O(log n)，歌词时间戳已排序）
    const computeLineIndex = (currentTime: number) => {
      const lines = lyricLinesRef.current
      if (lines.length === 0) return -1
      const timeMs = currentTime * 1000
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
  }, [lyricLines])

  useEffect(() => {
    const songPath = currentSong?.path
    if (!songPath) {
      setLyricLines([])
      return
    }

    let cancelled = false
    const log = useOperationLogStore.getState().log

    setIsLoading(true)
    api
      .getLyrics(songPath)
      .then((source) => {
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
      })
      .catch((e) => {
        console.error('Failed to load lyrics:', e)
        if (!cancelled) setLyricLines([])
        log('歌词加载', currentSong?.title, e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })

    return () => {
      cancelled = true
      if (lyricParserRef.current) {
        lyricParserRef.current.pause()
      }
    }
  }, [currentSong?.path, currentSong?.title])

  // 直接操作 DOM 应用 transform，绕过 React state 渲染时序
  // 避免 setContentOffset 后 style 不立即生效导致 transition 动画丢失
  const applyTransform = useCallback((transition: string) => {
    const el = contentRef.current
    if (!el) return
    el.style.transition = transition
    el.style.transform = `translateY(${autoOffsetRef.current + manualOffsetRef.current}px)`
  }, [])

  // 自动平移歌词内容：让当前行固定在容器中间（高亮不动，内容流动）
  // 依赖 lyricLines：歌词加载完成时也触发，解决"进入页面不滚动"问题
  useEffect(() => {
    if (isUserScrolling) return
    if (lyricLines.length === 0) return

    const container = lyricsContainerRef.current
    if (!container) return

    // ref 可能因 motion.div 设置时机问题为 null，用 querySelector 兜底
    let line: HTMLElement | null = currentLineRef.current
    if (!line) {
      line = container.querySelector(`[data-line-index="${lineIndex}"]`)
    }
    if (!line) return

    // offsetTop 是布局位置，不受 transform 影响（transform 是视觉变换）
    // container 是 offsetParent（有 position: relative）
    const lineCenter = line.offsetTop + line.offsetHeight / 2
    const containerCenter = container.clientHeight / 2
    autoOffsetRef.current = containerCenter - lineCenter
    manualOffsetRef.current = 0
    // 重力落定曲线：切行 / 调字号后歌词流快起慢停地滑到中间
    applyTransform('transform 0.62s cubic-bezier(0.22, 1, 0.36, 1)')
  }, [
    lineIndex,
    isUserScrolling,
    lyricLines,
    lyricFontSize,
    isImmersive,
    immersiveStyle,
    applyTransform,
  ])

  // 事件委托：单一 onClick 处理所有歌词行点击
  const handleLyricClick = useCallback(
    (e: React.MouseEvent) => {
      const target = e.currentTarget as HTMLElement
      const timeStr = target.dataset.time
      if (timeStr) {
        // clamp 到 [0, duration]，防止异常 LRC 时间戳 seek 到无效位置
        const rawTime = Number(timeStr) / 1000
        const maxTime = currentSong?.duration ?? 0
        const clampedTime =
          maxTime > 0 ? Math.max(0, Math.min(maxTime, rawTime)) : Math.max(0, rawTime)
        seek(clampedTime).catch(createErrorHandler('歌词跳转'))
        useOperationLogStore.getState().log('歌词跳转', `→ ${clampedTime.toFixed(1)}s`)
      }
    },
    [seek, currentSong]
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

  // 歌词区右键：在指针处打开字号调节浮层（夹到视口内，不被窗口边缘裁掉）
  const handleLyricsContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const MENU_W = 272
    const MENU_H = 124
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
  const renderFontSizeControls = (glass: boolean) => (
    <div
      data-no-drag
      className={cn(
        'flex items-center gap-0.5 p-1 rounded-full border transition-colors duration-300',
        glass
          ? 'lyrics-glass-chip border-white/[0.16] text-white/80'
          : 'border-white/10 bg-black/25 text-zinc-300'
      )}
    >
      <Tooltip label="缩小歌词">
        <button
          type="button"
          data-no-drag
          aria-label="缩小歌词"
          disabled={lyricFontSize <= MIN_LYRIC_FONT_SIZE}
          onClick={() => changeLyricFontSize(lyricFontSize - 2)}
          className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 hover:text-white active:scale-90 transition-[color,background-color,transform] duration-200 disabled:opacity-30 disabled:pointer-events-none"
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
          className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 hover:text-white active:scale-90 transition-[color,background-color,transform] duration-200 disabled:opacity-30 disabled:pointer-events-none"
        >
          <Plus size={15} />
        </button>
      </Tooltip>
    </div>
  )

  /**
   * 放大歌词右下角控制组：风格切换（原版 / Win 版）+ 字号减 / 加。
   * 原版布局空间窄，竖排叠放避免压到居中播放条；Windows 版内嵌在底栏右侧横排。
   */
  const renderImmersiveControls = (winStyle: boolean, stacked: boolean) => (
    <div
      data-no-drag
      className={cn('flex items-center gap-2', stacked && 'flex-col items-end gap-2')}
    >
      <div
        role="group"
        aria-label="放大歌词界面风格"
        className={cn(
          'flex items-center gap-0.5 rounded-full border p-0.5',
          winStyle ? 'border-white/[0.10] bg-[#11141b]/75' : 'lyrics-glass-chip border-white/[0.16]'
        )}
      >
        <Tooltip label="原版：玻璃光晕与黑胶舞台（macOS 风格）">
          <button
            type="button"
            data-no-drag
            aria-label="切换到原版歌词界面"
            aria-pressed={immersiveStyle === 'classic'}
            onClick={() => changeImmersiveStyle('classic')}
            className={cn(
              'h-7 cursor-pointer rounded-full px-2.5 text-[11px] font-semibold transition-[color,background-color,transform] duration-200 active:scale-95',
              immersiveStyle === 'classic'
                ? 'text-white'
                : 'text-white/55 hover:bg-white/10 hover:text-white'
            )}
            style={
              immersiveStyle === 'classic'
                ? {
                    backgroundColor: immersiveAccent,
                    color: getOnPrimary(immersiveAccent),
                  }
                : undefined
            }
          >
            原版
          </button>
        </Tooltip>
        <Tooltip label="Win 版：适配 Windows 原生标题栏的极简布局">
          <button
            type="button"
            data-no-drag
            aria-label="切换到 Windows 适配歌词界面"
            aria-pressed={immersiveStyle === 'windows'}
            onClick={() => changeImmersiveStyle('windows')}
            className={cn(
              'h-7 cursor-pointer rounded-full px-2.5 text-[11px] font-semibold transition-[color,background-color,transform] duration-200 active:scale-95',
              immersiveStyle === 'windows'
                ? 'text-white'
                : 'text-white/55 hover:bg-white/10 hover:text-white'
            )}
            style={
              immersiveStyle === 'windows'
                ? {
                    backgroundColor: immersiveAccent,
                    color: getOnPrimary(immersiveAccent),
                  }
                : undefined
            }
          >
            Win 版
          </button>
        </Tooltip>
      </div>
      {renderFontSizeControls(true)}
    </div>
  )

  /** 歌词滚动区：正常歌词页与沉浸全屏共用同一套 DOM 引用 / 滚轮 / 点击 / 右键逻辑 */
  const renderLyricsPane = (variant: 'normal' | 'classic' | 'windows') => {
    const immersive = variant !== 'normal'
    const winStyle = variant === 'windows'
    return (
      <div
        className={cn(
          'relative h-full min-w-0 flex-1 flex flex-col',
          winStyle
            ? 'lyrics-win-lyrics rounded-[20px] border overflow-hidden'
            : immersive
              ? 'lyrics-immersive-panel rounded-[34px] border overflow-hidden'
              : 'py-8 z-10'
        )}
        style={
          winStyle
            ? {
                background:
                  'linear-gradient(180deg, rgba(255,255,255,0.075) 0%, rgba(255,255,255,0.032) 100%)',
                borderColor: 'rgba(255,255,255,0.10)',
                boxShadow:
                  'inset 0 1px 0 rgba(255,255,255,0.14), 0 24px 60px -34px rgba(0,0,0,0.8)',
              }
            : immersive
              ? {
                  background: `radial-gradient(120% 82% at 88% 0%, ${immersiveAccentSoft} 0%, transparent 46%), linear-gradient(150deg, rgba(255,255,255,0.135) 0%, rgba(255,255,255,0.04) 32%, rgba(255,255,255,0.022) 66%, rgba(255,255,255,0.075) 100%)`,
                  borderColor: immersiveAccentBorder,
                  boxShadow: `inset 0 1px 0 rgba(255,255,255,0.28), inset 0 0 0 1px rgba(255,255,255,0.035), 0 44px 100px -44px rgba(0,0,0,0.85), 0 0 100px -60px ${immersiveAccentGlow}`,
                }
              : undefined
        }
        onContextMenu={handleLyricsContextMenu}
        data-no-drag={immersive ? 'true' : undefined}
      >
        {immersive && !winStyle && (
          <>
            {/* 玻璃白细线：上下回光 + 左侧专辑色光丝（顶部短光丝更亮，形成层次） */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/45 to-transparent"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-16 bottom-0 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent"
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
              className="pointer-events-none absolute left-0 top-14 h-24 w-[2px]"
              style={{
                background: `linear-gradient(to bottom, transparent, ${immersiveAccent}, transparent)`,
                boxShadow: `0 0 18px ${immersiveAccentGlow}`,
              }}
            />

            {/* 卡片顶部信息条：左侧模式标签，右侧当前歌词行 / 总行数 */}
            <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex h-16 items-center justify-between px-9">
              <div className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor: immersiveAccent,
                    boxShadow: `0 0 10px ${immersiveAccent}`,
                  }}
                />
                <span className="text-[10px] font-semibold tracking-[0.30em] text-white/55">
                  LYRIC FLOW
                </span>
                <span aria-hidden="true" className="h-px w-6 bg-white/15" />
              </div>
              <div className="flex items-baseline gap-1.5 text-[10px] font-semibold tabular-nums tracking-[0.18em] text-white/35">
                <span style={{ color: lineIndex >= 0 ? immersiveAccent : undefined }}>
                  {String(Math.max(0, lineIndex + 1)).padStart(2, '0')}
                </span>
                <span className="text-white/20">/</span>
                <span>{String(lyricLines.length).padStart(2, '0')}</span>
              </div>
            </div>

            {/* 卡片底部提示条：低干扰但保持可读，帮助发现手势 */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex h-14 items-center justify-between px-9">
              <span className="text-[10px] tracking-[0.16em] text-white/40">
                滚轮浏览 · 点击歌词跳转 · 右键调节字号
              </span>
              <span className="text-[9px] font-semibold tracking-[0.30em] text-white/25">
                JLOCAL
              </span>
            </div>
          </>
        )}

        {winStyle && (
          <>
            {/* Windows 适配版：克制的顶部信息条 + 底部手势提示，不使用玻璃光丝和光晕 */}
            <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex h-12 items-center justify-between px-6">
              <div className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-3 rounded-[2px]"
                  style={{ backgroundColor: immersiveAccent }}
                />
                <span className="text-[10px] font-semibold tracking-[0.14em] text-white/55">
                  歌词
                </span>
                <span aria-hidden="true" className="h-3 w-px bg-white/10" />
                <span className="text-[10px] tabular-nums tracking-[0.08em] text-white/35">
                  第 {Math.max(1, lineIndex + 1)} / {Math.max(1, lyricLines.length)} 行
                </span>
              </div>
              <span className="text-[10px] font-medium tracking-[0.08em] text-white/30">
                WINDOWS 适配
              </span>
            </div>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex h-10 items-center justify-between px-6">
              <span className="text-[10px] tracking-[0.06em] text-white/35">
                滚轮浏览 · 点击歌词跳转 · 右键调节字号
              </span>
              <span className="text-[10px] font-medium text-white/25">Jlocal</span>
            </div>
          </>
        )}

        <div
          ref={lyricsContainerRef}
          className={cn(
            'flex-1 overflow-hidden relative',
            winStyle ? 'px-5' : immersive ? 'px-[4.5vw]' : 'px-8'
          )}
          onWheel={handleWheel}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
        >
          {/* 歌词视口：沉浸模式下用静态 mask 上下渐隐，避免边缘出现"硬切"的歌词行；
            回到当前播放按钮放在视口外，不会被 mask 影响 */}
          <div
            className={cn(
              'h-full overflow-hidden',
              winStyle ? 'lyrics-win-fade' : immersive && 'lyrics-immersive-fade'
            )}
          >
            {isLoading ? (
              <div className="flex items-center justify-center h-full">
                <div
                  className={cn(
                    'flex items-center gap-2',
                    immersive ? 'text-white/55' : 'text-zinc-600'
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
                <p className={cn('text-sm', immersive ? 'text-white/45' : 'text-zinc-600')}>
                  暂无歌词
                </p>
                <p className={cn('text-xs mt-2', immersive ? 'text-white/25' : 'text-zinc-700')}>
                  可将 .lrc 歌词文件放在歌曲同目录下
                </p>
              </div>
            ) : (
              <div
                ref={contentRef}
                className={
                  winStyle
                    ? 'py-36 text-center'
                    : immersive
                      ? 'py-44 text-center'
                      : 'py-32 text-center'
                }
              >
                {lyricLines.map((line, index) => {
                  const isCurrent = index === lineIndex
                  const isPast = index < lineIndex
                  const distance = Math.abs(index - lineIndex)

                  let opacity = 1
                  if (!isMouseOverLyrics && distance > 2) {
                    opacity = Math.max(0, 1 - (distance - 2) * 0.15)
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
                      className="relative mb-1 px-2 py-1.5 cursor-pointer group"
                      style={{
                        fontSize: Math.round(
                          lyricFontSize *
                            (isCurrent ? (winStyle ? 1.08 : CURRENT_LINE_SCALE) : 1) *
                            (winStyle ? 1.08 : immersive ? 1.14 : 1)
                        ),
                        ...(opacity < 1 ? { opacity } : {}),
                      }}
                    >
                      {/* 高亮胶囊贴合歌词文字宽度，而不是整行铺满；文字太长时仍会自动换行 */}
                      <span
                        className={cn(
                          'relative inline-block max-w-full px-6 py-3 whitespace-pre-wrap break-words',
                          winStyle ? 'rounded-[14px] px-5 py-2.5' : 'rounded-[26px]',
                          'transition-[color,transform,background-color,border-color,box-shadow] duration-500 ease-[cubic-bezier(0.2,0,0,1)]',
                          immersive
                            ? winStyle
                              ? isCurrent
                                ? 'text-white font-semibold border scale-[1.02]'
                                : isPast
                                  ? 'text-white/[0.28] group-hover:text-white/50 border border-transparent'
                                  : 'text-white/[0.58] group-hover:text-white/90 group-hover:bg-white/[0.045] border border-transparent'
                              : isCurrent
                                ? 'text-white font-semibold border scale-[1.06]'
                                : isPast
                                  ? 'text-white/[0.30] group-hover:text-white/55 border border-transparent'
                                  : 'text-white/[0.60] group-hover:text-white/90 group-hover:bg-white/[0.04] border border-transparent'
                            : isCurrent
                              ? 'text-white font-semibold scale-110'
                              : isPast
                                ? 'text-zinc-600 group-hover:text-zinc-400'
                                : 'text-zinc-500 group-hover:text-zinc-300 group-hover:bg-white/[0.04]'
                        )}
                        style={
                          immersive && isCurrent
                            ? winStyle
                              ? {
                                  backgroundColor: immersiveAccentSoft,
                                  borderColor: immersiveAccentBorder,
                                }
                              : {
                                  backgroundColor: immersiveAccentSoft,
                                  backgroundImage: `linear-gradient(135deg, ${immersiveAccentLine} 0%, rgba(255,255,255,0.045) 58%, rgba(255,255,255,0.015) 100%)`,
                                  borderColor: immersiveAccentBorder,
                                  boxShadow:
                                    '0 24px 52px -34px rgba(0,0,0,0.9), inset 0 1px 0 rgba(255,255,255,0.14)',
                                }
                            : undefined
                        }
                      >
                        {immersive && isCurrent && (
                          <span
                            aria-hidden="true"
                            className={cn(
                              'pointer-events-none absolute top-1/2 -translate-y-1/2 rounded-full',
                              winStyle ? 'left-[-8px] h-5 w-[3px]' : 'left-[-12px] h-6 w-[3px]'
                            )}
                            style={{
                              backgroundColor: immersiveAccent,
                              ...(winStyle ? {} : { boxShadow: `0 0 14px ${immersiveAccentGlow}` }),
                            }}
                          />
                        )}
                        <span className="relative z-10">{line.text}</span>
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* 用户手动滚动时显示"回到当前播放"浮动按钮 */}
          <AnimatePresence>
            {isUserScrolling && (
              <motion.button
                initial={{ opacity: 0, y: 14, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: 10,
                  scale: 0.96,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
                transition={{ duration: 0.34, ease: GRAVITY_EASE }}
                onClick={handleResumeFollow}
                className={cn(
                  'absolute flex items-center gap-1.5 px-4 h-9 text-xs font-semibold',
                  winStyle ? 'right-6 bottom-12 rounded-[12px]' : 'rounded-full',
                  immersive ? (winStyle ? '' : 'right-8 bottom-16') : 'right-24 bottom-6 m3-state'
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
          aria-label="歌词字号调整"
          data-no-drag
          className={cn(
            'fixed z-[130] w-64 p-3 rounded-[16px] select-none animate-menu-in',
            'bg-[var(--surface-2)] border border-[color:var(--hairline)]',
            'shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)]'
          )}
          style={{ left: fontMenu.x, top: fontMenu.y }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-[12px] font-semibold text-white">歌词字号</span>
            <span className="text-[11px] text-zinc-400 tabular-nums">{lyricFontSize}px</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => changeLyricFontSize(lyricFontSize - 2)}
              disabled={lyricFontSize <= MIN_LYRIC_FONT_SIZE}
              className="m3-state gravity-press w-7 h-7 rounded-full flex items-center justify-center bg-white/[0.06] text-zinc-300 hover:text-white disabled:opacity-30 disabled:pointer-events-none flex-shrink-0"
              aria-label="减小歌词字号"
            >
              <Minus size={14} />
            </button>
            <input
              type="range"
              min={MIN_LYRIC_FONT_SIZE}
              max={MAX_LYRIC_FONT_SIZE}
              step={1}
              value={lyricFontSize}
              onChange={(e) => changeLyricFontSize(Number(e.target.value))}
              className="flex-1 h-1 cursor-pointer accent-[var(--primary-color)]"
              aria-label="歌词字号"
              aria-valuetext={`${lyricFontSize}px`}
            />
            <button
              type="button"
              onClick={() => changeLyricFontSize(lyricFontSize + 2)}
              disabled={lyricFontSize >= MAX_LYRIC_FONT_SIZE}
              className="m3-state gravity-press w-7 h-7 rounded-full flex items-center justify-center bg-white/[0.06] text-zinc-300 hover:text-white disabled:opacity-30 disabled:pointer-events-none flex-shrink-0"
              aria-label="增大歌词字号"
            >
              <Plus size={14} />
            </button>
          </div>
          <div className="flex items-center justify-between mt-2.5">
            <span className="text-[10px] text-zinc-600">
              右键歌词区可调节 · {MIN_LYRIC_FONT_SIZE}–{MAX_LYRIC_FONT_SIZE}px
            </span>
            <button
              type="button"
              onClick={() => changeLyricFontSize(DEFAULT_LYRIC_FONT_SIZE)}
              className="m3-state gravity-press-soft px-2.5 h-6 rounded-full text-[11px] text-zinc-400 hover:text-white"
            >
              重置
            </button>
          </div>
        </div>,
        document.body
      )
    : null

  // ---- 沉浸全屏歌词：portal 挂到 body，真正覆盖整个窗口（侧栏 + 底栏） ----
  // 用 portal 而不是留在 main 内，是因为视图入场动画的 transform 会把 fixed 子元素
  // 的定位基准变成 main 区域，无法盖住左侧栏。
  if (isImmersive) {
    // Windows 适配版：独立布局（Fluent 极简 + 原生标题栏衔接），同样 portal 到 body
    if (immersiveStyle === 'windows') {
      return createPortal(
        <LyricsWindowsImmersive
          bgColor={bgColor}
          accent={immersiveAccent}
          accentSoft={immersiveAccentSoft}
          accentGlow={immersiveAccentGlow}
          accentBorder={immersiveAccentBorder}
          styleVars={immersiveVars}
          coverSrc={coverSrc}
          title={title}
          album={album}
          albumRaw={albumRaw}
          artist={artist}
          artistNames={artistNames}
          isPlaying={isPlaying}
          duration={songDuration}
          leaving={immersiveLeaving}
          closing={closing}
          onExit={handleExitImmersive}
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
          lyricsPane={renderLyricsPane('windows')}
          controls={renderImmersiveControls(true, false)}
          fontMenuPortal={fontMenuPortal}
        />,
        document.body
      )
    }

    const coverSize = 'clamp(220px, 37vh, 360px)'
    return createPortal(
      <div
        data-lyrics-mode="immersive"
        data-lyrics-style="classic"
        data-drag-region
        className={cn(
          'fixed inset-0 z-[90] overflow-hidden select-none',
          'transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.3,0,0.8,0.15)]',
          immersiveLeaving ? 'lyrics-immersive-leave' : 'lyrics-immersive-enter',
          closing && 'opacity-0 scale-[0.985] pointer-events-none'
        )}
        style={immersiveVars}
      >
        {/* 1. 专辑主色底 */}
        <div
          className="absolute inset-0 transition-colors duration-700"
          style={{ backgroundColor: bgColor }}
        />

        {/* 2. 专辑封面放大 + 模糊：静态滤镜一次成像，不参与动画、不逐帧重绘 */}
        {coverSrc && (
          <img
            key={currentSong.path}
            src={`data:image/jpeg;base64,${coverSrc}`}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="lyrics-immersive-bg pointer-events-none absolute inset-[-12%] w-[124%] h-[124%] object-cover"
          />
        )}

        {/* 3. 压暗与上下渐隐：保证歌词对比度 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(118deg,rgba(5,6,10,0.68)_0%,rgba(5,6,10,0.12)_42%,rgba(5,6,10,0.52)_100%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/45 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/55 to-transparent"
        />

        {/* 4. 专辑色双层呼吸光晕：左下 + 右上错峰，只动 opacity / transform */}
        <div
          aria-hidden="true"
          className="lyrics-immersive-orb pointer-events-none absolute -left-[8%] bottom-[-18%] w-[48vw] h-[48vw] rounded-full"
          style={{
            background: `radial-gradient(circle, ${immersiveAccentGlow} 0%, transparent 64%)`,
          }}
        />
        <div
          aria-hidden="true"
          className="lyrics-immersive-orb-b pointer-events-none absolute right-[-12%] top-[-24%] w-[44vw] h-[44vw] rounded-full"
          style={{
            background: `radial-gradient(circle, ${immersiveAccentGlow} 0%, transparent 66%)`,
          }}
        />

        {/* 5. 现代玻璃白线条与几何背景：
              大圆弧 / 宽幅斜切玻璃面 / 点阵纹理都是静态图层，
              只有细网格、两条斜切玻璃带和一条竖线参与构图 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-[-16vw] top-[-34vw] h-[72vw] w-[72vw] rounded-full border border-white/[0.055]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-[-7vw] top-[-18vw] h-[46vw] w-[46vw] rounded-full border border-white/[0.04]"
        />
        <div
          aria-hidden="true"
          className="lyrics-glass-plane pointer-events-none absolute left-[-16%] top-[-36%] h-[172%] w-[30vw]"
        />
        <div
          aria-hidden="true"
          className="lyrics-immersive-grid pointer-events-none absolute inset-0"
        />
        <div
          aria-hidden="true"
          className="lyrics-glass-ribbon lyrics-glass-ribbon-drift pointer-events-none absolute -right-[3%] -top-[22%] h-[144%] w-[150px]"
        />
        <div
          aria-hidden="true"
          className="lyrics-glass-ribbon pointer-events-none absolute right-[12%] -top-[20%] h-[140%] w-[56px] opacity-60"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-[22%] -top-[20%] h-[140%] w-px rotate-[22deg] bg-gradient-to-b from-transparent via-white/25 to-transparent"
        />
        <div
          aria-hidden="true"
          className="lyrics-dot-matrix pointer-events-none absolute inset-0"
        />

        {/* 顶部左侧：玻璃胶囊模式标识 */}
        <div className="pointer-events-none absolute left-[5vw] top-6 z-20 flex items-center gap-3 pr-24">
          <div className="lyrics-glass-chip flex h-9 min-w-0 items-center gap-3 rounded-full border border-white/[0.14] pl-3.5 pr-4">
            <span
              aria-hidden="true"
              className="relative flex h-2 w-2 flex-shrink-0 items-center justify-center"
            >
              <span
                className="lyrics-top-dot-pulse absolute inset-[-4px] rounded-full"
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
            <span className="whitespace-nowrap text-[10px] font-semibold tracking-[0.26em] text-white/55">
              IMMERSIVE LYRICS
            </span>
            <span aria-hidden="true" className="h-3.5 w-px flex-shrink-0 bg-white/15" />
            <span className="max-w-[28vw] truncate text-xs text-white/65">{title}</span>
          </div>
        </div>

        {/* 主体：左侧专辑封面舞台 + 玻璃信息卡，右侧玻璃歌词卡 */}
        <div className="relative z-10 flex h-full items-center gap-[4vw] pb-20 pl-[5vw] pr-[4.5vw] pt-16">
          <div className="flex w-[34%] max-w-[460px] flex-shrink-0 flex-col items-center justify-center gap-6">
            <div className="relative flex-shrink-0" style={{ width: coverSize, height: coverSize }}>
              {/* 封面背后的专辑色光晕 */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-[-24%] rounded-full"
                style={{
                  background: `radial-gradient(circle, ${immersiveAccentGlow} 0%, transparent 62%)`,
                  opacity: 0.72,
                }}
              />

              {/* 两层错位玻璃方片：给封面一个"陈列底座"的层次 */}
              <div
                aria-hidden="true"
                className="lyrics-cover-slab pointer-events-none"
                style={{ transform: 'translate(-11px, 9px) rotate(-7deg)' }}
              />
              <div
                aria-hidden="true"
                className="lyrics-cover-slab pointer-events-none opacity-80"
                style={{
                  transform: 'translate(11px, -7px) rotate(6deg)',
                  borderColor: immersiveAccentBorder,
                }}
              />

              {/* 同心细线环：外圈静态，中间虚线圈缓慢旋转 */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-[-10%] top-[-10%] h-[120%] w-[120%] rounded-full border border-white/[0.11]"
              />
              <div
                aria-hidden="true"
                className="lyrics-immersive-ring pointer-events-none absolute left-[-19%] top-[-19%] h-[138%] w-[138%] rounded-full border border-dashed border-white/[0.18]"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-[-28%] top-[-28%] h-[156%] w-[156%] rounded-full border border-white/[0.06]"
              />

              {/* 黑胶唱片：从封面右侧露出一弯，极慢旋转（仅 transform） */}
              <div
                aria-hidden="true"
                className="lyrics-vinyl-disc pointer-events-none absolute left-[19%] top-[2%] h-[97%] w-[97%]"
              />

              <button
                type="button"
                onClick={handleCoverClick}
                data-no-drag
                aria-label={isPaused ? '播放' : '暂停'}
                className={cn(
                  'group relative z-10 h-full w-full rounded-[32px] overflow-hidden bg-white/[0.06] border border-white/20',
                  'flex items-center justify-center cursor-pointer select-none p-0',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70'
                )}
                style={{
                  transform: `scale(${isPaused ? 0.86 : 1})`,
                  transformOrigin: 'center',
                  willChange: 'transform',
                  boxShadow: isPaused
                    ? '0 24px 70px -30px rgba(0,0,0,0.85)'
                    : `0 34px 90px -32px rgba(0,0,0,0.85), 0 0 70px -18px ${immersiveAccentGlow}`,
                  transition:
                    'transform 520ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 520ms cubic-bezier(0.2, 1, 0.36, 1)',
                }}
              >
                {coverSrc ? (
                  <img
                    src={`data:image/jpeg;base64,${coverSrc}`}
                    alt={title}
                    className="w-full h-full object-cover"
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
                  className="pointer-events-none absolute inset-0 rounded-[32px] bg-[linear-gradient(135deg,rgba(255,255,255,0.22),rgba(255,255,255,0.02)_38%,transparent_60%)]"
                />
                <span
                  aria-hidden="true"
                  className="lyrics-cover-sheen pointer-events-none absolute -inset-y-12 left-[-45%] w-[34%] bg-white/[0.16]"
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
                  <span className="w-14 h-14 rounded-full bg-black/45 flex items-center justify-center text-white shadow-lg">
                    {isPaused ? (
                      <Play size={24} fill="currentColor" className="ml-0.5" />
                    ) : (
                      <Pause size={24} />
                    )}
                  </span>
                </span>
              </button>
            </div>

            {/* 歌曲信息玻璃卡（歌手 / 专辑可点击跳转对应详情） */}
            <div
              className="lyrics-track-card w-full max-w-[420px] rounded-[28px] border border-white/[0.10] px-6 pb-4 pt-5 text-center"
              style={{
                background:
                  'linear-gradient(155deg, rgba(255,255,255,0.11) 0%, rgba(255,255,255,0.032) 48%, rgba(255,255,255,0.055) 100%)',
                boxShadow:
                  'inset 0 1px 0 rgba(255,255,255,0.20), 0 30px 70px -40px rgba(0,0,0,0.85)',
              }}
            >
              <h2 className="truncate text-[clamp(19px,1.9vw,27px)] font-bold leading-tight text-white">
                {title}
              </h2>
              <div className="mt-2 flex min-w-0 flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-[13.5px] text-white/70">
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
                <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-white/[0.10] bg-white/[0.045] px-3 text-[11px] text-white/50">
                  <span className="flex-shrink-0 tracking-[0.14em] text-white/35">专辑</span>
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

              <div className="mt-3.5 flex items-center justify-center gap-2.5 border-t border-white/[0.08] pt-3">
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
                <span className="text-[10px] tabular-nums tracking-[0.18em] text-white/40">
                  {formatDuration(songDuration)}
                </span>
              </div>
            </div>
          </div>

          <div className="h-[min(68vh,640px)] min-w-0 flex-1">{renderLyricsPane('classic')}</div>
        </div>

        {/* 底部迷你玻璃播放条：小封面 + 切歌 / 播放 + 进度 */}
        <div
          className="absolute bottom-5 left-1/2 z-20 w-[min(760px,62vw)] -translate-x-1/2"
          data-no-drag
        >
          <div className="lyrics-immersive-dock relative flex h-[60px] items-center gap-3 rounded-full border border-white/[0.14] pl-3.5 pr-6">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/45 to-transparent"
            />
            {coverSrc ? (
              <img
                src={`data:image/jpeg;base64,${coverSrc}`}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="h-9 w-9 flex-shrink-0 rounded-[12px] border border-white/15 object-cover shadow-[0_6px_16px_rgba(0,0,0,0.45)]"
              />
            ) : (
              <div
                aria-hidden="true"
                className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[12px] border border-white/10 bg-white/[0.06]"
              >
                <svg className="h-4 w-4 text-white/35" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                </svg>
              </div>
            )}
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
                  className="flex h-8 w-8 items-center justify-center rounded-full text-white/60 transition-[color,background-color,transform] duration-200 hover:bg-white/10 hover:text-white active:scale-90"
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
                  className="flex h-9 w-9 items-center justify-center rounded-full transition-transform duration-200 hover:scale-105 active:scale-90"
                  style={{
                    backgroundColor: immersiveAccent,
                    color: getOnPrimary(immersiveAccent),
                  }}
                >
                  {isPlaying ? <Pause size={17} /> : <Play size={17} className="ml-0.5" />}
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
                  className="flex h-8 w-8 items-center justify-center rounded-full text-white/60 transition-[color,background-color,transform] duration-200 hover:bg-white/10 hover:text-white active:scale-90"
                >
                  <SkipForward size={17} />
                </button>
              </Tooltip>
            </div>
            <div className="lyrics-dock-progress min-w-0 flex-1">
              <ProgressBar duration={songDuration} onSeek={seek} accentColor={immersiveAccent} />
            </div>
          </div>
        </div>

        {/* 右下角：风格切换（原版 / Win 版）+ 字号减 / 加 */}
        <div className="absolute bottom-6 right-[4.5vw] z-20" data-no-drag>
          {renderImmersiveControls(false, true)}
        </div>

        {/* 右上角：玻璃胶囊退出全屏（回到正常歌词页） */}
        <div className="absolute right-[4.5vw] top-6 z-30">
          <Tooltip label="退出全屏歌词 (Esc)" side="bottom" align="right">
            <button
              type="button"
              data-no-drag
              onClick={handleExitImmersive}
              aria-label="退出全屏歌词"
              className="lyrics-glass-chip group flex h-10 items-center gap-2.5 rounded-full border border-white/[0.14] pl-4 pr-1.5 text-white/75 transition-[color,background-color,transform] duration-200 hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <span className="text-[10px] font-semibold tracking-[0.18em] text-white/50 transition-colors duration-200 group-hover:text-white/80">
                ESC
              </span>
              <span className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/10">
                <Minimize2 size={15} />
              </span>
            </button>
          </Tooltip>
        </div>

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
      data-no-drag={undefined}
    >
      {/* C13 修复：背景层降到 300ms，减少 repaint 时长 */}
      <div
        className="absolute inset-0 transition-colors duration-300"
        style={{
          backgroundColor: bgColor,
          transitionTimingFunction: 'cubic-bezier(0.33, 0, 0.67, 1)',
        }}
      />

      {/* 内容层 */}
      <div className="relative h-full w-full flex">
        {/* 右上角：全屏歌词 + 关闭歌词 */}
        <div className="absolute top-8 right-4 z-30 flex items-center gap-0.5">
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
          <Tooltip label="关闭歌词 (Esc)" side="bottom" align="right">
            <motion.button
              whileHover={{ scale: 1.08 }}
              whileTap={{ scale: 0.92 }}
              onClick={handleClose}
              data-no-drag
              className="m3-state p-2.5 rounded-full text-zinc-400 hover:text-white"
              aria-label="关闭歌词"
            >
              <X size={22} />
            </motion.button>
          </Tooltip>
        </div>

        {/* 左侧专辑区域 */}
        <div className="w-[35%] h-full flex flex-col items-center justify-center px-8 z-10">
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
                <img
                  src={`data:image/jpeg;base64,${coverSrc}`}
                  alt={title}
                  className="w-full h-full object-cover"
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
        <div className="absolute bottom-6 right-5 z-30">{renderFontSizeControls(false)}</div>
      </div>

      {fontMenuPortal}
    </div>
  )
}
