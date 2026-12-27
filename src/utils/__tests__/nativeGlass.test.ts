import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_NATIVE_GLASS_ACCENT,
  buildNativeGlassSnapshot,
  collectNativeGlassItemInputs,
  parseNativeGlassColor,
  readNativeGlassAccent,
} from '../nativeGlass'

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

function makeTarget(
  className: string,
  rect: { x: number; y: number; width: number; height: number }
) {
  const el = document.createElement('button')
  el.className = className
  mockRect(el, rect)
  return el
}

describe('parseNativeGlassColor', () => {
  it('支持 hex、带透明度 hex 与 rgb/rgba 颜色', () => {
    expect(parseNativeGlassColor('#00acff')).toEqual({ r: 0, g: 172, b: 255 })
    expect(parseNativeGlassColor('#fc554cff')).toEqual({ r: 252, g: 85, b: 76 })
    expect(parseNativeGlassColor('#abc')).toEqual({ r: 170, g: 187, b: 204 })
    expect(parseNativeGlassColor('rgb(59, 178, 191)')).toEqual({ r: 59, g: 178, b: 191 })
    expect(parseNativeGlassColor('rgba(255 128 0 / 50%)')).toEqual({ r: 255, g: 128, b: 0 })
  })

  it('无效值返回 null', () => {
    expect(parseNativeGlassColor('')).toBeNull()
    expect(parseNativeGlassColor('color-mix(in srgb, red 50%, blue)')).toBeNull()
    expect(parseNativeGlassColor('rgb(1, 2)')).toBeNull()
  })
})

describe('buildNativeGlassSnapshot', () => {
  it('过滤无效/过小/重复项，四舍五入到 0.5px，钳制圆角并携带主题色与悬停态', () => {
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
          hovered: true,
        },
        { id: 'play-button', kind: 'accent-circle', x: 0, y: 0, width: 44, height: 44 },
        { id: 'tiny', kind: 'accent-circle', x: 1, y: 1, width: 4, height: 4 },
        { id: 'bad', kind: 'accent-pill', x: Number.NaN, y: 0, width: 100, height: 40 },
        { id: 'sidebar-active', kind: 'accent-pill', x: 10, y: 20, width: 128, height: 48 },
        { id: 'card', kind: 'glass-panel', x: 20, y: 100, width: 300, height: 180, radius: 24 },
      ],
      1200.26,
      750.24,
      { r: 0, g: 172, b: 255 }
    )

    expect(snapshot).toEqual({
      viewport: { width: 1200.5, height: 750 },
      accent: { r: 0, g: 172, b: 255 },
      items: [
        {
          id: 'play-button',
          kind: 'accent-circle',
          x: 10,
          y: 20.5,
          width: 44,
          height: 44,
          radius: 22,
          hovered: true,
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
        {
          id: 'card',
          kind: 'glass-panel',
          x: 20,
          y: 100,
          width: 300,
          height: 180,
          radius: 24,
        },
      ],
    })
  })

  it('视口尺寸无效时回退 1，主题色缺失/越界时回退默认值并钳制通道', () => {
    expect(buildNativeGlassSnapshot([], 0, Number.NaN)).toEqual({
      viewport: { width: 1, height: 1 },
      accent: DEFAULT_NATIVE_GLASS_ACCENT,
      items: [],
    })
    expect(buildNativeGlassSnapshot([], 800, 600, { r: 300, g: -4, b: Number.NaN }).accent).toEqual(
      {
        r: 255,
        g: 0,
        b: DEFAULT_NATIVE_GLASS_ACCENT.b,
      }
    )
  })
})

describe('readNativeGlassAccent', () => {
  afterEach(() => {
    document.documentElement.style.removeProperty('--primary-color')
  })

  it('读取根元素 --primary-color，缺失或无法解析时回退默认色', () => {
    expect(readNativeGlassAccent(document)).toEqual(DEFAULT_NATIVE_GLASS_ACCENT)
    document.documentElement.style.setProperty('--primary-color', '#00acff')
    expect(readNativeGlassAccent(document)).toEqual({ r: 0, g: 172, b: 255 })
    document.documentElement.style.setProperty('--primary-color', 'var(--not-a-color)')
    expect(readNativeGlassAccent(document)).toEqual(DEFAULT_NATIVE_GLASS_ACCENT)
  })
})

