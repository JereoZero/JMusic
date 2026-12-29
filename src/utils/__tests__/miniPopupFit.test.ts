import { describe, it, expect } from 'vitest'
import {
  resolveWorkAreaBounds,
  computeMaxPanelHeight,
  computePanelHeight,
  computeWindowSize,
  clampPopupPosition,
  computeMiniPopupLayout,
  DEFAULT_EDGE,
  FALLBACK_MAX_PANEL_HEIGHT,
  MIN_PANEL_HEIGHT,
  type MiniPopupWorkArea,
} from '../miniPopupFit'

const DESKTOP: MiniPopupWorkArea = { x: 0, y: 0, width: 1920, height: 1080 }

describe('resolveWorkAreaBounds', () => {
  it('workArea 缺失时退化为无界区域：min 为 0，max 为 MAX_SAFE_INTEGER', () => {
    expect(resolveWorkAreaBounds(null)).toEqual({
      minX: 0,
      minY: 0,
      maxX: Number.MAX_SAFE_INTEGER,
      maxY: Number.MAX_SAFE_INTEGER,
      workHeight: Number.MAX_SAFE_INTEGER,
    })
  })

  it('解析工作区坐标与尺寸：max 为右下角边界，workHeight 为纵向高度', () => {
    expect(resolveWorkAreaBounds({ x: 100, y: 80, width: 1800, height: 900 })).toEqual({
      minX: 100,
      minY: 80,
      maxX: 1900,
      maxY: 980,
      workHeight: 900,
    })
  })
})

describe('computeMaxPanelHeight', () => {
  it('无界工作区返回兜底上限 100000', () => {
    expect(computeMaxPanelHeight(resolveWorkAreaBounds(null))).toBe(FALLBACK_MAX_PANEL_HEIGHT)
  })

  it('有限工作区：高度减去上下边缘留白与阴影边距', () => {
    const bounds = resolveWorkAreaBounds(DESKTOP)
    // 1080 - 8*2 - 24*2 = 1016
    expect(computeMaxPanelHeight(bounds)).toBe(1016)
  })

  it('工作区过矮时不小于 120px 的最小兜底值', () => {
    const bounds = resolveWorkAreaBounds({ x: 0, y: 0, width: 1920, height: 100 })
    expect(computeMaxPanelHeight(bounds)).toBe(MIN_PANEL_HEIGHT)
  })

  it('自定义 edge / shadowPad 参与计算', () => {
    const bounds = resolveWorkAreaBounds(DESKTOP)
    // 1080 - 10*2 - 20*2 = 1020
    expect(computeMaxPanelHeight(bounds, 10, 20)).toBe(1020)
  })
})

describe('computePanelHeight', () => {
  it('自然高度不超上限时取自然高度', () => {
    expect(computePanelHeight(300, 500)).toBe(300)
  })

  it('自然高度超上限时夹到最大高度', () => {
    expect(computePanelHeight(800, 500)).toBe(500)
  })
})

describe('computeWindowSize', () => {
  it('透明窗口尺寸 = 面板尺寸 + 两侧阴影边距', () => {
    expect(computeWindowSize(208, 300)).toEqual({ winWidth: 256, winHeight: 348 })
    expect(computeWindowSize(280, 260)).toEqual({ winWidth: 328, winHeight: 308 })
  })
})

