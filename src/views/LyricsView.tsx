import { Minus, Plus } from 'lucide-react'
import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react'
import type { ReactNode } from 'react'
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
import { PRIMARY_COLOR_CSS_VAR } from '../config/themes'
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
import LyricsCoverArt from '../components/player/lyrics/LyricsCoverArt'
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
import { canUseCoverMorph, shouldAnimateDetailMotion, toRectLike } from '../utils/coverMorph'
import {
  consumeLyricsEntryOrigin,
  findLyricsImmersiveCoverStage,
  findLyricsImmersiveCoverTarget,
  LYRICS_PLAYERBAR_COVER_SELECTOR,
  LYRICS_VIEW_MOTION,
  measureLyricsCoverVisual,
  planLyricsCoverMorph,
  resolveLyricsBorderRadius,
  type LyricsCoverMorphState,
  type LyricsCoverVisual,
} from '../utils/lyricsEntryMotion'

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

  const usesClassicStageStyle = immersiveStyle === 'classic' || immersiveStyle === 'vinyl'

  // 沉浸模式的强调色从专辑主色提亮得到（无封面 / 灰阶封面时：样式 1 / 11 回退中性银白，其余回退主题色），
  // 让线条、光晕、当前歌词高亮都和当前专辑封面联动。
  const fallbackAccent = usesClassicStageStyle ? CLASSIC_NEUTRAL_ACCENT : primaryColor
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
    const neutralFallback = usesClassicStageStyle ? CLASSIC_NEUTRAL_ACCENT : primaryColor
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
  }, [isFxScene, primaryColor, usesClassicStageStyle])

  // 歌词页封面是 280×280，coverStore 里的 200px 图会被放大而发糊：
  // 单独取 512px 高清档，拿到前先用 200px 顶上（避免空白闪烁）
  const hdCoverPath = currentSong
    ? resolveAlbumCoverPath(albumKeyOfSong(currentSong), currentSong.path)
    : undefined
  const { cover: hdCover, isSettled: hdCoverSettled } = useSongCover(hdCoverPath, 'xlarge')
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

  // 歌词一 P4：切歌时等当前歌曲的高清封面落定后一次性换图，避免先淡入 200px 低清、
  // 再淡入一次 512px 高清造成二次过渡；等待期间保留上一首已显示的封面（不提前切到低清）。
  const classicCoverHoldRef = useRef<string | null>(null)
  const classicCoverHoldActiveRef = useRef(false)
  let classicCoverSrc = coverSrc
  if (usesClassicStageStyle && currentSong) {
    if (!classicCoverHoldActiveRef.current) {
      classicCoverHoldActiveRef.current = true
      classicCoverHoldRef.current = coverSrc
    }
    const coverLoadSettled = hdCoverSettled && coverStorePath === songPath && !coverStoreLoading
    if (hdCover || coverLoadSettled) {
      classicCoverSrc = rawCover
      classicCoverHoldRef.current = rawCover
    } else {
      classicCoverSrc = classicCoverHoldRef.current
    }
  } else {
    classicCoverHoldActiveRef.current = false
  }

  // isPaused 直接派生自 isPlaying，无需独立 state（避免额外渲染）
  const isPaused = !isPlaying

  // ---- 进出过渡：播放栏左下角封面 ↔ 普通歌词页 280px 封面共享元素 FLIP ----
  // 目标封面在 overlay 飞行期间隐藏，落定同一帧再露出，避免双封面重影或空帧闪烁。
  const normalCoverRef = useRef<HTMLButtonElement | null>(null)
  const morphOverlayRef = useRef<HTMLDivElement | null>(null)
  const morphAnimRef = useRef<Animation | null>(null)
  const hiddenCoverRef = useRef<HTMLElement | null>(null)
  const closingRef = useRef(false)
  const coverMorphRef = useRef<LyricsCoverMorphState | null>(null)
  const didEnterMotionRef = useRef(false)
  const [entering, setEntering] = useState(false)
  const [coverMorph, setCoverMorph] = useState<LyricsCoverMorphState | null>(null)
  const [immersiveCoverMorph, setImmersiveCoverMorph] = useState<LyricsCoverMorphState | null>(null)
  // 本次打开歌词时如果高清封面还在路上：在它就绪前禁用 CrossfadeImage 淡入，
  // 高清图到达时直接替换降级图，避免落地后再来一次 460ms 淡入而被感知成「加载一下、糊一下」。
  // 只约束本次打开的初始歌曲；歌词页内后续切歌仍保留正常的新旧封面淡入。
  const entryHdPathRef = useRef<string | undefined>(hdCoverPath)
  const [entryCoverGuard, setEntryCoverGuard] = useState(
    () => Boolean(hdCoverPath) && !hdCoverSettled
  )
  // 首帧即用路径与 settle 状态派生，避免切歌/就绪后的第一个提交仍带着旧的 disableFade
  // 把新封面直接单层替换掉；effect 只负责把一次性状态收敛掉。
  const entryCoverInstant =
    entryCoverGuard && hdCoverPath === entryHdPathRef.current && !hdCoverSettled
  useEffect(() => {
    if (!entryCoverGuard) return
    if (hdCoverPath !== entryHdPathRef.current || hdCoverSettled) {
      setEntryCoverGuard(false)
    }
  }, [entryCoverGuard, hdCoverPath, hdCoverSettled])
  const coverDisableFade =
    Boolean(coverMorph) || Boolean(immersiveCoverMorph) || entering || entryCoverInstant

  // ---- 退场：先播完淡出动画（普通页含封面反向飞行）再真正卸载 ----
  const [closing, setClosing] = useState(false)
  const closeTimerRef = useRef<number | null>(null)

  const releaseHiddenCover = useCallback(() => {
    hiddenCoverRef.current?.classList.remove('motion-cover-hidden')
    hiddenCoverRef.current = null
  }, [])

  const cancelMorphAnimation = useCallback(() => {
    const anim = morphAnimRef.current
    if (anim) {
      anim.onfinish = null
      anim.cancel()
      morphAnimRef.current = null
    }
    releaseHiddenCover()
  }, [releaseHiddenCover])

  // ---- 普通歌词页 ↔ 全屏沉浸歌词：共享封面覆盖层 ----
  // 进入：普通 280px 封面飞到沉浸层封面落点（暂停态含缩放/倾角）；退出：从沉浸封面飞回普通页大封面。
  // 全程隐藏目标真封面，overlay 落定同一帧再露出，避免双封面重影或空帧。
  const immersiveMorphOverlayRef = useRef<HTMLDivElement | null>(null)
  const immersiveMorphAnimRef = useRef<Animation | null>(null)
  const immersiveMorphStageRef = useRef<HTMLElement | null>(null)
  const hiddenNormalCoverForImmersiveRef = useRef<HTMLElement | null>(null)
  const pendingImmersiveEnterRef = useRef<LyricsCoverVisual | null>(null)
  const pendingImmersiveExitRef = useRef<LyricsCoverVisual | null>(null)
  const immersiveCoverMorphRef = useRef<LyricsCoverMorphState | null>(null)

  const releaseImmersiveMorphHidden = useCallback(() => {
    immersiveMorphStageRef.current?.classList.remove('motion-cover-hidden')
    immersiveMorphStageRef.current = null
    hiddenNormalCoverForImmersiveRef.current?.classList.remove('motion-cover-hidden')
    hiddenNormalCoverForImmersiveRef.current = null
  }, [])

  const cancelImmersiveMorphAnimation = useCallback(() => {
    const anim = immersiveMorphAnimRef.current
    if (anim) {
      anim.onfinish = null
      anim.cancel()
      immersiveMorphAnimRef.current = null
    }
    releaseImmersiveMorphHidden()
    immersiveCoverMorphRef.current = null
    setImmersiveCoverMorph(null)
  }, [releaseImmersiveMorphHidden])

  const handleEnterImmersiveWithMorph = useCallback(() => {
    pendingImmersiveEnterRef.current = null
    if (!directExitToClose && canUseCoverMorph()) {
      const sourceEl = normalCoverRef.current
      if (sourceEl) {
        // 打开歌词的入场覆盖层还没落定就点全屏：先取消旧覆盖层，直接以普通大封面当前位置作为新起点
        if (coverMorphRef.current || morphAnimRef.current) {
          cancelMorphAnimation()
          coverMorphRef.current = null
          setCoverMorph(null)
        }
        const source = measureLyricsCoverVisual(sourceEl, '24px')
        if (source) pendingImmersiveEnterRef.current = source
      }
    }
    handleEnterImmersive()
  }, [cancelMorphAnimation, directExitToClose, handleEnterImmersive])

  const handleExitImmersiveWithMorph = useCallback(() => {
    if (directExitToClose) {
      handleExitImmersive()
      return
    }
    if (isImmersiveRef.current && immersiveLeavingRef.current) return
    if (!canUseCoverMorph()) {
      handleExitImmersive()
      return
    }
    const target = findLyricsImmersiveCoverTarget()
    if (!target) {
      handleExitImmersive()
      return
    }
    if (immersiveCoverMorphRef.current || immersiveMorphAnimRef.current) {
      cancelImmersiveMorphAnimation()
    } else {
      releaseImmersiveMorphHidden()
    }
    const stage = findLyricsImmersiveCoverStage(target)
    // 先隐藏舞台再量尺寸：隐藏态会停掉播放/暂停弹跳动画，量到的是稳定落点
    stage.classList.add('motion-cover-hidden')
    const from = measureLyricsCoverVisual(target, '32px')
    if (!from) {
      stage.classList.remove('motion-cover-hidden')
      handleExitImmersive()
      return
    }
    immersiveMorphStageRef.current = stage
    pendingImmersiveExitRef.current = from
    handleExitImmersive()
  }, [
    cancelImmersiveMorphAnimation,
    directExitToClose,
    handleExitImmersive,
    immersiveLeavingRef,
    isImmersiveRef,
    releaseImmersiveMorphHidden,
  ])

  // 沉浸层挂载后测量真实目标封面并启动进入覆盖层（同一帧隐藏目标，避免闪真封面）
  useLayoutEffect(() => {
    const origin = pendingImmersiveEnterRef.current
    if (!origin) return
    pendingImmersiveEnterRef.current = null
    if (directExitToClose || !isImmersive || !canUseCoverMorph()) return
    const target = findLyricsImmersiveCoverTarget()
    if (!target) return
    const stage = findLyricsImmersiveCoverStage(target)
    stage.classList.add('motion-cover-hidden')
    const visual = measureLyricsCoverVisual(target, '32px')
    if (!visual) {
      stage.classList.remove('motion-cover-hidden')
      return
    }
    immersiveMorphStageRef.current = stage
    const nextMorph: LyricsCoverMorphState = {
      direction: 'enter',
      from: origin.rect,
      to: visual.rect,
      fromBorderRadius: origin.borderRadius,
      toBorderRadius: visual.borderRadius,
      fromRotation: origin.rotation,
      toRotation: visual.rotation,
    }
    immersiveCoverMorphRef.current = nextMorph
    setImmersiveCoverMorph(nextMorph)
  }, [directExitToClose, immersiveStyle, isImmersive])

  // 退出开始后普通歌词页会垫在淡出的沉浸层下方挂载；同一帧隐藏普通封面并接管反向飞行
  useLayoutEffect(() => {
    const origin = pendingImmersiveExitRef.current
    if (!origin) return
    if (!immersiveLeaving) {
      pendingImmersiveExitRef.current = null
      releaseImmersiveMorphHidden()
      return
    }
    pendingImmersiveExitRef.current = null
    const normalEl = normalCoverRef.current
    if (!normalEl || !canUseCoverMorph()) {
      releaseImmersiveMorphHidden()
      return
    }
    normalEl.classList.add('motion-cover-hidden')
    hiddenNormalCoverForImmersiveRef.current = normalEl
    const target = measureLyricsCoverVisual(normalEl, '24px')
    if (!target) {
      releaseImmersiveMorphHidden()
      return
    }
    const nextMorph: LyricsCoverMorphState = {
      direction: 'leave',
      from: origin.rect,
      to: target.rect,
      fromBorderRadius: origin.borderRadius,
      toBorderRadius: target.borderRadius,
      fromRotation: origin.rotation,
      toRotation: target.rotation,
    }
    immersiveCoverMorphRef.current = nextMorph
    setImmersiveCoverMorph(nextMorph)
  }, [immersiveLeaving, releaseImmersiveMorphHidden])

  const handleClose = useCallback(() => {
    // Aura（directExitToClose）：退出整段编排由外层 AuraRoot 承担（幕布盖住歌词 → 窗口缩回 →
    // 袖卡收束成 Mini），歌词内部不再先淡出等待，否则会先闪一帧空背景再接回小窗
    if (directExitToClose) {
      onClose()
      return
    }
    if (closingRef.current) return
    closingRef.current = true
    setClosing(true)
    setEntering(false)
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }

    let morphStarted = false
    const playerCover =
      typeof document !== 'undefined'
        ? document.querySelector<HTMLElement>(LYRICS_PLAYERBAR_COVER_SELECTOR)
        : null
    const lyricsCover = normalCoverRef.current
    if (
      !isImmersiveRef.current &&
      playerCover &&
      lyricsCover &&
      shouldAnimateDetailMotion() &&
      canUseCoverMorph()
    ) {
      const fromRect = lyricsCover.getBoundingClientRect()
      const targetRect = playerCover.getBoundingClientRect()
      if (
        fromRect.width > 0 &&
        fromRect.height > 0 &&
        targetRect.width > 0 &&
        targetRect.height > 0
      ) {
        // 打开动画尚未结束时立即关闭：取消正向 overlay，从歌词封面位置反向飞回底栏
        cancelMorphAnimation()
        lyricsCover.classList.add('motion-cover-hidden')
        hiddenCoverRef.current = lyricsCover
        const nextMorph: LyricsCoverMorphState = {
          direction: 'leave',
          from: toRectLike(fromRect),
          to: toRectLike(targetRect),
          fromBorderRadius: resolveLyricsBorderRadius(lyricsCover, '24px'),
          toBorderRadius: resolveLyricsBorderRadius(playerCover, '12px'),
        }
        coverMorphRef.current = nextMorph
        setCoverMorph(nextMorph)
        morphStarted = true
      }
    }

    const duration = morphStarted
      ? LYRICS_VIEW_MOTION.cover.leaveMs
      : LYRICS_VIEW_MOTION.content.fadeOutMs
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      onClose()
    }, duration)
  }, [cancelMorphAnimation, directExitToClose, isImmersiveRef, onClose])

  // 首次挂载：消费打开前抓取的底栏封面位置，把普通歌词页封面从底栏位置飞到左侧大封面
  useLayoutEffect(() => {
    if (didEnterMotionRef.current) return
    didEnterMotionRef.current = true
    const origin = consumeLyricsEntryOrigin()
    if (!origin) return
    if (isImmersiveRef.current) return
    if (!shouldAnimateDetailMotion() || !canUseCoverMorph()) return
    const coverEl = normalCoverRef.current
    if (!coverEl) return
    const rect = coverEl.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    coverEl.classList.add('motion-cover-hidden')
    hiddenCoverRef.current = coverEl
    setEntering(true)
    const nextMorph: LyricsCoverMorphState = {
      direction: 'enter',
      from: origin.rect,
      to: toRectLike(rect),
      fromBorderRadius: origin.borderRadius,
      toBorderRadius: resolveLyricsBorderRadius(coverEl, '24px'),
    }
    coverMorphRef.current = nextMorph
    setCoverMorph(nextMorph)
  }, [isImmersiveRef])

  // 进入沉浸歌词或组件卸载时，取消未完成的普通页封面覆盖层，避免状态遗留到下次退出全屏
  useEffect(() => {
    if (!isImmersive || !coverMorph) return
    cancelMorphAnimation()
    coverMorphRef.current = null
    setCoverMorph(null)
  }, [isImmersive, coverMorph, cancelMorphAnimation])

  useEffect(() => {
    if (!entering) return
    const timer = window.setTimeout(
      () => setEntering(false),
      LYRICS_VIEW_MOTION.content.enterMs + LYRICS_VIEW_MOTION.content.enterDelayMs + 80
    )
    return () => window.clearTimeout(timer)
  }, [entering])

  // 执行 WAAPI FLIP overlay 动画；结束后同一帧隐藏 overlay 并露出真实封面
  useLayoutEffect(() => {
    const morph = coverMorph
    if (!morph) return
    const overlay = morphOverlayRef.current
    if (!overlay || !canUseCoverMorph()) {
      releaseHiddenCover()
      coverMorphRef.current = null
      setCoverMorph(null)
      return
    }
    const isEnter = morph.direction === 'enter'
    const duration = isEnter ? LYRICS_VIEW_MOTION.cover.enterMs : LYRICS_VIEW_MOTION.cover.leaveMs
    const easing = isEnter
      ? LYRICS_VIEW_MOTION.cover.enterEasing
      : LYRICS_VIEW_MOTION.cover.leaveEasing
    // 覆盖层按起止矩形中较大的尺寸布局，放大/缩小始终 <=1 倍，避免 48px 小层被 scale 放大发糊
    const frames: Keyframe[] = planLyricsCoverMorph(morph).frames.map((frame) => ({ ...frame }))

    let finished = false
    let fallbackTimer = 0
    let anim: Animation | null = null
    const finish = () => {
      if (finished) return
      finished = true
      window.clearTimeout(fallbackTimer)
      if (morphAnimRef.current === anim) morphAnimRef.current = null
      // 同一帧先隐藏 overlay，再露出真实封面，避免空覆盖层闪一帧
      overlay.style.visibility = 'hidden'
      releaseHiddenCover()
      if (coverMorphRef.current === morph) coverMorphRef.current = null
      setCoverMorph((current) => (current === morph ? null : current))
    }

    anim = overlay.animate(frames, { duration, easing, fill: 'both' })
    morphAnimRef.current = anim
    anim.onfinish = finish
    fallbackTimer = window.setTimeout(finish, duration + 140)

    return () => {
      window.clearTimeout(fallbackTimer)
      if (anim) {
        anim.onfinish = null
        anim.cancel()
      }
      if (morphAnimRef.current === anim) morphAnimRef.current = null
    }
  }, [coverMorph, releaseHiddenCover])

  // 普通歌词页 ↔ 全屏歌词的共享封面覆盖层：与普通页↔底栏使用同一套逆放大布局与时长
  useLayoutEffect(() => {
    const morph = immersiveCoverMorph
    if (!morph) return
    const overlay = immersiveMorphOverlayRef.current
    if (!overlay || !canUseCoverMorph()) {
      releaseImmersiveMorphHidden()
      immersiveCoverMorphRef.current = null
      setImmersiveCoverMorph(null)
      return
    }
    const isEnter = morph.direction === 'enter'
    const duration = isEnter ? LYRICS_VIEW_MOTION.cover.enterMs : LYRICS_VIEW_MOTION.cover.leaveMs
    const easing = isEnter
      ? LYRICS_VIEW_MOTION.cover.enterEasing
      : LYRICS_VIEW_MOTION.cover.leaveEasing
    const frames: Keyframe[] = planLyricsCoverMorph(morph).frames.map((frame) => ({ ...frame }))

    let finished = false
    let fallbackTimer = 0
    let anim: Animation | null = null
    const finish = () => {
      if (finished) return
      finished = true
      window.clearTimeout(fallbackTimer)
      if (immersiveMorphAnimRef.current === anim) immersiveMorphAnimRef.current = null
      overlay.style.visibility = 'hidden'
      releaseImmersiveMorphHidden()
      if (immersiveCoverMorphRef.current === morph) immersiveCoverMorphRef.current = null
      setImmersiveCoverMorph((current) => (current === morph ? null : current))
    }

    anim = overlay.animate(frames, { duration, easing, fill: 'both' })
    immersiveMorphAnimRef.current = anim
    anim.onfinish = finish
    fallbackTimer = window.setTimeout(finish, duration + 140)

    return () => {
      window.clearTimeout(fallbackTimer)
      if (anim) {
        anim.onfinish = null
        anim.cancel()
      }
      if (immersiveMorphAnimRef.current === anim) immersiveMorphAnimRef.current = null
    }
  }, [immersiveCoverMorph, releaseImmersiveMorphHidden])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current)
      const anim = morphAnimRef.current
      if (anim) {
        anim.onfinish = null
        anim.cancel()
        morphAnimRef.current = null
      }
      releaseHiddenCover()
      const immersiveAnim = immersiveMorphAnimRef.current
      if (immersiveAnim) {
        immersiveAnim.onfinish = null
        immersiveAnim.cancel()
        immersiveMorphAnimRef.current = null
      }
      pendingImmersiveEnterRef.current = null
      pendingImmersiveExitRef.current = null
      releaseImmersiveMorphHidden()
    }
  }, [releaseHiddenCover, releaseImmersiveMorphHidden])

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
      if (!immersiveLeavingRef.current) handleExitImmersiveWithMorph()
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
    closing ? 'opacity-0 pointer-events-none' : 'opacity-100',
    entering && !closing && 'lyrics-normal-entering'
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
            onClick={directExitToClose ? handleClose : handleExitImmersiveWithMorph}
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
      onExitImmersive={directExitToClose ? handleClose : handleExitImmersiveWithMorph}
      onEnterImmersive={handleEnterImmersiveWithMorph}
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
  let immersivePortal: ReactNode = null
  if (isImmersive || directExitToClose) {
    // 样式 6–10（Apple 原生歌词）走 Pro-only 的 @lyrics-apple 入口；标准构建解析为返回 null 的占位
    if (immersiveStyle.startsWith('apple-')) {
      // 样式 6 统一落到定稿变体 62B6（6.8° 后仰 + 0.8% 字顶微涌 + 3 字小黏带），Pro / 标准版一致
      const appleCssVariant: AppleCssVariant = '6-1-2b6'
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
        onExit: directExitToClose ? handleClose : handleExitImmersiveWithMorph,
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
      immersivePortal = createPortal(<LyricsAppleImmersive {...appleProps} />, document.body)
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
        onExit: directExitToClose ? handleClose : handleExitImmersiveWithMorph,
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
      immersivePortal = createPortal(
        isFx ? (
          <LyricsWindowsImmersive variant="fx" {...immersiveProps} />
        ) : isWild ? (
          <LyricsWildImmersive {...immersiveProps} variantKey="a" />
        ) : (
          <LyricsFlatImmersive {...immersiveProps} />
        ),
        document.body
      )
    } else if (!immersiveStyle.startsWith('apple-')) {
      immersivePortal = createPortal(
        <LyricsClassicImmersive
          variant={immersiveStyle === 'vinyl' ? 'vinyl' : 'lightfield'}
          accent={immersiveAccent}
          accentGlow={immersiveAccentGlow}
          accentSoft={immersiveAccentSoft}
          styleVars={immersiveVars}
          fieldAccent={decorAccent}
          bgColor={bgColor}
          coverSrc={classicCoverSrc}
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
          topControls={renderImmersiveTopControls('glass')}
          fontMenuPortal={fontMenuPortal}
        />,
        document.body
      )
    }
  }

  const coverMorphPortal =
    coverMorph && typeof document !== 'undefined'
      ? (() => {
          const plan = planLyricsCoverMorph(coverMorph)
          return createPortal(
            <div
              ref={morphOverlayRef}
              aria-hidden="true"
              data-lyrics-cover-morph={coverMorph.direction}
              className="lyrics-cover-morph"
              style={{
                left: plan.layout.left,
                top: plan.layout.top,
                width: plan.layout.width,
                height: plan.layout.height,
                borderRadius: plan.layoutBorderRadius,
              }}
            >
              <LyricsCoverArt
                coverSrc={coverSrc}
                title={meta.title}
                imageClassName="absolute inset-0 h-full w-full object-cover"
                placeholderIconClassName="w-3/5 h-3/5 text-zinc-700"
                disableFade
              />
            </div>,
            document.body
          )
        })()
      : null

  const immersiveCoverMorphPortal =
    immersiveCoverMorph && typeof document !== 'undefined'
      ? (() => {
          const plan = planLyricsCoverMorph(immersiveCoverMorph)
          return createPortal(
            <div
              ref={immersiveMorphOverlayRef}
              aria-hidden="true"
              data-lyrics-immersive-cover-morph={immersiveCoverMorph.direction}
              className="lyrics-cover-morph"
              style={{
                left: plan.layout.left,
                top: plan.layout.top,
                width: plan.layout.width,
                height: plan.layout.height,
                borderRadius: plan.layoutBorderRadius,
              }}
            >
              <LyricsCoverArt
                coverSrc={coverSrc}
                title={meta.title}
                imageClassName="absolute inset-0 h-full w-full object-cover"
                placeholderIconClassName="w-3/5 h-3/5 text-zinc-700"
                disableFade
              />
            </div>,
            document.body
          )
        })()
      : null

  // 退出沉浸歌词的 140ms 淡出期间，普通歌词页垫在下方提前挂载，让封面共享层有真实落点；
  // 此时先用等宽占位避免两套 LyricsPane 同时挂到同一组滚动 ref；沉浸层卸载后再换回真歌词。
  const normalUnderImmersionLeaving = isImmersive && immersiveLeaving && !directExitToClose
  const showNormalLayout = !directExitToClose && (!isImmersive || immersiveLeaving)
  const normalLyricsPane = normalUnderImmersionLeaving ? (
    <div className="min-w-0 flex-1" aria-hidden="true" />
  ) : (
    renderLyricsPane('normal')
  )
  const normalLayout = showNormalLayout ? (
    <LyricsNormalLayout
      rootClassName={rootClassName}
      bgColor={bgColor}
      usesThemeBackground={usesThemeBackground}
      backgroundKind={backgroundKind}
      backgroundMode={backgroundMode}
      accent={immersiveAccent}
      onContextMenu={handleLyricsContextMenu}
      onEnterImmersive={handleEnterImmersiveWithMorph}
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
      coverDisableFade={coverDisableFade}
      lyricsPane={normalLyricsPane}
      fontSizeControls={renderFontSizeControls('normal')}
      fontMenuPortal={fontMenuPortal}
      coverButtonRef={normalCoverRef}
    />
  ) : null

  return (
    <>
      {normalLayout}
      {immersivePortal}
      {showNormalLayout ? coverMorphPortal : null}
      {immersiveCoverMorphPortal}
    </>
  )
}
