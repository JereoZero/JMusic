import { useCallback, useEffect, useRef, useState } from 'react'

/** 脉冲环动画时长（与 styles/base/utilities.css 的 pb-ring-* 保持一致） */
const FLASH_MS = 480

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
 * 用法：
 * ```tsx
 * const { flashClass, trigger } = usePressFlash()
 * <button className={cn('pb-btn', flashClass('prev'))} onClick={() => { trigger('prev'); ... }} />
 * ```
 */
export function usePressFlash() {
  const [flash, setFlash] = useState<FlashState | null>(null)
  const timerRef = useRef<number | null>(null)

  const trigger = useCallback((key: string) => {
    setFlash((prev) => ({ key, seq: (prev?.seq ?? 0) + 1 }))
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setFlash(null)
    }, FLASH_MS)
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

  return { flashClass, trigger }
}
