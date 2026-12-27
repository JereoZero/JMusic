import { useCallback, useEffect, useRef, useState } from 'react'

export type ApplePlayFlash = 'a' | 'b' | null

/**
 * 播放 / 暂停点击反馈：每次点击在 a / b 两个同名关键帧之间交替，强制重新触发
 * SF Symbols 式三角↔双竖条形变后的 Bounce 弹动，同时驱动左侧专辑封面跟动。
 */
export function useApplePlayBounce(): [ApplePlayFlash, () => void] {
  const [flash, setFlash] = useState<ApplePlayFlash>(null)
  const sequenceRef = useRef(0)
  const timerRef = useRef<number | null>(null)

  const trigger = useCallback(() => {
    sequenceRef.current += 1
    setFlash(sequenceRef.current % 2 === 1 ? 'a' : 'b')
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setFlash(null)
    }, 620)
  }, [])

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    },
    []
  )

  return [flash, trigger]
}
