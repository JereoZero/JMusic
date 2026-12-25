import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'

/** 脉冲环默认动画时长（与 styles/base/utilities.css 的 pb-ring-* fallback 保持一致） */
const DEFAULT_FLASH_MS = 480
/** 脉冲环默认扩散半径（与 styles/base/utilities.css 的 pb-ring-* fallback 保持一致） */
const DEFAULT_RING_SIZE_PX = 18

export interface PressFlashOptions {
  /** 当前控件的脉冲动画时长（ms），缺省 480 */
  durationMs?: number
  /** 当前控件的脉冲环最终扩散半径（px），缺省 18 */
  ringSizePx?: number
}

function normalizePositive(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

interface FlashState {
  key: string
  seq: number
}

/**
 * 底栏按钮的「点击脉冲环」。
 *
 * `.pb-btn:active` 只在鼠标按住期间有反馈，一次快速点击往往看不出来。
 * 这里在点击瞬间给按钮加 `is-flash-a` / `is-flash-b`，由 CSS 播放一圈向外
 * 扩散的主题色脉冲；a/b 两套**内容完全相同**的关键帧交替使用，是因为同名
 * 动画在元素上不会重启，连续点击必须换名字才能重新播放。
 *
 * 时长/环径默认值与 CSS fallback 一致；需要单独调参的控件可传 options，
 * 只有显式传入的项才会输出 `--press-flash-*` 内联变量，不影响其他控件。
 *
 * 用法：
 * ```tsx
 * const { flashClass, flashStyle, trigger } = usePressFlash()
 * <button
 *   className={cn('pb-btn', flashClass('prev'))}
 *   style={flashStyle}
 *   onClick={() => { trigger('prev'); ... }}
 * />
 * ```
 */
export function usePressFlash(options: PressFlashOptions = {}) {
  const [flash, setFlash] = useState<FlashState | null>(null)
  const timerRef = useRef<number | null>(null)
  const durationMs = normalizePositive(options.durationMs, DEFAULT_FLASH_MS)
  const ringSizePx = normalizePositive(options.ringSizePx, DEFAULT_RING_SIZE_PX)
  const durationRef = useRef(durationMs)
  durationRef.current = durationMs

  const trigger = useCallback((key: string) => {
    setFlash((prev) => ({ key, seq: (prev?.seq ?? 0) + 1 }))
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setFlash(null)
    }, durationRef.current)
  }, [])

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    },
    []
  )

  const flashClass = useCallback(
    (key: string) =>
      flash && flash.key === key ? (flash.seq % 2 === 0 ? 'is-flash-a' : 'is-flash-b') : undefined,
    [flash]
  )

  const flashStyle = useMemo<CSSProperties | undefined>(() => {
    const vars: Record<string, string> = {}
    if (durationMs !== DEFAULT_FLASH_MS) vars['--press-flash-duration'] = `${durationMs}ms`
    if (ringSizePx !== DEFAULT_RING_SIZE_PX) vars['--press-flash-ring-size'] = `${ringSizePx}px`
    return Object.keys(vars).length > 0 ? (vars as CSSProperties) : undefined
  }, [durationMs, ringSizePx])

  return { flashClass, flashStyle, trigger }
}
