import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildNativeGlassSnapshot, collectNativeGlassItemInputs } from '../nativeGlass'

function mockRect(el: Element, rect: { x: number; y: number; width: number; height: number }) {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    x: rect.x,
    y: rect.y,
    left: rect.x,
    top: rect.y,
    width: rect.width,
    height: rect.height,
    right: rect.x + rect.width,
    bottom: rect.y + rect.height,
    toJSON: () => ({}),
  } as DOMRect)
}

describe('buildNativeGlassSnapshot', () => {
  it('过滤无效/过小/重复项，四舍五入到 0.5px 并钳制圆角', () => {
    const snapshot = buildNativeGlassSnapshot(
      [
        {
          id: 'play-button',
          kind: 'accent-circle',
          x: 10.24,
          y: 20.74,
          width: 44,
          height: 44,
          radius: 9999,
        },
        { id: 'play-button', kind: 'accent-circle', x: 0, y: 0, width: 44, height: 44 },
        { id: 'tiny', kind: 'accent-circle', x: 1, y: 1, width: 4, height: 4 },
        { id: 'bad', kind: 'accent-pill', x: Number.NaN, y: 0, width: 100, height: 40 },
        { id: 'sidebar-active', kind: 'accent-pill', x: 10, y: 20, width: 128, height: 48 },
      ],
      1200.26,
      750.24
    )

    expect(snapshot).toEqual({
      viewport: { width: 1200.5, height: 750 },
      items: [
        {
          id: 'play-button',
          kind: 'accent-circle',
          x: 10,
          y: 20.5,
          width: 44,
          height: 44,
          radius: 22,
        },
        {
          id: 'sidebar-active',
          kind: 'accent-pill',
          x: 10,
          y: 20,
          width: 128,
          height: 48,
          radius: 24,
        },
      ],
    })
  })

  it('视口尺寸无效时回退 1，避免 Swift 侧除以零', () => {
    const snapshot = buildNativeGlassSnapshot([], 0, Number.NaN)
    expect(snapshot).toEqual({ viewport: { width: 1, height: 1 }, items: [] })
  })
})

describe('collectNativeGlassItemInputs', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    delete (document as unknown as { elementFromPoint?: unknown }).elementFromPoint
  })

  it('采集底栏播放键与侧栏当前项，并读取计算圆角', () => {
    const play = document.createElement('button')
    play.className = 'pb-btn pb-btn-play'
    play.style.borderTopLeftRadius = '22px'
    mockRect(play, { x: 500, y: 640, width: 44, height: 44 })

    const nav = document.createElement('button')
    nav.className = 'sidebar-nav-item'
    nav.setAttribute('aria-current', 'page')
    nav.style.borderTopLeftRadius = '9999px'
    mockRect(nav, { x: 10, y: 80, width: 128, height: 48 })

    document.body.append(play, nav)

    expect(collectNativeGlassItemInputs(document)).toEqual([
      {
        id: 'play-button',
        kind: 'accent-circle',
        x: 500,
        y: 640,
        width: 44,
        height: 44,
        radius: 22,
      },
      {
        id: 'sidebar-active',
        kind: 'accent-pill',
        x: 10,
        y: 80,
        width: 128,
        height: 48,
        radius: 9999,
      },
    ])
  })

  it('目标中心被弹层遮住时跳过该项，避免高光浮在遮罩上', () => {
    const play = document.createElement('button')
    play.className = 'pb-btn-play'
    mockRect(play, { x: 500, y: 640, width: 44, height: 44 })
    const mask = document.createElement('div')
    document.body.append(play, mask)
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: vi.fn().mockReturnValue(mask),
    })

    expect(collectNativeGlassItemInputs(document)).toEqual([])
  })

  it('中心命中的是目标内部子元素时仍然保留', () => {
    const nav = document.createElement('button')
    nav.className = 'sidebar-nav-item'
    nav.setAttribute('aria-current', 'page')
    const icon = document.createElement('span')
    nav.append(icon)
    mockRect(nav, { x: 10, y: 80, width: 128, height: 48 })
    document.body.append(nav)
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: vi.fn().mockReturnValue(icon),
    })

    expect(collectNativeGlassItemInputs(document)).toHaveLength(1)
  })
})