describe('clampPopupPosition', () => {
  const bounds = resolveWorkAreaBounds(DESKTOP)

  it('锚点在工作区内时，面板左上角对齐锚点减去阴影边距', () => {
    const size = { winWidth: 256, winHeight: 348 }
    expect(clampPopupPosition(400, 300, size, bounds)).toEqual({ left: 376, top: 276 })
  })

  it('锚点贴近右边界时，窗口右缘贴工作区边缘（保留 edge 留白）', () => {
    const size = { winWidth: 256, winHeight: 348 }
    // maxX - winWidth - edge = 1920 - 256 - 8 = 1656
    expect(clampPopupPosition(1900, 300, size, bounds)).toEqual({ left: 1656, top: 276 })
  })

  it('锚点贴近下边界时，窗口下缘贴工作区边缘（保留 edge 留白）', () => {
    const size = { winWidth: 256, winHeight: 648 }
    // maxY - winHeight - edge = 1080 - 648 - 8 = 424
    expect(clampPopupPosition(400, 1070, size, bounds)).toEqual({ left: 376, top: 424 })
  })

  it('锚点超出左/上边界时，贴工作区左/上边缘（保留 edge 留白）', () => {
    const size = { winWidth: 256, winHeight: 348 }
    expect(clampPopupPosition(0, 0, size, bounds)).toEqual({
      left: DEFAULT_EDGE,
      top: DEFAULT_EDGE,
    })
  })

  it('工作区带偏移时，夹取基准随工作区原点平移', () => {
    const offset = resolveWorkAreaBounds({ x: 100, y: 80, width: 1800, height: 900 })
    const size = { winWidth: 256, winHeight: 348 }
    // 左缘留白：100 + 8 = 108
    expect(clampPopupPosition(0, 0, size, offset)).toEqual({ left: 108, top: 88 })
    // 右缘：maxX - winWidth - edge = 1900 - 256 - 8 = 1636
    expect(clampPopupPosition(1890, 120, size, offset)).toEqual({ left: 1636, top: 96 })
  })

  it('无界工作区只按锚点减去阴影边距定位，不贴边', () => {
    const empty = resolveWorkAreaBounds(null)
    const size = { winWidth: 256, winHeight: 348 }
    expect(clampPopupPosition(400, 300, size, empty)).toEqual({ left: 376, top: 276 })
  })
})

describe('computeMiniPopupLayout', () => {
  const bounds = resolveWorkAreaBounds(DESKTOP)

  it('无二级菜单时与原主面板定位完全一致', () => {
    expect(
      computeMiniPopupLayout({
        anchorX: 400,
        anchorY: 300,
        mainWidth: 208,
        mainHeight: 300,
        bounds,
      })
    ).toEqual({
      windowWidth: 256,
      windowHeight: 348,
      windowLeft: 376,
      windowTop: 276,
      mainLeft: 24,
      mainTop: 24,
    })
  })

  it('右侧展开时二级菜单贴住主面板（重叠 2px），首行与父项对齐，主面板屏幕位置不变', () => {
    const layout = computeMiniPopupLayout({
      anchorX: 400,
      anchorY: 300,
      mainWidth: 208,
      mainHeight: 300,
      submenu: { width: 224, height: 220, anchorTop: 81 },
      bounds,
    })
    // 主面板屏幕坐标仍为 (400, 300)
    expect(layout.windowLeft + layout.mainLeft).toBe(400)
    expect(layout.windowTop + layout.mainTop).toBe(300)
    // 二级面板贴边：主右缘 608 - 2 = 606
    expect(layout.windowLeft + layout.submenu!.left).toBe(606)
    // 二级首行 = 二级面板顶 + 6px 内边距 = 父项行顶（主面板顶 + 87）
    expect(layout.windowTop + layout.submenu!.top + 6).toBe(300 + 87)
    expect(layout.windowWidth).toBe(606 + 224 - 376 + 24)
    // 主面板纵向 [300, 600]，二级面板 [381, 601]，并集 + 阴影边距
    expect(layout.windowHeight).toBe(601 - 300 + 48)
  })

  it('右侧放不下时翻转到左侧展开，主面板不移动', () => {
    const layout = computeMiniPopupLayout({
      anchorX: 1900,
      anchorY: 300,
      mainWidth: 208,
      mainHeight: 300,
      submenu: { width: 224, height: 220, anchorTop: 81 },
      bounds,
    })
    const mainAbsLeft = layout.windowLeft + layout.mainLeft
    const subAbsLeft = layout.windowLeft + layout.submenu!.left
    expect(mainAbsLeft).toBe(1680)
    expect(subAbsLeft).toBe(1680 - (224 - 2))
    expect(layout.windowWidth).toBe(mainAbsLeft + 208 - subAbsLeft + 48)
  })

  it('下方空间不足时只把二级面板向上夹回工作区，主面板顶部不动', () => {
    const layout = computeMiniPopupLayout({
      anchorX: 400,
      anchorY: 1070,
      mainWidth: 208,
      mainHeight: 300,
      submenu: { width: 224, height: 220, anchorTop: 300 },
      bounds,
    })
    const mainAbsTop = layout.windowTop + layout.mainTop
    const subAbsTop = layout.windowTop + layout.submenu!.top
    expect(mainAbsTop).toBe(748)
    expect(subAbsTop).toBe(1080 - 8 - 24 - 220)
    expect(subAbsTop + 220).toBeLessThanOrEqual(1080 - 8 - 24)
  })
})