describe('collectNativeGlassItemInputs', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    document.documentElement.style.removeProperty('--primary-color')
    vi.restoreAllMocks()
    delete (document as unknown as { elementFromPoint?: unknown }).elementFromPoint
  })

  it('采集底栏播放键与侧栏当前项，并读取计算圆角', () => {
    const play = makeTarget('pb-btn pb-btn-play', { x: 500, y: 640, width: 44, height: 44 })
    play.style.borderTopLeftRadius = '22px'

    const nav = makeTarget('sidebar-nav-item', { x: 10, y: 80, width: 128, height: 48 })
    nav.setAttribute('aria-current', 'page')
    nav.style.borderTopLeftRadius = '9999px'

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

  it('采集多个底栏控制键、胶囊与面板，并跳过被遮挡的项', () => {
    const play = makeTarget('pb-btn pb-btn-play', { x: 500, y: 640, width: 44, height: 44 })
    const prev = makeTarget('pb-btn', { x: 380, y: 641, width: 40, height: 40 })
    const next = makeTarget('pb-btn', { x: 452, y: 641, width: 40, height: 40 })
    const search = makeTarget('view-search-surface', { x: 600, y: 30, width: 260, height: 38 })
    const card = makeTarget('setting-card', { x: 260, y: 120, width: 520, height: 140 })
    const overlay = makeTarget('theme-overlay', { x: 300, y: 200, width: 240, height: 160 })
    const covered = makeTarget('theme-overlay', { x: 900, y: 420, width: 200, height: 120 })
    overlay.style.borderTopLeftRadius = '16px'
    card.style.borderTopLeftRadius = '24px'
    search.style.borderTopLeftRadius = '999px'
    prev.style.borderTopLeftRadius = '999px'
    next.style.borderTopLeftRadius = '999px'
    play.style.borderTopLeftRadius = '22px'

    document.body.append(play, prev, next, search, card, overlay, covered)
    const mask = document.createElement('div')
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: vi.fn((x: number, y: number) =>
        x >= 900 && x <= 1100 && y >= 420 && y <= 540 ? mask : null
      ),
    })

    const result = collectNativeGlassItemInputs(document)
    expect(result.map((item) => item.id)).toEqual([
      'play-button',
      'control-0',
      'control-1',
      'search-0',
      'setting-card-0',
      'overlay-0',
    ])
    expect(result.find((item) => item.id === 'control-0')).toMatchObject({
      kind: 'control-circle',
      width: 40,
      height: 40,
      radius: 999,
    })
    expect(result.find((item) => item.id === 'search-0')).toMatchObject({ kind: 'glass-pill' })
    expect(result.find((item) => item.id === 'setting-card-0')).toMatchObject({
      kind: 'glass-panel',
      radius: 24,
    })
    expect(result.find((item) => item.id === 'overlay-0')).toMatchObject({
      kind: 'glass-panel',
      radius: 16,
    })
  })

  it('跳过隐藏、透明、过小、视口外以及超过数量上限的目标', () => {
    const hidden = makeTarget('pb-btn', { x: 100, y: 100, width: 44, height: 44 })
    hidden.style.display = 'none'
    const transparent = makeTarget('pb-btn', { x: 160, y: 100, width: 44, height: 44 })
    transparent.style.opacity = '0'
    const tiny = makeTarget('pb-btn', { x: 220, y: 100, width: 4, height: 4 })
    const offscreen = makeTarget('pb-btn', { x: -80, y: 100, width: 44, height: 44 })
    const controls = Array.from({ length: 14 }, (_, index) =>
      makeTarget('pb-btn', { x: 40 + index * 44, y: 200, width: 40, height: 40 })
    )
    document.body.append(hidden, transparent, tiny, offscreen, ...controls)

    const result = collectNativeGlassItemInputs(document)
    expect(result).toHaveLength(12)
    expect(result[0].id).toBe('control-0')
    expect(result[11].id).toBe('control-11')
  })

  it('悬停控件带上 hovered 标记，非悬停/面板不携带', () => {
    const play = makeTarget('pb-btn pb-btn-play', { x: 500, y: 640, width: 44, height: 44 })
    const card = makeTarget('setting-card', { x: 260, y: 120, width: 520, height: 140 })
    vi.spyOn(play, 'matches').mockImplementation((selector) => selector === ':hover')
    document.body.append(play, card)

    const result = collectNativeGlassItemInputs(document)
    expect(result.find((item) => item.id === 'play-button')?.hovered).toBe(true)
    expect(result.find((item) => item.id === 'setting-card-0')?.hovered).toBeUndefined()
  })

  it('目标中心被弹层遮住时跳过该项，避免高光浮在遮罩上', () => {
    const play = makeTarget('pb-btn-play', { x: 500, y: 640, width: 44, height: 44 })
    const mask = document.createElement('div')
    document.body.append(play, mask)
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: vi.fn().mockReturnValue(mask),
    })

    expect(collectNativeGlassItemInputs(document)).toEqual([])
  })

  it('中心命中的是目标内部子元素时仍然保留', () => {
    const nav = makeTarget('sidebar-nav-item', { x: 10, y: 80, width: 128, height: 48 })
    nav.setAttribute('aria-current', 'page')
    const icon = document.createElement('span')
    nav.append(icon)
    document.body.append(nav)
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: vi.fn().mockReturnValue(icon),
    })

    expect(collectNativeGlassItemInputs(document)).toHaveLength(1)
  })
})
