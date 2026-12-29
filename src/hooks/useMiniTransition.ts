import { useCallback, useEffect, useRef, useState } from 'react'

/** 正常模式与 mini 模式切换时的淡出 / 换层时长：正常层 160ms easeOut 淡出后 170ms 换形，
 *  与 macOS 原生路径的 NATIVE_MINI_OUT_MS 保持同一节奏 */
export const MINI_SWAP_MS = 170

export type MiniPhase = 'normal' | 'entering-mini' | 'mini' | 'exiting-mini'

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(prefers-reduced-motion: reduce)')?.matches ?? false)
  )
}

/**
 * mini 模式切换的小动画状态机：
 *
 * 进入 mini：正常界面先 160ms easeOut 淡出（entering-mini）→ 170ms 换层并缩窗口 → Mini 专辑图
 *          延迟 40ms 淡入 + 340ms 弹性落位（mini）
 * 退出 mini：Mini 专辑图 140ms 淡出 / 180ms 缩小（exiting-mini）→ 恢复窗口 → 正常界面 260ms 淡入 +
 *          340ms 从 Mini 相对位置方向弹性归位（normal + enteringNormal）
 *
 * 窗口尺寸切换只在「旧界面已经淡出」的中点发生，避免露出半截被裁切的界面；
 * 动画节奏与 macOS 原生 Swift / Rust 动效参数一致，JS 只负责两个换层定时器。
 */
export function useMiniTransition() {
  const [phase, setPhase] = useState<MiniPhase>('normal')
  const [enteringNormal, setEnteringNormal] = useState(false)
  const phaseRef = useRef<MiniPhase>(phase)
  phaseRef.current = phase
  const timerRef = useRef<number | null>(null)

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  useEffect(() => clearTimer, [clearTimer])

  const applyPhase = useCallback((next: MiniPhase) => {
    phaseRef.current = next
    setPhase(next)
  }, [])

  const enterMini = useCallback(() => {
    clearTimer()
    setEnteringNormal(false)
    const current = phaseRef.current
    if (current === 'entering-mini' || current === 'mini') return
    if (current === 'exiting-mini' || prefersReducedMotion()) {
      applyPhase('mini')
      return
    }
    applyPhase('entering-mini')
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      applyPhase('mini')
    }, MINI_SWAP_MS)
  }, [applyPhase, clearTimer])

  const exitMini = useCallback(() => {
    clearTimer()
    const current = phaseRef.current
    if (current === 'normal' || current === 'exiting-mini') return
    // 还在淡出途中就取消进入：直接恢复，不进入 mini 退场流程
    if (current === 'entering-mini' || prefersReducedMotion()) {
      setEnteringNormal(false)
      applyPhase('normal')
      return
    }
    applyPhase('exiting-mini')
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      applyPhase('normal')
      setEnteringNormal(true)
    }, MINI_SWAP_MS)
  }, [applyPhase, clearTimer])

  // 切到其它视图 / 设置时立刻回到正常模式，不播退场动画
  const cancelToNormal = useCallback(() => {
    clearTimer()
    setEnteringNormal(false)
    applyPhase('normal')
  }, [applyPhase, clearTimer])

  // macOS 原生 SwiftUI Mini：主窗口与原生面板各自承担显隐，不等待隐藏 WebView 里的 CSS 换层定时器
  const enterMiniImmediate = useCallback(() => {
    clearTimer()
    setEnteringNormal(false)
    if (phaseRef.current === 'mini') return
    applyPhase('mini')
  }, [applyPhase, clearTimer])

  // enterNormal=true 供原生 Mini 退出路径驱动主窗内容的弹性归位动画（透明度仍由 NSWindow alpha 负责）
  const exitMiniImmediate = useCallback(
    (options?: { enterNormal?: boolean }) => {
      clearTimer()
      if (phaseRef.current === 'normal') {
        setEnteringNormal(false)
        return
      }
      setEnteringNormal(Boolean(options?.enterNormal))
      applyPhase('normal')
    },
    [applyPhase, clearTimer]
  )

  const finishNormalEnter = useCallback(() => {
    setEnteringNormal(false)
  }, [])

  const showMini = phase === 'mini' || phase === 'exiting-mini'
  const isMiniActive = phase === 'entering-mini' || phase === 'mini'

  return {
    phase,
    enteringNormal,
    showMini,
    /** 窗口是否应处于 mini 形态（透明 + 正方形）；退场淡出期间保持 mini，直到中点才恢复 */
    windowMini: showMini,
    /** 逻辑上是否已进入 mini（进入动画期间也算，避免连点重复触发） */
    isMiniActive,
    enterMini,
    exitMini,
    enterMiniImmediate,
    exitMiniImmediate,
    cancelToNormal,
    finishNormalEnter,
  }
}
