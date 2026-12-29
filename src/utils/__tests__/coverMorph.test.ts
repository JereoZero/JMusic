import { describe, expect, it, vi, afterEach } from 'vitest'
import {
  canUseCoverMorph,
  captureCoverSnapshot,
  compensateScaledRadius,
  computeCoverMorph,
  isRectVisibleWithin,
  shouldAnimateDetailMotion,
  toRectLike,
} from '../coverMorph'

afterEach(() => {
  document.documentElement.classList.remove('low-performance')
  delete (Element.prototype as unknown as { animate?: unknown }).animate
})

describe('coverMorph', () => {
  it('计算从网格卡片到详情封面的平移与缩放', () => {
    const metrics = computeCoverMorph(
      { left: 50, top: 60, width: 180, height: 180 },
      { left: 400, top: 100, width: 160, height: 160 }
    )
    expect(metrics.dx).toBe(350)
    expect(metrics.dy).toBe(40)
    expect(metrics.scaleX).toBeCloseTo(160 / 180)
    expect(metrics.scaleY).toBeCloseTo(160 / 180)
  })

  it('只有目标封面足够比例落在网格视口内才允许返回 FLIP', () => {
    const viewport = { left: 0, top: 100, width: 600, height: 500 }
    expect(isRectVisibleWithin({ left: 50, top: 140, width: 180, height: 180 }, viewport)).toBe(
      true
    )
    // 虚拟列表 overscan 行：卡片在视口下方屏外，不能飞过去
    expect(isRectVisibleWithin({ left: 50, top: 720, width: 180, height: 180 }, viewport)).toBe(
      false
    )
    // 大部分被视口裁掉，只有顶部一点点露出，也不执行
    expect(isRectVisibleWithin({ left: 50, top: 580, width: 180, height: 180 }, viewport)).toBe(
      false
    )
    expect(
      isRectVisibleWithin(
        { left: 50, top: 140, width: 180, height: 180 },
        {
          left: 0,
          top: 0,
          width: 0,
          height: 0,
        }
      )
    ).toBe(false)
  })

  it('源矩形尺寸为 0 时不产生非法缩放', () => {
    const metrics = computeCoverMorph(
      { left: 0, top: 0, width: 0, height: 0 },
      { left: 10, top: 20, width: 24, height: 24 }
    )
    expect(metrics).toEqual({ dx: 10, dy: 20, scaleX: 1, scaleY: 1 })
  })

  it('按 scale 反向补偿 border-radius，避免 FLIP 落位时视觉圆角偏小或偏大', () => {
    expect(compensateScaledRadius('24px', 160 / 180)).toBe('27px')
    expect(compensateScaledRadius('16px', 1.25)).toBe('12.8px')
    expect(compensateScaledRadius('50%', 0.8)).toBe('50%')
    expect(compensateScaledRadius('24px', 0)).toBe('24px')
  })

  it('抓取封面快照时克隆图片/占位内容并固化主题颜色', () => {
    const visual = document.createElement('div')
    visual.style.backgroundColor = 'rgb(12, 13, 14)'
    visual.style.borderRadius = '16px'
    visual.getBoundingClientRect = () => ({ left: 12, top: 24, width: 180, height: 180 }) as DOMRect
    const fallback = document.createElement('div')
    fallback.id = 'old-id'
    fallback.style.backgroundImage =
      'linear-gradient(145deg, rgb(120, 80, 50), rgb(20, 20, 24) 72%)'
    fallback.style.color = 'rgb(230, 220, 210)'
    fallback.textContent = '占位'
    visual.appendChild(fallback)

    const snapshot = captureCoverSnapshot(visual)
    expect(snapshot).not.toBeNull()
    expect(snapshot!.rect).toEqual(toRectLike(visual.getBoundingClientRect()))
    expect(snapshot!.backgroundColor).toBe('rgb(12, 13, 14)')
    expect(snapshot!.borderRadius).toBe('16px')
    expect(snapshot!.backgroundImage).toContain('linear-gradient')
    expect(snapshot!.content.id).toBe('')
    expect(snapshot!.content.style.width).toBe('100%')
    expect(snapshot!.content.style.height).toBe('100%')
    expect(snapshot!.content.style.pointerEvents).toBe('none')
    expect(snapshot!.content.style.backgroundImage).toBe('none')
    expect(snapshot!.content.style.color).toBe('rgb(230, 220, 210)')
  })

  it('无子节点或尺寸为 0 的封面返回 null', () => {
    const empty = document.createElement('div')
    expect(captureCoverSnapshot(empty)).toBeNull()

    const zero = document.createElement('div')
    zero.appendChild(document.createElement('img'))
    zero.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 }) as DOMRect
    expect(captureCoverSnapshot(zero)).toBeNull()
  })

  it('减少动态效果或低性能模式下禁用详情动效与共享封面', () => {
    const originalMatchMedia = window.matchMedia
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    })
    expect(shouldAnimateDetailMotion()).toBe(true)
    expect(canUseCoverMorph()).toBe(true)

    document.documentElement.classList.add('low-performance')
    expect(shouldAnimateDetailMotion()).toBe(false)
    expect(canUseCoverMorph()).toBe(false)
    document.documentElement.classList.remove('low-performance')

    window.matchMedia = ((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
    expect(shouldAnimateDetailMotion()).toBe(false)
    expect(canUseCoverMorph()).toBe(false)
    window.matchMedia = originalMatchMedia
  })
})
