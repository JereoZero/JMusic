import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, waitFor } from '../../test/utils'
import AuraTransitionStage from '../AuraTransitionStage'

const COVER = 'data:image/png;base64,AAAA'

interface FakeComputed {
  display?: string
  visibility?: string
  transform?: string
  animationName?: string
  borderTopLeftRadius?: string
}

function appendLyricsCoverFixture(): HTMLElement {
  const root = document.createElement('div')
  root.setAttribute('data-lyrics-mode', 'immersive')
  root.setAttribute('data-test-aura-cover', '')

  const wrapper = document.createElement('div')
  wrapper.className = 'lg-cover-pop-pause'
  const button = document.createElement('button')
  button.style.borderRadius = '36px'
  const cover = document.createElement('img')
  cover.setAttribute('data-lyrics-cover-art', 'image')
  Object.defineProperty(cover, 'offsetWidth', { value: 284, configurable: true })
  Object.defineProperty(cover, 'offsetHeight', { value: 284, configurable: true })
  const rect = {
    left: 129.8,
    top: 176.7,
    width: 250.36,
    height: 250.36,
    right: 380.16,
    bottom: 427.06,
    x: 129.8,
    y: 176.7,
    toJSON: () => ({}),
  } as DOMRect
  vi.spyOn(cover, 'getBoundingClientRect').mockReturnValue(rect)
  button.appendChild(cover)
  wrapper.appendChild(button)
  root.appendChild(wrapper)
  document.body.appendChild(root)

  const overrides = new Map<Element, FakeComputed>([
    [
      wrapper,
      {
        display: 'block',
        visibility: 'visible',
        transform: 'matrix(1.03, 0, 0, 1.03, 0, 0)',
        animationName: 'lg-cover-pop-pause',
        borderTopLeftRadius: '0px',
      },
    ],
    [
      button,
      {
        display: 'inline-block',
        visibility: 'visible',
        transform: 'matrix(0.849374, -0.0326296, 0.0326296, 0.849374, 0, 0)',
        animationName: '',
        borderTopLeftRadius: '36px',
      },
    ],
    [
      cover,
      {
        display: 'block',
        visibility: 'visible',
        transform: 'none',
        animationName: '',
        borderTopLeftRadius: '0px',
      },
    ],
  ])
  const nativeGetComputedStyle = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element: Element) => {
    const fake = overrides.get(element)
    if (fake) return fake as unknown as CSSStyleDeclaration
    return nativeGetComputedStyle(element)
  })
  return root
}

afterEach(() => {
  vi.restoreAllMocks()
  document.querySelectorAll('[data-test-aura-cover]').forEach((node) => node.remove())
})

