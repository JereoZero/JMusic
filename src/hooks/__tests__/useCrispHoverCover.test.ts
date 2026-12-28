import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '../../test/utils'
import { useCrispHoverCover } from '../useCrispHoverCover'

describe('useCrispHoverCover 回缩连续性', () => {
  let now = 0
  let nextFrameId = 0
  let pendingFrames = new Map<number, FrameRequestCallback>()

  const stepFrame = (time: number) => {
    now = time
    const entries = [...pendingFrames.entries()]
    pendingFrames.clear()
    act(() => {
      for (const [, callback] of entries) callback(time)
    })
  }

  beforeEach(() => {
    now = 1000
    nextFrameId = 0
    pendingFrames = new Map()
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      nextFrameId += 1
      pendingFrames.set(nextFrameId, callback)
      return nextFrameId
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      pendingFrames.delete(id)
    })
    Object.defineProperty(window, 'devicePixelRatio', { value: 1.25, configurable: true })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([1.25, 1.5])(
    '在 %s 缩放下过渡帧保留亚像素尺寸连续推进，只在停稳后按设备像素对齐，移走后能回到基准尺寸',
    (dpr) => {
      Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true })
      const parent = document.createElement('div')
      const button = document.createElement('button')
      parent.appendChild(button)
      document.body.appendChild(parent)
      vi.spyOn(parent, 'getBoundingClientRect').mockReturnValue({
        width: 48,
        height: 48,
      } as DOMRect)

      const { result } = renderHook(() =>
        useCrispHoverCover<HTMLButtonElement>({ hoverScale: 1.1, pressScale: 0.94 })
      )
      ;(result.current.ref as { current: HTMLButtonElement | null }).current = button

      const readSize = () =>
        Number.parseFloat(button.style.getPropertyValue('--crisp-cover-size') || '0')

      act(() => {
        result.current.handlers.onPointerEnter({ pointerType: 'mouse' } as never)
      })
      stepFrame(1016)
      const enterMid = readSize()
      expect(enterMid).toBeGreaterThan(48)
      expect(enterMid).toBeLessThan(52.8)
      // 中间帧不应被取整到设备像素网格上
      expect(Math.abs(enterMid * dpr - Math.round(enterMid * dpr))).toBeGreaterThan(0.005)
      for (let t = 1033; t <= 1300 && pendingFrames.size > 0; t += 16.67) stepFrame(t)
      expect(readSize()).toBeCloseTo(Math.round(52.8 * dpr) / dpr, 5)

      now = 3000
      act(() => {
        result.current.handlers.onPointerLeave({ pointerType: 'mouse' } as never)
      })
      stepFrame(3016)
      const leaveMid = readSize()
      expect(leaveMid).toBeLessThan(Math.round(52.8 * dpr) / dpr)
      expect(leaveMid).toBeGreaterThan(48)
      expect(Math.abs(leaveMid * dpr - Math.round(leaveMid * dpr))).toBeGreaterThan(0.005)
      for (let t = 3033; t <= 3600 && pendingFrames.size > 0; t += 16.67) stepFrame(t)
      expect(button.style.getPropertyValue('--crisp-cover-size')).toBe('')

      parent.remove()
    }
  )
})
