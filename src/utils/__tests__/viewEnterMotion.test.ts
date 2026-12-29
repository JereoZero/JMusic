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

  it('横向按 3A1A 轻快参数生成一级左推与二级右推关键帧', () => {
    expect(HORIZONTAL_VIEW_ENTER_MOTION).toMatchObject({
      distanceX: 18,
      scaleFrom: 0.995,
      durationMs: 300,
      easing: 'cubic-bezier(0.27, 1, 0.45, 1)',
    })
    expect(buildViewEnterKeyframes('left')).toEqual([
      { opacity: 0, transform: 'translate3d(18px, 0, 0) scale(0.995)' },
      { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
    ])
    expect(buildViewEnterKeyframes('right')[0]).toEqual({
      opacity: 0,
      transform: 'translate3d(-18px, 0, 0) scale(0.995)',
    })
  })

  it('纵向按 6A2A 远长参数生成下落与升起关键帧', () => {
    expect(VERTICAL_VIEW_ENTER_MOTION).toMatchObject({
      distanceY: 26,
      durationMs: 400,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    })
    expect(buildViewEnterKeyframes('down')).toEqual([
      { opacity: 0, transform: 'translate3d(0, 26px, 0)' },
      { opacity: 1, transform: 'translate3d(0, 0, 0)' },
    ])
    expect(buildViewEnterKeyframes('up')[0]).toEqual({
      opacity: 0,
      transform: 'translate3d(0, -26px, 0)',
    })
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
