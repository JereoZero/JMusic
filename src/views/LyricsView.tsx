import { Minus, Plus } from 'lucide-react'
import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { usePlayerStore } from '../stores/playerStore'
import { usePlayQueueStore, usePlayerSettingsStore } from '../stores/playQueueStore'
import { useCoverStore } from '../stores/coverStore'
import { useSongCover } from '../hooks/useSongCover'
import { useSmoothedColor } from '../hooks/useSmoothedColor'
import { useDisplayCoverColors } from '../hooks/useDisplayCoverColors'
import { usePlayerBarSurface } from '../hooks/usePlayerBarSurface'
import { CLOSE_LYRICS_EVENT } from '../hooks'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { useLibraryStore } from '../stores/libraryStore'
import { useEntityNavStore } from '../stores/entityNavStore'
import { useBackgroundStore } from '../stores/backgroundStore'
import { getMainBackgroundKind } from '../utils/mainBackground'
import { albumKeyOfSong } from '../utils/albums'
import { resolveAlbumCoverPath } from '../utils/albumCoverCache'
import { artistKeyOfName } from '../utils/artists'
import { PRIMARY_COLOR_CSS_VAR, ensureReadableAccent } from '../config/themes'
import { IS_PRO_EDITION } from '../config/edition'
import { cn } from '../utils/cn'
import Tooltip from '../components/Tooltip'
import { colord } from 'colord'
import {
  clampLyricFontSize,
  LYRIC_FONT_SIZE_KEY,
  MIN_LYRIC_FONT_SIZE,
  MAX_LYRIC_FONT_SIZE,
  readLyricFontSize,
} from '../utils/lyricsFontSize'
import { writeStorageString } from '../utils/storage'
import { buildFlatLyricsPalette } from '../utils/lyricsPalette'
import { calmLyricsAccent, calmLyricsSecondaryAccent } from '../utils/lyricsAccent'
import {
  type ImmersiveLyricsStyle,
  IMMERSIVE_STYLE_OPTIONS,
  getImmersiveLyricsStyleNumber,
} from '../utils/lyricsStyle'
import { DEFAULT_COLOR_TRANSITION_MS } from '../hooks/useSmoothedColor'
import LyricsWindowsImmersive from '../components/player/LyricsWindowsImmersive'
import LyricsFlatImmersive from '../components/player/LyricsFlatImmersive'
import { LyricsWildImmersive } from '@lyrics-wild'
import { LyricsAppleImmersive } from '@lyrics-apple'
import type {
  AppleCssVariant,
  AppleTokenVariant,
  LyricsAppleImmersiveProps,
} from '../editions/lyricsAppleTypes'
import LyricsClassicImmersive from '../components/player/LyricsClassicImmersive'
import LyricsNormalLayout from '../components/player/LyricsNormalLayout'
import LyricsFontMenu from '../components/player/LyricsFontMenu'
import { useLyricsImmersive } from '../hooks/useLyricsImmersive'
import LyricsPane, { type LyricsPaneVariant } from '../components/player/LyricsPane'
import LyricsActionButtons from '../components/player/lyrics/LyricsActionButtons'
import LyricsFullscreenIcon from '../components/player/lyrics/LyricsFullscreenIcon'
import { useLyricsTrackMeta } from '../hooks/useLyricsTrackMeta'
import { useLyricsLines } from '../hooks/useLyricsLines'
import { useLyricsScroll } from '../hooks/useLyricsScroll'
import { playNextWithFeedback, playPrevWithFeedback } from '../utils/playbackFeedback'
import { toggleSongLike } from '../utils/songActions'

/** 样式 2（flat-fx）场景底色 / 当前句滚动也走短过渡，避免切歌时整屏背景被拉长 */
const FX_COLOR_TRANSITION_MS = 320
/** 样式 1 无可用专辑色时的中性银白强调色：不与全局主题蓝硬绑，避免和封面主色冲突 */
const CLASSIC_NEUTRAL_ACCENT = '#e5e5ea'

interface LyricsViewProps {
  onClose: () => void
  /** Agent 通过白名单命令指定歌词样式时，直接进入对应沉浸样式 */
  agentStyleRequest?: { style: ImmersiveLyricsStyle; seq: number } | null
  /**
   * 沉浸退出语义：`back` 沿用主界面歌词（先退回普通歌词页）；
   * `close` 挂载即沉浸全屏，退出按钮 / Esc / 右键退出都直接调用 onClose（由外层如 Aura 决定回到 Mini）。
   */
  immersiveExitMode?: 'back' | 'close'
  /** immersiveExitMode='close' 时覆盖退出按钮 tooltip 文案 */
  immersiveExitLabel?: string
  /** immersiveExitMode='close' 时覆盖退出按钮 aria-label */
  immersiveExitAriaLabel?: string
}

