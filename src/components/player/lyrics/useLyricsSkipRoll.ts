import { useCallback, useEffect, useRef, useState } from 'react'

export type LyricsSkipDirection = 'prev' | 'next'
export type LyricsSkipFlash = { id: 'a' | 'b'; direction: LyricsSkipDirection } | null

/**
 * 上一首 / 下一首点击反馈：交替写 a / b 两个标记，强制重播图标滚动动画；
 * direction 决定滚动方向（下一首向右滚、上一首向左滚），与 Mac Apple Music 主界面一致。
 * 歌词 6/7 与样式 1 共用。
 */
export function useLyricsSkipRoll(): [LyricsSkipFlash, (direction: LyricsSkipDirection) => void] {
  const [flash, setFlash] = useState<LyricsSkipFlash>(null)
  const sequenceRef = useRef(0)
  const timerRef = useRef<number | null>(null)

  const trigger = useCallback((direction: LyricsSkipDirection) => {
    sequenceRef.current += 1
    setFlash({
      id: sequenceRef.current % 2 === 1 ? 'a' : 'b',
      direction,
    })
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setFlash(null)
    }, 460)
  }, [])

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    },
    []
  )

  return [flash, trigger]
}
