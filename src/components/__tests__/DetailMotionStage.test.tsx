import { useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import DetailMotionStage from '../DetailMotionStage'

interface FakeAnimation {
  onfinish: (() => void) | null
  cancel: ReturnType<typeof vi.fn>
}

const originalAnimateDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'animate')
const originalMatchMedia = window.matchMedia

function installFakeAnimate(): FakeAnimation[] {
  const created: FakeAnimation[] = []
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    writable: true,
    value: vi.fn(() => {
      const anim: FakeAnimation = { onfinish: null, cancel: vi.fn() }
      created.push(anim)
      return anim
    }),
  })
  return created
}

function mockCoverRects() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    if (this.hasAttribute('data-cover-visual')) {
      const isDetail = Boolean(this.closest('[data-detail-cover]'))
      return (
        isDetail
          ? { left: 400, top: 100, width: 160, height: 160 }
          : { left: 50, top: 60, width: 180, height: 180 }
      ) as DOMRect
    }
    return { left: 0, top: 0, width: 0, height: 0 } as DOMRect
  })
}

function Harness() {
  const [key, setKey] = useState<string | null>(null)
  return (
    <DetailMotionStage
      detailKey={key}
      grid={
        <button
          type="button"
          data-motion-card=""
          data-motion-key="album:a"
          onClick={() => setKey('album:a')}
        >
          网格卡片
          <div data-cover-visual="" style={{ borderRadius: '16px' }}>
            <img src="a.png" alt="" />
          </div>
        </button>
      }
      detail={
        key ? (
          <button type="button" data-detail-cover="" onClick={() => setKey(null)}>
            返回网格
            <div data-cover-visual="" style={{ borderRadius: '24px' }}>
              <img src="a.png" alt="" />
            </div>
          </button>
        ) : null
      }
    />
  )
}

afterEach(() => {
  if (originalAnimateDescriptor) {
    Object.defineProperty(Element.prototype, 'animate', originalAnimateDescriptor)
  } else {
    delete (Element.prototype as unknown as { animate?: unknown }).animate
  }
  window.matchMedia = originalMatchMedia
  document.documentElement.classList.remove('low-performance')
})