describe('AuraTransitionStage', () => {
  it('窗口尚未还原时只用模糊封面幕布撑住舞台，不提前挂袖卡', () => {
    const { container } = render(
      <AuraTransitionStage phase="expanding" coverSrc={COVER} motion={null} canStart={false} />
    )
    const stage = container.querySelector('[data-aura-transition-stage]') as HTMLElement
    expect(stage.getAttribute('data-aura-stage-phase')).toBe('expanding')
    const wash = stage.querySelector('[data-aura-stage-wash]') as HTMLElement
    expect(wash.style.opacity).toBe('1')
    expect(stage.querySelector('[data-aura-stage-wash-img]')).toHaveAttribute('src', COVER)
    expect(stage.querySelector('[data-aura-stage-sleeve]')).toBeNull()
  })

  it('方向锚点就绪后袖卡从 Mini 位置滑到中央并放大（找不到封面落点时的兜底）', async () => {
    const motion = { originX: 0.24, originY: 0.82, shiftX: 0, shiftY: 8 }
    const { container } = render(
      <AuraTransitionStage phase="expanding" coverSrc={COVER} motion={motion} canStart />
    )
    const sleeve = container.querySelector('[data-aura-stage-sleeve]') as HTMLElement
    expect(sleeve).toBeTruthy()
    expect(sleeve.style.left).toBe('24%')
    expect(sleeve.style.top).toBe('82%')
    expect(sleeve.style.width).toBe('240px')
    expect(sleeve.style.opacity).toBe('1')

    await waitFor(() => {
      expect(sleeve.style.left).toBe('50%')
      expect(sleeve.style.top).toBe('50%')
      expect(sleeve.style.width).toBe('min(420px, 100vmin)')
    })
  })

  it('量到歌词页封面后袖卡落到真实封面的位置/尺寸/圆角/倾斜，并保持到揭示淡出', async () => {
    appendLyricsCoverFixture()
    const motion = { originX: 0.24, originY: 0.82, shiftX: 0, shiftY: 8 }
    const { container, rerender } = render(
      <AuraTransitionStage phase="expanding" coverSrc={COVER} motion={motion} canStart />
    )
    const sleeve = container.querySelector('[data-aura-stage-sleeve]') as HTMLElement
    expect(sleeve.style.left).toBe('24%')

    await waitFor(() => {
      expect(sleeve.style.left).toBe('255px')
      expect(sleeve.style.top).toBe('302px')
      expect(sleeve.style.width).toBe('241px')
      expect(sleeve.style.height).toBe('241px')
      expect(sleeve.style.borderRadius).toBe('30.6px')
    })
    expect(sleeve.style.transform).toContain('rotate(-2.2deg)')

    rerender(
      <AuraTransitionStage phase="lyrics-reveal" coverSrc={COVER} motion={motion} canStart />
    )
    expect(sleeve.style.left).toBe('255px')
    expect(sleeve.style.width).toBe('241px')
    expect(sleeve.style.opacity).toBe('0')
    expect(sleeve.style.transform).not.toContain('scale(1.12)')
  })

  it('歌词退出先淡入幕布与袖卡，缩回 Mini 时舞台继续铺满，落位阶段放行指针并淡出', async () => {
    const { container, rerender } = render(
      <AuraTransitionStage phase="lyrics-veil" coverSrc={COVER} motion={null} canStart />
    )
    const stage = container.querySelector('[data-aura-transition-stage]') as HTMLElement
    const wash = container.querySelector('[data-aura-stage-wash]') as HTMLElement
    const sleeve = container.querySelector('[data-aura-stage-sleeve]') as HTMLElement
    expect(stage).toHaveClass('pointer-events-auto')
    expect(wash.style.opacity).toBe('0')
    expect(sleeve.style.opacity).toBe('0')
    expect(sleeve.style.transform).toContain('scale(0.94)')

    await waitFor(() => {
      expect(wash.style.opacity).toBe('1')
      expect(sleeve.style.opacity).toBe('1')
      expect(sleeve.style.transform).toContain('scale(1)')
    })

    rerender(<AuraTransitionStage phase="shrinking" coverSrc={COVER} motion={null} canStart />)
    expect(stage.getAttribute('data-aura-stage-phase')).toBe('shrinking')
    expect(wash.style.opacity).toBe('1')
    expect(sleeve.style.opacity).toBe('1')

    rerender(<AuraTransitionStage phase="mini-reveal" coverSrc={COVER} motion={null} canStart />)
    expect(stage).toHaveClass('pointer-events-none')
    expect(wash.style.opacity).toBe('0')
    expect(sleeve.style.opacity).toBe('0')
    expect(sleeve.style.transform).toContain('scale(1.025)')
  })

  it('退出时袖卡首帧就精确盖在歌词页真实封面上，缩回阶段不再跳成中央大卡', async () => {
    appendLyricsCoverFixture()
    const { container, rerender, unmount } = render(
      <AuraTransitionStage phase="lyrics-veil" coverSrc={COVER} motion={null} canStart />
    )
    const sleeve = container.querySelector('[data-aura-stage-sleeve]') as HTMLElement
    expect(sleeve.style.left).toBe('255px')
    expect(sleeve.style.top).toBe('302px')
    expect(sleeve.style.width).toBe('241px')
    expect(sleeve.style.opacity).toBe('0')

    await waitFor(() => {
      expect(sleeve.style.opacity).toBe('1')
    })

    rerender(<AuraTransitionStage phase="shrinking" coverSrc={COVER} motion={null} canStart />)
    expect(sleeve.style.left).toBe('255px')
    expect(sleeve.style.width).toBe('241px')
    expect(sleeve.style.opacity).toBe('1')
    unmount()
  })

  it('无封面时用主题渐变与唱片占位，不渲染破图', () => {
    const { container } = render(
      <AuraTransitionStage phase="shrinking" coverSrc={null} motion={null} canStart />
    )
    expect(container.querySelector('[data-aura-stage-wash-img]')).toBeNull()
    expect(container.querySelector('[data-aura-stage-sleeve] img')).toBeNull()
    expect(container.querySelector('[data-aura-stage-sleeve] svg')).toBeTruthy()
  })
})
