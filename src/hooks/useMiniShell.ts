import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AnimationEvent, CSSProperties } from 'react'
import { useMiniTransition } from './useMiniTransition'
import { useMiniWindow } from './useMiniWindow'
import { restoreMiniPanels, suspendMiniPanels } from '../stores/miniPanels'
import { useUiStore } from '../stores/uiStore'
import { useOperationLogStore } from '../stores/operationLogStore'
import { loadMiniPlayerView } from '../app/viewLoaders'
import { DEFAULT_MINI_EXIT_MOTION, type MiniExitMotion } from '../utils/miniTransitionMotion'

interface MiniShellProps {
  /** 进入 mini 前收起歌词页（歌词状态由 useViewNavigation 持有） */
  closeLyrics: () => void
  /** macOS 原生 SwiftUI Mini 模式：主窗口不缩成正方形，由原生面板负责显示 */
  nativeMiniMode?: boolean
}

/**
 * 正常 / mini 双层外壳的状态机与派生渲染标记：复用 useMiniTransition（动画相位）
 * 与 useMiniWindow（窗口尺寸），负责 mini 面板挂起 / 队列面板关闭、进入 mini 预热、
 * 退场兜底定时器与正常层入场动画回调。
 *
 * 行为与原 App.tsx 保持一致。
 */
