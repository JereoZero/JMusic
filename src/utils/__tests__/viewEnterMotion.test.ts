import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  HORIZONTAL_VIEW_ENTER_MOTION,
  VERTICAL_VIEW_ENTER_MOTION,
  buildViewEnterKeyframes,
  canAnimateViewEnter,
  playViewEnterMotion,
} from '../viewEnterMotion'

function installAnimateMock() {
  const listeners = new Map<string, () => void>()
  const animation = {
    cancel: vi.fn(),
    addEventListener: vi.fn((event: string, listener: () => void) => {
      listeners.set(event, listener)
    }),
  }
  const animate = vi.fn(() => animation)
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    writable: true,
    value: animate,
  })
  return { animate, animation, listeners }
}

describe('viewEnterMotion', () => {
  afterEach(() => {
    document.documentElement.classList.remove('low-performance')
    delete (Element.prototype as { animate?: unknown }).animate
  })

  it('顶层切页四个方向都只淡入、不生成位移，文字固定在原位置', () => {
    expect(HORIZONTAL_VIEW_ENTER_MOTION).toMatchObject({
      distanceX: 18,
      scaleFrom: 0.995,
      durationMs: 300,
      easing: 'cubic-bezier(0.27, 1, 0.45, 1)',
    })
    expect(VERTICAL_VIEW_ENTER_MOTION).toMatchObject({
      distanceY: 26,
      durationMs: 400,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    })
    for (const direction of ['left', 'right', 'up', 'down'] as const) {
      const keyframes = buildViewEnterKeyframes(direction)
      expect(keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }])
      for (const keyframe of keyframes) {
        expect(keyframe).not.toHaveProperty('transform')
      }
    }
  })

  it('减少动态效果或低性能模式下不播放切换动画', () => {
    const matchMedia = vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })
    const { animate } = installAnimateMock()
    const stage = document.createElement('div')

    expect(canAnimateViewEnter()).toBe(false)
    expect(playViewEnterMotion(stage, 'left')).toBeNull()
    expect(animate).not.toHaveBeenCalled()

    matchMedia.mockRestore()
    document.documentElement.classList.add('low-performance')
    expect(playViewEnterMotion(stage, 'down')).toBeNull()
  })

  it('横向播放使用一次性合成动画参数并在结束后取消 fill', () => {
    const { animate, animation, listeners } = installAnimateMock()
    const stage = document.createElement('div')

    const result = playViewEnterMotion(stage, 'left')

    expect(result).toBe(animation)
    expect(animate).toHaveBeenCalledWith(buildViewEnterKeyframes('left'), {
      duration: HORIZONTAL_VIEW_ENTER_MOTION.durationMs,
      easing: HORIZONTAL_VIEW_ENTER_MOTION.easing,
      fill: 'backwards',
    })
    listeners.get('finish')?.()
    expect(animation.cancel).toHaveBeenCalledTimes(1)
  })

  it('纵向播放使用 6A2A 远长参数', () => {
    const { animate } = installAnimateMock()
    const stage = document.createElement('div')

    playViewEnterMotion(stage, 'up')

    expect(animate).toHaveBeenCalledWith(buildViewEnterKeyframes('up'), {
      duration: 400,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'backwards',
    })
  })
})