describe('DetailMotionStage', () => {
  it('列表卡片进入详情：网格常驻并隐藏，封面从卡片飞向详情并反向返回', () => {
    mockCoverRects()
    const animations = installFakeAnimate()
    render(<Harness />)

    fireEvent.click(screen.getByText('网格卡片'))

    // 网格保持挂载，但被 aria-hidden + inert 隔离，以保留滚动位置与返回目标
    const gridStage = document.querySelector('.detail-grid-stage') as HTMLElement
    expect(gridStage).toHaveClass('detail-grid-covered')
    expect(gridStage).toHaveAttribute('aria-hidden', 'true')
    expect(gridStage).toHaveAttribute('inert')
    expect(screen.getByText('网格卡片')).toBeInTheDocument()

    const detailStage = document.querySelector('.detail-pane-stage') as HTMLElement
    expect(detailStage).toHaveClass('detail-pane-enter')
    // 二级详情向右推：从左侧负位移回到 0，而不是从右侧向左入场
    expect(detailStage.style.getPropertyValue('--detail-enter-from-x')).toBe('-18px')
    expect(detailStage.style.getPropertyValue('--detail-enter-scale')).toBe('0.995')
    expect(detailStage.style.getPropertyValue('--detail-enter-duration')).toBe('300ms')
    expect(detailStage.style.getPropertyValue('--detail-enter-easing')).toBe(
      'cubic-bezier(0.27, 1, 0.45, 1)'
    )

    const overlay = document.querySelector('[data-cover-morph="enter"]') as HTMLElement
    expect(overlay).not.toBeNull()
    const detailCover = document.querySelector(
      '[data-detail-cover] [data-cover-visual]'
    ) as HTMLElement
    expect(detailCover).toHaveClass('motion-cover-hidden')
    expect(animations).toHaveLength(1)

    const animateMock = Element.prototype.animate as unknown as ReturnType<typeof vi.fn>
    const [frames, options] = animateMock.mock.calls[0] as [
      Array<Record<string, string>>,
      { duration: number; easing: string; fill: string },
    ]
    expect(frames[1].transform).toContain('translate3d(350px, 40px, 0)')
    expect(frames[1].transform).toContain('scale(0.8888888888888888, 0.8888888888888888)')
    expect(frames[1].borderRadius).toBe('27px')
    expect(options).toMatchObject({ duration: 380, fill: 'both' })

    act(() => {
      animations[0].onfinish?.()
    })
    expect(document.querySelector('[data-cover-morph]')).toBeNull()
    expect(detailCover).not.toHaveClass('motion-cover-hidden')

    // 返回列表：共享封面反向飞回卡片
    fireEvent.click(screen.getByText('返回网格'))
    expect(document.querySelector('.detail-pane-stage')).toBeNull()
    expect(document.querySelector('.detail-grid-stage')).not.toHaveClass('detail-grid-covered')

    const leaveOverlay = document.querySelector('[data-cover-morph="leave"]') as HTMLElement
    expect(leaveOverlay).not.toBeNull()
    const gridCover = document.querySelector(
      '[data-motion-card] [data-cover-visual]'
    ) as HTMLElement
    expect(gridCover).toHaveClass('motion-cover-hidden')
    expect(animations).toHaveLength(2)

    const [leaveFrames, leaveOptions] = animateMock.mock.calls[1] as [
      Array<Record<string, string>>,
      { duration: number },
    ]
    expect(leaveFrames[1].transform).toContain('translate3d(-350px, -40px, 0)')
    expect(leaveOptions.duration).toBe(320)

    act(() => {
      animations[1].onfinish?.()
    })
    expect(document.querySelector('[data-cover-morph]')).toBeNull()
    expect(gridCover).not.toHaveClass('motion-cover-hidden')
  })

  it('中文键名按 data-motion-key 精确匹配，不依赖 CSS 选择器转义', () => {
    mockCoverRects()
    const animations = installFakeAnimate()
    function KeyHarness() {
      const [key, setKey] = useState<string | null>(null)
      const detailKey = 'album:周杰伦 "叶惠美"'
      return (
        <DetailMotionStage
          detailKey={key}
          grid={
            <button
              type="button"
              data-motion-card=""
              data-motion-key={detailKey}
              onClick={() => setKey(detailKey)}
            >
              特殊键卡片
              <div data-cover-visual="">
                <img src="a.png" alt="" />
              </div>
            </button>
          }
          detail={
            key ? (
              <button type="button" data-detail-cover="" onClick={() => setKey(null)}>
                返回
                <div data-cover-visual="">
                  <img src="a.png" alt="" />
                </div>
              </button>
            ) : null
          }
        />
      )
    }
    render(<KeyHarness />)
    fireEvent.click(screen.getByText('特殊键卡片'))
    act(() => animations[0]?.onfinish?.())
    fireEvent.click(screen.getByText('返回'))
    expect(document.querySelector('[data-cover-morph="leave"]')).not.toBeNull()
  })

  it('详情内切换专辑后通知列表定位新实体，退出时封面飞回新专辑卡片而不是旧卡片', () => {
    mockCoverRects()
    const animations = installFakeAnimate()
    const onRevealDetailKey = vi.fn()

    function SwitchHarness() {
      const [key, setKey] = useState<string | null>(null)
      return (
        <DetailMotionStage
          detailKey={key}
          onRevealDetailKey={onRevealDetailKey}
          grid={
            <div>
              {['album:a', 'album:b'].map((cardKey) => (
                <button
                  key={cardKey}
                  type="button"
                  data-motion-card=""
                  data-motion-key={cardKey}
                  onClick={() => setKey(cardKey)}
                >
                  {cardKey === 'album:a' ? '卡片A' : '卡片B'}
                  <div data-cover-visual="" style={{ borderRadius: '16px' }}>
                    <img src={`${cardKey}.png`} alt="" />
                  </div>
                </button>
              ))}
            </div>
          }
          detail={
            key ? (
              <div>
                <button type="button" data-detail-cover="" onClick={() => setKey(null)}>
                  返回网格
                  <div data-cover-visual="" style={{ borderRadius: '24px' }}>
                    <img src={`${key}.png`} alt="" />
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setKey(key === 'album:a' ? 'album:b' : 'album:a')}
                >
                  切换另一张
                </button>
              </div>
            ) : null
          }
        />
      )
    }

    render(<SwitchHarness />)
    fireEvent.click(screen.getByText('卡片A'))
    act(() => animations[0]?.onfinish?.())
    expect(onRevealDetailKey).not.toHaveBeenCalled()

    // 详情内通过二级菜单切到 B：隐藏网格立即定位 B
    fireEvent.click(screen.getByText('切换另一张'))
    expect(onRevealDetailKey).toHaveBeenCalledWith('album:b')

    fireEvent.click(screen.getByText('返回网格'))
    const overlay = document.querySelector('[data-cover-morph="leave"]')
    expect(overlay).not.toBeNull()
    const cardACover = document.querySelector(
      '[data-motion-key="album:a"] [data-cover-visual]'
    ) as HTMLElement
    const cardBCover = document.querySelector(
      '[data-motion-key="album:b"] [data-cover-visual]'
    ) as HTMLElement
    expect(cardBCover).toHaveClass('motion-cover-hidden')
    expect(cardACover).not.toHaveClass('motion-cover-hidden')
  })

  it('返回目标卡片位于虚拟网格视口外时跳过飞回覆盖层，避免封面飞出屏幕', () => {
    installFakeAnimate()
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.hasAttribute('data-virtual-cover-grid')) {
        return { left: 0, top: 0, width: 400, height: 400 } as DOMRect
      }
      if (this.hasAttribute('data-cover-visual')) {
        return (
          this.closest('[data-detail-cover]')
            ? { left: 100, top: 100, width: 160, height: 160 }
            : { left: 700, top: 800, width: 180, height: 180 }
        ) as DOMRect
      }
      return { left: 0, top: 0, width: 0, height: 0 } as DOMRect
    })

    function OffscreenHarness() {
      const [key, setKey] = useState<string | null>(null)
      return (
        <DetailMotionStage
          detailKey={key}
          grid={
            <div data-virtual-cover-grid="">
              <button
                type="button"
                data-motion-card=""
                data-motion-key="album:a"
                onClick={() => setKey('album:a')}
              >
                屏外卡片
                <div data-cover-visual="">
                  <img src="a.png" alt="" />
                </div>
              </button>
            </div>
          }
          detail={
            key ? (
              <button type="button" data-detail-cover="" onClick={() => setKey(null)}>
                返回
                <div data-cover-visual="">
                  <img src="a.png" alt="" />
                </div>
              </button>
            ) : null
          }
        />
      )
    }

    render(<OffscreenHarness />)
    fireEvent.click(screen.getByText('屏外卡片'))
    fireEvent.click(screen.getByText('返回'))
    expect(document.querySelector('[data-cover-morph="leave"]')).toBeNull()
    expect(document.querySelector('[data-motion-card] [data-cover-visual]')).not.toHaveClass(
      'motion-cover-hidden'
    )
  })

  it('减少动态效果时跳过共享封面与面板入场', () => {
    mockCoverRects()
    installFakeAnimate()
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
    render(<Harness />)

    fireEvent.click(screen.getByText('网格卡片'))
    expect(document.querySelector('[data-cover-morph]')).toBeNull()
    expect(document.querySelector('.detail-pane-stage')).not.toHaveClass('detail-pane-enter')
    expect(document.querySelector('[data-detail-cover] [data-cover-visual]')).not.toHaveClass(
      'motion-cover-hidden'
    )
  })

  it('不支持 WAAPI 时直接降级，不留下被隐藏的封面', () => {
    mockCoverRects()
    delete (Element.prototype as unknown as { animate?: unknown }).animate
    render(<Harness />)

    fireEvent.click(screen.getByText('网格卡片'))
    expect(document.querySelector('[data-cover-morph]')).toBeNull()
    expect(document.querySelector('[data-detail-cover] [data-cover-visual]')).not.toHaveClass(
      'motion-cover-hidden'
    )
    // 面板入场仍可走 CSS 动画
    expect(document.querySelector('.detail-pane-stage')).toHaveClass('detail-pane-enter')
  })

  it('低性能模式跳过共享封面与面板入场', () => {
    mockCoverRects()
    installFakeAnimate()
    document.documentElement.classList.add('low-performance')
    render(<Harness />)
    fireEvent.click(screen.getByText('网格卡片'))
    expect(document.querySelector('[data-cover-morph]')).toBeNull()
    expect(document.querySelector('.detail-pane-stage')).not.toHaveClass('detail-pane-enter')
  })
})
