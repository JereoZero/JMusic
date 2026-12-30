import { describe, it, expect } from 'vitest'
import {
  clampOverlayPoint,
  placeAnchorRect,
  OVERLAY_EDGE_GAP,
  ANCHOR_GAP,
} from '../overlayPlacement'

const VIEWPORT = { width: 1024, height: 768 }

describe('clampOverlayPoint', () => {
  it('视口内的光标位置原样保留', () => {
    expect(clampOverlayPoint({ x: 200, y: 180 }, { width: 208, height: 220 }, VIEWPORT)).toEqual({
      left: 200,
      top: 180,
    })
  })

  it('靠近右边缘时夹回视口内并留出 8px 留白', () => {
    const result = clampOverlayPoint({ x: 1000, y: 180 }, { width: 208, height: 220 }, VIEWPORT)
    expect(result.left).toBe(VIEWPORT.width - 208 - OVERLAY_EDGE_GAP)
    expect(result.top).toBe(180)
  })

  it('靠近下边缘时夹回视口内', () => {
    const result = clampOverlayPoint({ x: 200, y: 760 }, { width: 208, height: 220 }, VIEWPORT)
    expect(result.top).toBe(VIEWPORT.height - 220 - OVERLAY_EDGE_GAP)
    expect(result.left).toBe(200)
  })

  it('左上贴边时至少保留边缘留白', () => {
    const result = clampOverlayPoint({ x: 0, y: 0 }, { width: 208, height: 220 }, VIEWPORT)
    expect(result.left).toBe(OVERLAY_EDGE_GAP)
    expect(result.top).toBe(OVERLAY_EDGE_GAP)
  })
})

describe('placeAnchorRect', () => {
  const ANCHOR = { left: 400, top: 300, right: 432, bottom: 332 }

  it('锚点下方左对齐展开，高度受可用空间约束', () => {
    const placement = placeAnchorRect(ANCHOR, 280, 260, VIEWPORT)
    expect(placement.left).toBe(400)
    expect(placement.top).toBe(ANCHOR.bottom + ANCHOR_GAP)
    // 下方空间 = 768 - 8 - 340 = 420，自然高度 260 放得下
    expect(placement.maxHeight).toBe(420)
  })

  it('右侧放不下时右对齐到锚点右边', () => {
    const nearRight = { left: 900, top: 300, right: 932, bottom: 332 }
    const placement = placeAnchorRect(nearRight, 280, 260, VIEWPORT)
    // 900 + 280 > 1016 → 右对齐；仍放不下就贴视口右边缘
    expect(placement.left).toBeLessThanOrEqual(VIEWPORT.width - 280 - OVERLAY_EDGE_GAP)
    expect(placement.left).toBe(nearRight.right - 280)
  })

  it('下方不够且上方也不够时，选空间更大的一侧并限制高度', () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 420 })
    try {
      const anchor = { left: 400, top: 180, right: 432, bottom: 212 }
      const placement = placeAnchorRect(anchor, 280, 480, { width: 1024, height: 420 })
      // 下方 192px > 上方 164px → 仍在下方展开
      expect(placement.top).toBe(anchor.bottom + ANCHOR_GAP)
      expect(placement.maxHeight).toBe(192)
    } finally {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 })
    }
  })

  it('锚点靠近底部时翻到按钮上方，用实际渲染高度贴住按钮', () => {
    const anchor = { left: 900, top: 620, right: 932, bottom: 660 }
    const placement = placeAnchorRect(anchor, 280, 260, { width: 1024, height: 700 })
    expect(placement.top).toBe(anchor.top - ANCHOR_GAP - 260)
    expect(placement.top).toBe(352)
  })

  it('紧凑视口上下单侧都放不下但视口放得下时，完整保留高度并夹回视口内', () => {
    const viewport = { width: 240, height: 240 }
    const anchor = { left: 120, top: 96, right: 160, bottom: 130 }
    const placement = placeAnchorRect(anchor, 224, 190, viewport)
    expect(placement.left).toBe(OVERLAY_EDGE_GAP)
    expect(placement.maxHeight).toBe(viewport.height - OVERLAY_EDGE_GAP * 2)
    expect(placement.top).toBeGreaterThanOrEqual(OVERLAY_EDGE_GAP)
    expect(placement.top + 190).toBeLessThanOrEqual(viewport.height - OVERLAY_EDGE_GAP)
  })

  it('无锚点时退化为视口居中小面板', () => {
    const placement = placeAnchorRect(undefined, 280, 260, VIEWPORT)
    expect(placement.left).toBe((VIEWPORT.width - 280) / 2)
    expect(placement.top).toBe((VIEWPORT.height - 260) / 2)
    expect(placement.maxHeight).toBe(VIEWPORT.height - OVERLAY_EDGE_GAP * 2)
  })
})
