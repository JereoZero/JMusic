import { afterEach, describe, expect, it, vi } from 'vitest'
import { measureAuraLyricsCoverTarget } from '../auraTransitionMotion'

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect
}

interface FakeStyle {
  display?: string
  visibility?: string
  transform?: string
  animationName?: string
  borderTopLeftRadius?: string
}

const styles = new WeakMap<Element, FakeStyle>()

function styleFor(element: Element, patch: FakeStyle): void {
  styles.set(element, patch)
}

function mockComputedStyle(): void {
  vi.spyOn(window, 'getComputedStyle').mockImplementation((target: Element) => {
    const own = styles.get(target) ?? {}
    return {
      display: own.display ?? 'block',
      visibility: own.visibility ?? 'visible',
      transform: own.transform ?? 'none',
      animationName: own.animationName ?? '',
      borderTopLeftRadius: own.borderTopLeftRadius ?? '0px',
    } as CSSStyleDeclaration
  })
}

function defineLayoutSize(element: HTMLElement, width: number, height: number): void {
  Object.defineProperty(element, 'offsetWidth', { value: width, configurable: true })
  Object.defineProperty(element, 'offsetHeight', { value: height, configurable: true })
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('measureAuraLyricsCoverTarget', () => {
  it('无文档或无封面节点时返回 null', () => {
    expect(measureAuraLyricsCoverTarget(null)).toBeNull()
    expect(measureAuraLyricsCoverTarget(document)).toBeNull()
  })

  it('取面积最大的可见封面，并扣除暂停倾斜/缩放、忽略 lg-cover-pop 弹性动画的瞬时包围盒', () => {
    mockComputedStyle()
    const root = document.createElement('div')
    root.setAttribute('data-lyrics-mode', 'immersive')
    const wrapper = document.createElement('div')
    wrapper.className = 'relative z-10 lg-cover-pop-pause'
    styleFor(wrapper, {
      // 弹性动画进行到一半时 wrapper 会忽大忽小；测量必须忽略它，只取封面按钮自身的稳定终态
      animationName: 'lg-cover-pop-pause',
      transform: 'matrix(1.03, 0, 0, 1.03, 0, 0)',
    })
    const button = document.createElement('button')
    styleFor(button, {
      transform: 'matrix(0.849374, -0.0326296, 0.0326296, 0.849374, 0, 0)',
      borderTopLeftRadius: '36px',
    })
    const cover = document.createElement('img')
    cover.setAttribute('data-lyrics-cover-art', 'image')
    defineLayoutSize(cover, 284, 284)
    vi.spyOn(cover, 'getBoundingClientRect').mockReturnValue(rect(129.8, 176.7, 250.36, 250.36))
    button.appendChild(cover)
    wrapper.appendChild(button)

    // 面积更小的隐藏封面不应被选中
    const hiddenCover = document.createElement('img')
    hiddenCover.setAttribute('data-lyrics-cover-art', 'image')
    styleFor(hiddenCover, { display: 'none' })
    defineLayoutSize(hiddenCover, 200, 200)
    vi.spyOn(hiddenCover, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 200, 200))

    root.appendChild(wrapper)
    root.appendChild(hiddenCover)
    document.body.appendChild(root)

    const target = measureAuraLyricsCoverTarget(document)
    expect(target).toEqual({
      cx: 255,
      cy: 302,
      width: 241,
      height: 241,
      radius: 30.6,
      rotation: -2.2,
    })
  })

  it('未旋转且无缩放时直接取布局尺寸，不叠加圆角默认值以外的东西', () => {
    mockComputedStyle()
    const root = document.createElement('div')
    root.setAttribute('data-lyrics-mode', 'immersive')
    const cover = document.createElement('img')
    cover.setAttribute('data-lyrics-cover-art', 'image')
    defineLayoutSize(cover, 284, 284)
    vi.spyOn(cover, 'getBoundingClientRect').mockReturnValue(rect(458, 375, 284, 284))
    root.appendChild(cover)
    document.body.appendChild(root)

    const target = measureAuraLyricsCoverTarget(document)
    expect(target).toEqual({
      cx: 600,
      cy: 517,
      width: 284,
      height: 284,
      radius: 18,
      rotation: 0,
    })
  })
})