export function useMiniShell({ closeLyrics, nativeMiniMode = false }: MiniShellProps) {
  const {
    phase: miniPhase,
    enteringNormal,
    windowMini,
    isMiniActive,
    enterMini: enterMiniTransition,
    exitMini: exitMiniTransition,
    enterMiniImmediate,
    exitMiniImmediate,
    cancelToNormal,
    finishNormalEnter,
  } = useMiniTransition()

  const miniModeRef = useRef(isMiniActive)
  miniModeRef.current = isMiniActive

  // 原生 Mini 路径下正常层始终挂载：进入时给主窗内容播 180ms 缩退场，退出时播 340ms 弹性归位。
  // 透明度由 Rust/Swift 同步驱动 NSWindow.alphaValue，CSS 只负责合成层缩放与轻微位移。
  const [nativeShellOut, setNativeShellOut] = useState(false)
  // 退出 Mini 时主界面入场的方向性锚点 / 起始位移；null 时使用方向 C 的居中 + 上浮 8px
  const [normalEnterMotion, setNormalEnterMotion] = useState<MiniExitMotion | null>(null)
  const handleExitMotion = useCallback((motion: MiniExitMotion | null) => {
    setNormalEnterMotion(motion)
  }, [])

  // 原生模式锁定：如果用户在某次 Mini 已经按 React 旧路径进入后，原生模块状态才异步返回可用，
  // 不允许在 Mini 进行中把路径切到原生（否则主窗口已被缩小、窗口恢复记录会丢）；退出后再切换生效。
  // 反向（原生 true → false）代表失败回退，始终立即允许，保证不卡死。
  const nativeModeLatchRef = useRef(nativeMiniMode)
  if (!isMiniActive) nativeModeLatchRef.current = nativeMiniMode
  const effectiveNativeMiniMode = nativeMiniMode && (!isMiniActive || nativeModeLatchRef.current)

  // 原生 SwiftUI Mini 的显隐由独立面板负责：跳过 CSS 换层等待与窗口重排，
  // 只驱动主窗口内容的轻量合成层动效，避免隐藏 WebView 里的整页重挂载与卡顿。
  const enterMini = useCallback(() => {
    setNormalEnterMotion(null)
    if (effectiveNativeMiniMode) {
      setNativeShellOut(true)
      enterMiniImmediate()
    } else {
      enterMiniTransition()
    }
  }, [effectiveNativeMiniMode, enterMiniImmediate, enterMiniTransition])

  const exitMini = useCallback(
    (motion?: MiniExitMotion) => {
      if (effectiveNativeMiniMode) {
        setNormalEnterMotion(motion ?? null)
        setNativeShellOut(false)
        exitMiniImmediate({ enterNormal: true })
      } else {
        exitMiniTransition()
      }
    },
    [effectiveNativeMiniMode, exitMiniImmediate, exitMiniTransition]
  )

  const cancelNativeToNormal = useCallback(() => {
    setNativeShellOut(false)
    setNormalEnterMotion(null)
    cancelToNormal()
  }, [cancelToNormal])

  // 记录稳定相位切换：正常 → mini / mini → 正常（中间过渡相位不重复记）
  const previousMiniPhaseRef = useRef(miniPhase)
  useEffect(() => {
    const previous = previousMiniPhaseRef.current
    if (previous === miniPhase) return
    if (miniPhase === 'mini' && previous !== 'exiting-mini') {
      useOperationLogStore.getState().log('切换窗口模式', '正常 → Mini', undefined, {
        fields: { from: 'normal', to: 'mini' },
      })
    } else if (miniPhase === 'normal' && previous !== 'entering-mini') {
      useOperationLogStore.getState().log('切换窗口模式', 'Mini → 正常', undefined, {
        fields: { from: 'mini', to: 'normal' },
      })
    }
    previousMiniPhaseRef.current = miniPhase
  }, [miniPhase])

  // 退出 mini 后收起 mini 歌词 / 正在播放列表面板；歌词保留用户上次开关记忆，
  // 正在播放列表不跨会话记忆，下次进入 mini 时由 restoreMiniPanels() 默认收起
  useEffect(() => {
    if (miniPhase === 'normal') suspendMiniPanels()
  }, [miniPhase])

  // mini 模式没有底栏与播放队列面板：进入 mini 时一并关闭队列面板（运行时状态）
  useEffect(() => {
    if (miniPhase === 'entering-mini' || miniPhase === 'mini') {
      useUiStore.getState().setQueuePanelOpen(false)
    }
  }, [miniPhase])

  // mini 模式：窗口缩成一张专辑图大小，页面背景转透明（圆角外透出桌面）
  // 传 windowMini 而不是逻辑状态：等旧界面淡出后才缩窗口 / 退出时等 mini 淡出才恢复
  // miniReady / normalReady 保证 mini 专辑图只在窗口缩好后挂载、正常界面只在窗口恢复后入场
  const { miniReady, normalReady } = useMiniWindow(windowMini, exitMini, {
    nativeMode: effectiveNativeMiniMode,
    onExitMotion: handleExitMotion,
  })

  // 进场动画结束会回调 finishNormalEnter；动画被跳过 / 页面不可见时用定时器兜底，避免状态卡住
  useEffect(() => {
    if (!enteringNormal || !normalReady) return
    const timer = window.setTimeout(() => finishNormalEnter(), 900)
    return () => window.clearTimeout(timer)
  }, [enteringNormal, normalReady, finishNormalEnter])

  // 点击 Logo：进入 / 退出 mini 模式。进入时收起歌词页，避免两张卡片叠在主内容区。
  const handleToggleMini = useCallback(() => {
    if (miniModeRef.current) {
      exitMini()
      return
    }
    closeLyrics()
    useUiStore.getState().setQueuePanelOpen(false)
    restoreMiniPanels()
    // 先把 MiniPlayerView 的懒加载 chunk 预热起来，配合 180ms 退场窗口期隐藏首次加载耗时；
    // 原生 SwiftUI Mini 不挂载 React Mini 层，无需预热
    if (!effectiveNativeMiniMode) void loadMiniPlayerView().catch(() => {})
    enterMini()
  }, [enterMini, exitMini, closeLyrics, effectiveNativeMiniMode])

  // mini 模式下双击专辑封面 / 点击退出键：只退出，不做进入；
  // 原生 Mini 退出动作会带上 Mini 相对主窗的位置，用于方向性锚点展开。
  const handleExitMini = useCallback(
    (motion?: MiniExitMotion) => {
      exitMini(motion)
    },
    [exitMini]
  )

  // 主界面正常层入场变量：由 Mini 相对主窗口的位置决定从哪个方向展开
  const normalShellStyle = useMemo<CSSProperties>(() => {
    const motion = normalEnterMotion ?? DEFAULT_MINI_EXIT_MOTION
    return {
      '--mini-origin-x': `${(motion.originX * 100).toFixed(2)}%`,
      '--mini-origin-y': `${(motion.originY * 100).toFixed(2)}%`,
      '--mini-shift-x': `${motion.shiftX.toFixed(2)}px`,
      '--mini-shift-y': `${motion.shiftY.toFixed(2)}px`,
    } as unknown as CSSProperties
  }, [normalEnterMotion])

  // mini 层只在窗口真的缩成正方形后挂载：避免先以旧大窗口尺寸显示超大专辑图再突然缩小
  const inMiniPhase = miniPhase === 'mini' || miniPhase === 'exiting-mini'
  const showMiniLayer = inMiniPhase && miniReady
  // 正常层一回到 normal 阶段就先挂载：窗口还在恢复尺寸 / 正常界面 chunk 还在渲染时先以 hidden 预热，
  // 避免旧实现等 normalReady 后才整页挂载导致的「黑一下 + 卡一下」；恢复完成再淡入。
  // 原生 Mini 下主窗口只是隐藏，正常层保持挂载，避免返回时整页重挂载与材质/玻璃重建。
  const showNormalShell = effectiveNativeMiniMode || !inMiniPhase
  const normalShellPreparing = enteringNormal && !normalReady

  const normalShellMotion = effectiveNativeMiniMode
    ? nativeShellOut && miniPhase === 'mini'
      ? 'native-mini-shell-out'
      : enteringNormal
        ? 'mode-enter-native'
        : ''
    : miniPhase === 'entering-mini'
      ? 'mode-fade-out'
      : normalShellPreparing
        ? 'mode-enter-preparing'
        : enteringNormal
          ? 'mode-enter-normal'
          : ''

  const handleNormalShellAnimationEnd = (event: AnimationEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    if (
      event.animationName === 'normal-mode-enter' ||
      event.animationName === 'native-normal-mode-enter'
    ) {
      finishNormalEnter()
    }
  }

  return {
    miniPhase,
    isMiniActive,
    enteringNormal,
    miniReady,
    normalReady,
    exitMini,
    cancelToNormal: cancelNativeToNormal,
    handleToggleMini,
    handleExitMini,
    showMiniLayer,
    showNormalShell,
    normalShellPreparing,
    normalShellMotion,
    normalShellStyle,
    handleNormalShellAnimationEnd,
    miniModeRef,
    /** 本次 Mini 会话实际生效的原生模式（含异步/失败回退锁定） */
    nativeMiniMode: effectiveNativeMiniMode,
  }
}

export type MiniShell = ReturnType<typeof useMiniShell>
