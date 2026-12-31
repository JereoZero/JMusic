import { useCallback, useEffect, useRef, useState } from 'react'

export type ApplePlayFlash = 'a' | 'b' | null
export type ApplePlayAction = 'play' | 'pause'

/**
 * 播放 / 暂停点击反馈：每次点击在 a / b 两个同名关键帧之间交替，强制重新触发
 * SF Symbols 式三角↔双竖条形变后的 Bounce 弹动，同时驱动左侧专辑封面跟动。
 * 第三项记录本次点击的方向：未播放时点击是 play（封面放大），播放中点击是 pause（封面缩小）。
 */
export function useApplePlayBounce(
  isPlaying: boolean
): [ApplePlayFlash, () => void, ApplePlayAction | null] {
  const [feedback, setFeedback] = useState<{
    flash: ApplePlayFlash
    action: ApplePlayAction | null
  }>({ flash: null, action: null })
  const sequenceRef = useRef(0)
  const timerRef = useRef<number | null>(null)

  const trigger = useCallback(() => {
    sequenceRef.current += 1
    setFeedback({
      flash: sequenceRef.current % 2 === 1 ? 'a' : 'b',
      action: isPlaying ? 'pause' : 'play',
    })
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setFeedback({ flash: null, action: null })
    }, 620)
  }, [isPlaying])

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    },
    []
  )

  return [feedback.flash, trigger, feedback.action]
}