export default function LyricsView({
  onClose,
  agentStyleRequest,
  immersiveExitMode = 'back',
  immersiveExitLabel,
  immersiveExitAriaLabel,
}: LyricsViewProps) {
  const directExitToClose = immersiveExitMode === 'close'
  const currentSong = usePlayerStore((state) => state.currentSong)
  const isPlaying = usePlayerStore((state) => state.isPlaying)
  const seek = usePlayerStore((state) => state.seek)
  const duration = usePlayerStore((state) => state.duration)
  const playMode = usePlayerSettingsStore((s) => s.settings.playMode)
  const cyclePlayMode = usePlayQueueStore((s) => s.cyclePlayMode)
  const navigateEntity = useEntityNavStore((s) => s.navigate)
  // 沉浸歌词快捷操作：喜欢 / 隐藏 / 加入歌单
  const isLiked = useLibraryStore((state) =>
    currentSong ? state.likedPaths.has(currentSong.path) : false
  )
  const isHidden = useLibraryStore((state) =>
    currentSong ? state.hiddenPaths.has(currentSong.path) : false
  )

  const songPath = currentSong?.path ?? null
  const meta = useLyricsTrackMeta(currentSong)

  // 字号持久化状态
  const [lyricFontSize, setLyricFontSize] = useState(readLyricFontSize)
  const [fontMenu, setFontMenu] = useState<{ x: number; y: number } | null>(null)
  const fontMenuRef = useRef<HTMLDivElement>(null)
  const fontMenuOpenRef = useRef(false)
  fontMenuOpenRef.current = fontMenu !== null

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
  } = useLyricsImmersive({
    agentStyleRequest,
    setFontMenu,
    initialImmersive: directExitToClose,
  })

  const lines = useLyricsLines({
    songPath,
    songTitle: meta.title,
    immersiveStyleRef,
  })

  const scroll = useLyricsScroll({
    lyricLinesRef: lines.lyricLinesRef,
    lineIndexRef: lines.lineIndexRef,
    focusLineIndexRef: lines.focusLineIndexRef,
    focusLockedRef: lines.focusLockedRef,
    activeFocusIndex: lines.activeFocusIndex,
    releaseFocusLock: lines.releaseFocusLock,
    setFocusLineIndex: lines.setFocusLineIndex,
    setFocusLocked: lines.setFocusLocked,
    lyricLines: lines.lyricLines,
    lyricsRevision: lines.lyricsRevision,
    lineIndex: lines.lineIndex,
    lyricOffsetMs: lines.lyricOffsetMs,
    immersiveStyleRef,
    isImmersiveRef,
    immersiveStyle,
    isImmersive,
    currentSong,
    seek,
    lyricFontSize,
  })

  // C8 修复：订阅全局 coverStore，避免独立调用 useSongCover+useAlbumColor
  const coverBase64 = useCoverStore((s) => s.cover)
  const coverStorePath = useCoverStore((s) => s.path)
  const coverStoreLoading = useCoverStore((s) => s.isLoading)
  const displayCoverColors = useDisplayCoverColors()
  const storeLyricsColor = displayCoverColors.lyrics
  const colorsPath = useCoverStore((s) => s.colorsPath)
  const primaryColor = useThemeStore(selectPrimaryColor)
  const displayPrimaryColor = PRIMARY_COLOR_CSS_VAR
  // 切歌瞬间封面/取色是异步的：新颜色未解析完成前传 null，保留当前显示色（不闪回默认黑），
  // 新颜色到达后再用 useSmoothedColor 在约 1s 内缓入缓出插值；所有派生强调色 / 玻璃底色随它连续变化。
  const colorTarget = storeLyricsColor ?? (colorsPath === songPath ? '#181818' : null)
  const bgColor = useSmoothedColor(
    colorTarget,
    '#181818',
    immersiveStyle === 'flat-fx' ? FX_COLOR_TRANSITION_MS : DEFAULT_COLOR_TRANSITION_MS
  )
  // 基础歌词右键菜单位于 body 传送门内：复用全局 mainBackground 表面通道（320ms 同节奏），
  // 不再让歌词页额外的局部 useSmoothedColor 状态环拖慢或分叉全局表面过渡
  const playerBarSurface = usePlayerBarSurface()
  const fontMenuBgMode = useBackgroundStore((s) => s.mode)
  const fontMenuGlass = useBackgroundStore((s) => s.glass)
  const useFlatFontMenuBg = getMainBackgroundKind(fontMenuBgMode) === 'plane' && !fontMenuGlass

  // 样式 2（flat-fx）的场景（画布 + 光晕 + 玻璃染色）整屏都吃专辑色，高饱和封面下仍容易刺眼：
  // 在通用护栏之上再压一档强调色与色板饱和度，只保留专辑色相和深浅层次。
  const isFxScene = immersiveStyle === 'flat-fx'

  // 沉浸模式的强调色从专辑主色提亮得到（无封面 / 灰阶封面时：样式 1 回退中性银白，其余回退主题色），
  // 让线条、光晕、当前歌词高亮都和当前专辑封面联动。
  const fallbackAccent = immersiveStyle === 'classic' ? CLASSIC_NEUTRAL_ACCENT : primaryColor
  let immersiveAccent = fallbackAccent
  try {
    const albumBase = colord(bgColor)
    if (albumBase.isValid() && albumBase.toHsl().s >= 6) {
      immersiveAccent = albumBase.lighten(0.28).saturate(0.22).toHex()
    }
  } catch {
    immersiveAccent = fallbackAccent
  }
  immersiveAccent = calmLyricsAccent(immersiveAccent, isFxScene ? 0.36 : 0.6)
  const immersiveAccentSoft = colord(immersiveAccent).alpha(0.14).toRgbString()
  const immersiveAccentGlow = colord(immersiveAccent).alpha(0.3).toRgbString()
  // 大尺寸装饰层（焦散 / 玻璃带 / 液态光球）不做逐帧取色：直接用新封面解析出的静态强调色，
  // 避免 25fps 颜色过渡持续重绘大面积 blur / backdrop-filter 层导致 Mac WKWebView 切歌卡顿。
  let decorAccent = fallbackAccent
  try {
    const decorBase = colord(colorTarget ?? bgColor)
    if (decorBase.isValid() && decorBase.toHsl().s >= 6) {
      decorAccent = decorBase.lighten(0.28).saturate(0.22).toHex()
    }
  } catch {
    decorAccent = fallbackAccent
  }
  decorAccent = calmLyricsAccent(decorAccent, 0.6)
  const decorAccentSoft = colord(decorAccent).alpha(0.14).toRgbString()
  const decorAccentGlow = colord(decorAccent).alpha(0.3).toRgbString()
  // 平面 / 平面特效歌词的专辑色板：所有底色从专辑主色提亮并混入强调色，避免纯黑面板
  // useMemo 保持色板引用稳定，避免无关重渲染把新对象透传给 memo 化的歌词面板
  const flatPalette = useMemo(
    () =>
      buildFlatLyricsPalette(
        bgColor,
        immersiveAccent,
        isFxScene ? { maxSaturation: 0.34 } : undefined
      ),
    [bgColor, immersiveAccent, isFxScene]
  )
  // 液态玻璃棱彩色散副色：从专辑强调色旋转色相派生，保证和封面同源又不跑偏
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
    '--lyrics-accent-decor': decorAccent,
    '--lyrics-accent-soft-decor': decorAccentSoft,
    '--lyrics-accent-glow-decor': decorAccentGlow,
    '--lyrics-accent-2': immersiveAccent2,
    '--lyrics-accent-3': immersiveAccent3,
    '--lyrics-accent-soft': immersiveAccentSoft,
    '--lyrics-accent-glow': immersiveAccentGlow,
    '--lyrics-accent-text': immersiveAccentText,
    '--lyrics-accent-06': colord(immersiveAccent).alpha(0.06).toRgbString(),
    '--lyrics-accent-09': colord(immersiveAccent).alpha(0.09).toRgbString(),
    '--lyrics-accent-10': colord(immersiveAccent).alpha(0.1).toRgbString(),
    '--lyrics-accent-16': colord(immersiveAccent).alpha(0.16).toRgbString(),
    '--lyrics-accent-24': colord(immersiveAccent).alpha(0.24).toRgbString(),
    '--lyrics-panel': flatPalette.panel,
    '--lyrics-panel-18': colord(flatPalette.panel).alpha(0.18).toRgbString(),
  } as React.CSSProperties

  // LyricsPane 通过根节点 CSS 变量承接逐帧颜色，自身 props 在颜色过渡期间保持稳定；
  // 这里的回退值仅用于变量缺失时兜底，不随平滑取色逐帧变化，避免 memo 失效。
  const paneFallback = useMemo(() => {
    const fallbackBase = '#181818'
    const neutralFallback = immersiveStyle === 'classic' ? CLASSIC_NEUTRAL_ACCENT : primaryColor
    let fallbackAccent = neutralFallback
    try {
      const parsed = colord(fallbackBase)
      if (parsed.isValid() && parsed.toHsl().s >= 6) {
        fallbackAccent = parsed.lighten(0.28).saturate(0.22).toHex()
      }
    } catch {
      fallbackAccent = neutralFallback
    }
    fallbackAccent = calmLyricsAccent(fallbackAccent, isFxScene ? 0.36 : 0.6)
    return {
      flatPalette: buildFlatLyricsPalette(
        fallbackBase,
        fallbackAccent,
        isFxScene ? { maxSaturation: 0.34 } : undefined
      ),
      immersiveAccent: fallbackAccent,
      immersiveAccentGlow: colord(fallbackAccent).alpha(0.3).toRgbString(),
      immersiveAccentText: calmLyricsAccent(
        colord(fallbackAccent).lighten(0.34).saturate(0.06).toHex(),
        0.5
      ),
    }
  }, [immersiveStyle, isFxScene, primaryColor])

  // 歌词页封面是 280×280，coverStore 里的 200px 图会被放大而发糊：
  // 单独取 512px 高清档，拿到前先用 200px 顶上（避免空白闪烁）
  const hdCoverPath = currentSong
    ? resolveAlbumCoverPath(albumKeyOfSong(currentSong), currentSong.path)
    : undefined
  const { cover: hdCover } = useSongCover(hdCoverPath, 'xlarge')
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
    // 直接退出型沉浸歌词（Aura 包装层传入 close）：唯一出口是回上层，不经过普通歌词页
    if (directExitToClose) {
      handleClose()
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

  const handleCoverClick = useCallback(async () => {
    await usePlayerStore.getState().togglePlay()
  }, [])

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
    writeStorageString('local', LYRIC_FONT_SIZE_KEY, String(clamped))
  }, [])

  // 歌词区右键：在指针处打开字号 / 偏移调节浮层（夹到视口内，不被窗口边缘裁掉）
  const openLyricsContextMenuAt = useCallback(
    (clientX: number, clientY: number) => {
      const MENU_W = 236
      const MENU_H =
        (isImmersiveRef.current ? 204 : 176) + (IMMERSIVE_STYLE_OPTIONS.length > 2 ? 40 : 0)
      setFontMenu({
        x: Math.max(8, Math.min(clientX, window.innerWidth - MENU_W - 8)),
        y: Math.max(8, Math.min(clientY, window.innerHeight - MENU_H - 8)),
      })
    },
    [isImmersiveRef]
  )

  const handleLyricsContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      openLyricsContextMenuAt(e.clientX, e.clientY)
    },
    [openLyricsContextMenuAt]
  )

  // 沉浸歌词整屏覆盖窗口（Aura 始终处于这一形态）：在 window 捕获阶段兜底处理整屏右键，
  // 避免个别子控件拦截冒泡、或 React 合成事件在跨 portal 边界时漏触发；
  // 菜单自身、窗口系统三键等不在沉浸根内的区域不受影响。
  useEffect(() => {
    if (!isImmersive && !directExitToClose) return
    const onWindowContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return
      const target = e.target as HTMLElement | null
      if (!target || typeof target.closest !== 'function') return
      if (!target.closest('[data-lyrics-mode="immersive"]')) return
      e.preventDefault()
      e.stopPropagation()
      openLyricsContextMenuAt(e.clientX, e.clientY)
    }
    window.addEventListener('contextmenu', onWindowContextMenu, true)
    return () => window.removeEventListener('contextmenu', onWindowContextMenu, true)
  }, [isImmersive, directExitToClose, openLyricsContextMenuAt])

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
        <button
          type="button"
          onClick={handleClose}
          className="mt-4 px-4 py-2 rounded-full bg-white/5 hover:bg-white/10 text-sm dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.97]"
        >
          返回
        </button>
      </div>
    )
  }

  const songDuration = (duration && duration > 0 ? duration : currentSong.duration) || 0

  /** 标准歌词界面的简洁字号调节：只保留一个减号和一个加号，正常 / 沉浸模式共用 */
  const renderFontSizeControls = (variant: 'classic' | 'flat' | 'wild' | 'apple' | 'normal') => {
    const isWild = variant === 'wild'
    const isApple = variant === 'apple'
    // 样式 1：拆成两个与右上角退出键同尺寸、同材质的独立圆形玻璃按钮
    if (variant === 'classic') {
      const classicBtnClass =
        'lyrics-classic-font-btn dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] lg-glass relative flex h-9 w-9 items-center justify-center rounded-full border border-white/20 p-0 text-white/90 transition-[background-color,border-color,color,transform] duration-150 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60 disabled:opacity-30 disabled:pointer-events-none'
      return (
        <div data-no-drag className="lyrics-classic-font-controls flex items-center gap-2">
          <Tooltip label="缩小歌词">
            <button
              type="button"
              data-no-drag
              aria-label="缩小歌词"
              disabled={lyricFontSize <= MIN_LYRIC_FONT_SIZE}
              onClick={() => changeLyricFontSize(lyricFontSize - 2)}
              className={classicBtnClass}
            >
              <Minus size={16} />
            </button>
          </Tooltip>
          <Tooltip label="放大歌词">
            <button
              type="button"
              data-no-drag
              aria-label="放大歌词"
              disabled={lyricFontSize >= MAX_LYRIC_FONT_SIZE}
              onClick={() => changeLyricFontSize(lyricFontSize + 2)}
              className={classicBtnClass}
            >
              <Plus size={16} />
            </button>
          </Tooltip>
        </div>
      )
    }
    const btnClass = isApple
      ? // Apple 6/7：与左侧「隐藏 / 添加歌单」同尺寸同材质的两个独立圆形按钮
        'm3-state gravity-press h-7 w-7 flex items-center justify-center rounded-full border bg-white/[0.06] hover:bg-white/[0.16] text-white/90 hover:text-white transition-colors duration-200 disabled:opacity-30 disabled:pointer-events-none'
      : cn(
          'hit-expand-y [--hit-expand:6px] w-8 h-8 flex items-center justify-center dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] disabled:opacity-30 disabled:pointer-events-none',
          isWild
            ? // 样式4：与平面海报一致的方块反馈，悬停 / 按下不再出现圆形底色
              'rounded-none hover:text-white active:bg-white/25'
            : 'rounded-full hover:text-white'
        )
    return (
      <div
        data-no-drag
        className={cn(
          'relative flex items-center transition-colors duration-300',
          variant === 'flat' && 'gap-0.5 rounded-full border border-white/20 p-1 bg-black/20',
          // 样式4：彻底去掉字号控件外圈亮框与内边距，只保留裸图标按钮
          isWild && 'gap-1 p-0',
          isApple && 'lyrics-apple-font-control',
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
            <Minus size={isApple ? 13 : 15} />
          </button>
        </Tooltip>
        {!isApple && <span aria-hidden="true" className="w-px h-4 bg-white/10" />}
        <Tooltip label="放大歌词">
          <button
            type="button"
            data-no-drag
            aria-label="放大歌词"
            disabled={lyricFontSize >= MAX_LYRIC_FONT_SIZE}
            onClick={() => changeLyricFontSize(lyricFontSize + 2)}
            className={btnClass}
          >
            <Plus size={isApple ? 13 : 15} />
          </button>
        </Tooltip>
      </div>
    )
  }

  /**
   * 沉浸歌词共用的右上角退出按钮：所有样式固定在同一位置。
   * 歌词样式统一在歌词区域右键菜单中切换，界面内不再常驻样式切换按钮。
   */
  const renderImmersiveTopControls = (surface: 'glass' | 'flat' | 'apple', extraClass?: string) => {
    const flat = surface === 'flat'
    const apple = surface === 'apple'
    return (
      <div
        data-no-drag
        className={cn(
          'lyrics-immersive-top-controls lyrics-flat-top-controls absolute right-6 top-5 z-30 flex items-center gap-2',
          extraClass
        )}
      >
        <Tooltip
          label={
            directExitToClose ? (immersiveExitLabel ?? '退出全屏歌词 (Esc)') : '退出全屏歌词 (Esc)'
          }
          side="bottom"
          align="right"
        >
          <button
            type="button"
            data-no-drag
            onClick={directExitToClose ? handleClose : handleExitImmersive}
            aria-label={
              directExitToClose ? (immersiveExitAriaLabel ?? '退出全屏歌词') : '退出全屏歌词'
            }
            className={cn(
              'lyrics-immersive-exit flex h-9 w-9 items-center justify-center rounded-full p-0 text-white/90 transition-[background-color,border-color,color,transform] duration-150 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60',
              apple
                ? 'lyrics-apple-exit dock-hover-scale [--dock-hover-scale:1.08] [--dock-press-scale:0.9]'
                : cn(
                    'dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96]',
                    flat ? 'border bg-black/20' : 'lg-glass border border-white/20'
                  )
            )}
          >
            <LyricsFullscreenIcon direction="exit" size={16} />
          </button>
        </Tooltip>
      </div>
    )
  }

  /** 歌词滚动区：正常歌词页与沉浸全屏共用同一套 DOM 引用 / 滚轮 / 点击 / 右键逻辑 */
  const renderLyricsPane = (variant: LyricsPaneVariant) => (
    <LyricsPane
      variant={variant}
      lyricsContainerRef={scroll.lyricsContainerRef}
      contentRef={scroll.contentRef}
      currentLineRef={scroll.currentLineRef}
      lineIndex={lines.lineIndex}
      focusLineIndex={lines.activeFocusIndex}
      lyricLines={lines.lyricLines}
      unsyncedLyrics={lines.unsyncedLyrics}
      lyricNotice={lines.lyricNotice}
      lyricsFading={lines.lyricsFading}
      isLoading={lines.isLoading}
      isUserScrolling={scroll.isUserScrolling}
      isPlaying={isPlaying}
      lyricFontSize={lyricFontSize}
      style2Viewport={scroll.style2Viewport}
      flatPalette={paneFallback.flatPalette}
      immersiveAccent={paneFallback.immersiveAccent}
      immersiveAccentGlow={paneFallback.immersiveAccentGlow}
      immersiveAccentText={paneFallback.immersiveAccentText}
      primaryColor={displayPrimaryColor}
      onContextMenu={handleLyricsContextMenu}
      onWheel={scroll.handleWheel}
      onLyricClick={scroll.handleLyricClick}
      onResumeFollow={scroll.handleResumeFollow}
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
      lyricFontSize={lyricFontSize}
      lyricOffsetMs={lines.lyricOffsetMs}
      songPath={songPath ?? undefined}
      onClose={() => setFontMenu(null)}
      onExitImmersive={directExitToClose ? handleClose : handleExitImmersive}
      onEnterImmersive={handleEnterImmersive}
      onChangeStyle={changeImmersiveStyle}
      onChangeFontSize={changeLyricFontSize}
    />
  )

  const renderImmersiveActions = (compact = false, flat = false, showLike = true) => (
    <LyricsActionButtons
      songPath={currentSong.path}
      isLiked={isLiked}
      isHidden={isHidden}
      accent={immersiveAccent}
      compact={compact}
      flat={flat}
      showLike={showLike}
    />
  )

  // ---- 沉浸全屏歌词：portal 挂到 body，真正覆盖整个窗口（侧栏 + 底栏） ----
  // 用 portal 而不是留在 main 内，是因为视图入场动画的 transform 会把 fixed 子元素
  // 的定位基准变成 main 区域，无法盖住左侧栏。
  if (isImmersive || directExitToClose) {
    // 样式 6–10（Apple 原生歌词）走 Pro-only 的 @lyrics-apple 入口；标准构建解析为返回 null 的占位
    if (immersiveStyle.startsWith('apple-')) {
      const appleCssVariant: AppleCssVariant =
        immersiveStyle === 'apple-css-2'
          ? IS_PRO_EDITION
            ? '6-2-clean'
            : '6-2'
          : immersiveStyle === 'apple-css-611'
            ? '6-1-1'
            : immersiveStyle === 'apple-css-612'
              ? '6-1-2'
              : '6-1'
      const appleTokenVariant: AppleTokenVariant =
        immersiveStyle === 'apple-token-72' ? '7-2' : '7-1'
      const appleProps: LyricsAppleImmersiveProps = {
        styleNumber: getImmersiveLyricsStyleNumber(
          immersiveStyle
        ) as LyricsAppleImmersiveProps['styleNumber'],
        appleCssVariant,
        appleTokenVariant,
        palette: flatPalette,
        accent: immersiveAccent,
        styleVars: immersiveVars,
        coverSrc,
        title: meta.title,
        album: meta.album,
        albumRaw: meta.albumRaw,
        artist: meta.artist,
        artistNames: meta.artistNames,
        isPlaying,
        duration: songDuration,
        leaving: immersiveLeaving,
        suppressEnter: suppressImmersiveEnter,
        closing,
        lyricLines: lines.lyricLines,
        lineIndex: lines.lineIndex,
        lyricOffsetMs: lines.lyricOffsetMs,
        isLoading: lines.isLoading,
        lyricsFading: lines.lyricsFading,
        lyricFontSize,
        onExit: directExitToClose ? handleClose : handleExitImmersive,
        onContextMenu: handleLyricsContextMenu,
        onCoverClick: () => {
          void handleCoverClick()
        },
        onOpenAlbum: handleOpenAlbum,
        onOpenArtist: handleOpenArtist,
        onPrev: () => {
          void playPrevWithFeedback()
        },
        onNext: () => {
          void playNextWithFeedback()
        },
        playMode,
        onCyclePlayMode: cyclePlayMode,
        isLiked,
        onToggleLike: () => {
          void toggleSongLike(currentSong.path)
        },
        onSeek: seek,
        controls: renderFontSizeControls('apple'),
        // 喜欢按钮已移到右侧播控区，左侧快捷区不再重复渲染
        actions: renderImmersiveActions(true, true, false),
        topControls: renderImmersiveTopControls('apple'),
        fontMenuPortal,
      }
      return createPortal(<LyricsAppleImmersive {...appleProps} />, document.body)
    }

    // 样式2（flat-fx 平面特效）/ 样式3（Windows 适配版平面）/ 样式4（狂野平面）共用独立沉浸组件
    if (immersiveStyle === 'windows' || immersiveStyle === 'flat-fx' || immersiveStyle === 'wild') {
      const isFx = immersiveStyle === 'flat-fx'
      const isWild = immersiveStyle === 'wild'
      const immersiveProps = {
        palette: flatPalette,
        accent: immersiveAccent,
        styleVars: immersiveVars,
        coverSrc,
        title: meta.title,
        album: meta.album,
        albumRaw: meta.albumRaw,
        artist: meta.artist,
        artistNames: meta.artistNames,
        isPlaying,
        duration: songDuration,
        leaving: immersiveLeaving,
        suppressEnter: suppressImmersiveEnter,
        closing,
        onExit: directExitToClose ? handleClose : handleExitImmersive,
        onContextMenu: handleLyricsContextMenu,
        onCoverClick: () => {
          void handleCoverClick()
        },
        onOpenAlbum: handleOpenAlbum,
        onOpenArtist: handleOpenArtist,
        onPrev: () => {
          void playPrevWithFeedback()
        },
        onNext: () => {
          void playNextWithFeedback()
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
        title={meta.title}
        album={meta.album}
        albumRaw={meta.albumRaw}
        artist={meta.artist}
        artistNames={meta.artistNames}
        isPlaying={isPlaying}
        isPaused={isPaused}
        duration={songDuration}
        leaving={immersiveLeaving}
        suppressEnter={suppressImmersiveEnter}
        closing={closing}
        onExit={directExitToClose ? handleClose : handleExitImmersive}
        dockExitLabel={directExitToClose ? immersiveExitLabel : undefined}
        dockExitAriaLabel={directExitToClose ? immersiveExitAriaLabel : undefined}
        onContextMenu={handleLyricsContextMenu}
        onCoverClick={() => {
          void handleCoverClick()
        }}
        onOpenAlbum={handleOpenAlbum}
        onOpenArtist={handleOpenArtist}
        onPrev={() => {
          void playPrevWithFeedback()
        }}
        onNext={() => {
          void playNextWithFeedback()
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
      title={meta.title}
      album={meta.album}
      albumRaw={meta.albumRaw}
      artist={meta.artist}
      artistNames={meta.artistNames}
      primaryColor={displayPrimaryColor}
      styleVars={immersiveVars}
      lyricsPane={renderLyricsPane('normal')}
      fontSizeControls={renderFontSizeControls('normal')}
      fontMenuPortal={fontMenuPortal}
    />
  )
}
