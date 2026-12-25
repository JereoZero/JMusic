import { describe, it, expect } from 'vitest'
import {
  isValidSize,
  isValidPosition,
  toLogicalSize,
  classifyMiniResize,
  buildRestoreRecord,
  selectSafeRestore,
  deriveQueueResizeTarget,
  computeExpandedShift,
  shouldRestoreAfterCollapse,
  clampSavedPosition,
  deriveReadyFlags,
  FALLBACK_RESTORE_SIZE,
} from '../miniWindowState'
import {
  MINI_MIN_WINDOW_SIZE,
  MINI_MAX_WINDOW_SIZE,
  MINI_QUEUE_EXTENT,
} from '../miniWindowGeometry'

const AREA_1920_1080 = [{ position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } }]

describe('isValidSize / isValidPosition', () => {
  it('接受有限正尺寸与有限坐标，拒绝 NaN / 0 / 负数 / Infinity', () => {
    expect(isValidSize(320, 320)).toBe(true)
    expect(isValidSize(240, 500)).toBe(true)
    expect(isValidSize(NaN, 320)).toBe(false)
    expect(isValidSize(0, 320)).toBe(false)
    expect(isValidSize(-10, 320)).toBe(false)
    expect(isValidSize(Infinity, 320)).toBe(false)

    expect(isValidPosition({ x: 10, y: 20 })).toBe(true)
    expect(isValidPosition(null)).toBe(false)
    expect(isValidPosition(undefined)).toBe(false)
    expect(isValidPosition({ x: NaN, y: 20 })).toBe(false)
    expect(isValidPosition({ x: 'abc', y: 20 })).toBe(false)
  })
})

describe('toLogicalSize', () => {
  it('物理像素按缩放系数换算为逻辑像素', () => {
    expect(toLogicalSize({ width: 640, height: 640 }, 2)).toEqual({ width: 320, height: 320 })
    expect(toLogicalSize({ width: 800, height: 1200 }, 2)).toEqual({ width: 400, height: 600 })
  })

  it('缩放系数非法或结果非有效正尺寸时返回 null', () => {
    expect(toLogicalSize({ width: 640, height: 640 }, 0)).toBeNull()
    expect(toLogicalSize({ width: 640, height: 640 }, NaN)).toBeNull()
    expect(toLogicalSize({ width: 0, height: 640 }, 2)).toBeNull()
  })
})

describe('classifyMiniResize', () => {
  it('形状正确的正方形（队列关闭）不触发校正，记住当前边长', () => {
    const d = classifyMiniResize({ logicalWidth: 320, logicalHeight: 320, queueOpen: false })
    expect(d.looksFullscreen).toBe(false)
    expect(d.shouldEnforce).toBe(false)
    expect(d.persistSide).toBe(320)
  })

  it('队列打开时预期高度 = 边长 + 面板额外高度，形状匹配则不校正', () => {
    const d = classifyMiniResize({
      logicalWidth: 320,
      logicalHeight: 320 + MINI_QUEUE_EXTENT,
      queueOpen: true,
    })
    expect(d.shouldEnforce).toBe(false)
    expect(d.targetHeight).toBe(320 + MINI_QUEUE_EXTENT)
    expect(d.persistSide).toBe(320)
  })

  it('长方形（400×600）拉回 1:1，取较长边 600 并记住 600', () => {
    const d = classifyMiniResize({ logicalWidth: 400, logicalHeight: 600, queueOpen: false })
    expect(d.shouldEnforce).toBe(true)
    expect(d.targetSide).toBe(600)
    expect(d.targetHeight).toBe(600)
    expect(d.persistSide).toBe(600)
  })

  it('超过上限 800 的尺寸钳制到 800', () => {
    const d = classifyMiniResize({ logicalWidth: 1500, logicalHeight: 1500, queueOpen: false })
    expect(d.shouldEnforce).toBe(true)
    expect(d.targetSide).toBe(MINI_MAX_WINDOW_SIZE)
    expect(d.persistSide).toBe(MINI_MAX_WINDOW_SIZE)
  })

  it('队列打开时宽度 800、高度 600 视为疑似全屏/最大化，交由 Rust 侧复核', () => {
    const d = classifyMiniResize({ logicalWidth: 800, logicalHeight: 600, queueOpen: false })
    expect(d.looksFullscreen).toBe(true)
  })

  it('队列打开时高度不符预期即判为需要校正', () => {
    const d = classifyMiniResize({ logicalWidth: 320, logicalHeight: 320, queueOpen: true })
    expect(d.shouldEnforce).toBe(true)
    expect(d.targetHeight).toBe(320 + MINI_QUEUE_EXTENT)
  })

  it('低于下限 240 的正方形不触发强制校正，持久化边长回收到下限', () => {
    const d = classifyMiniResize({ logicalWidth: 200, logicalHeight: 200, queueOpen: false })
    expect(d.shouldEnforce).toBe(false)
    expect(d.persistSide).toBe(MINI_MIN_WINDOW_SIZE)
  })

  it('边界值 240 与 800 的正方形都保持正确形状', () => {
    const low = classifyMiniResize({ logicalWidth: 240, logicalHeight: 240, queueOpen: false })
    expect(low.shouldEnforce).toBe(false)
    expect(low.persistSide).toBe(240)
    const high = classifyMiniResize({ logicalWidth: 800, logicalHeight: 800, queueOpen: false })
    expect(high.shouldEnforce).toBe(false)
    expect(high.persistSide).toBe(800)
  })
})

describe('buildRestoreRecord / selectSafeRestore', () => {
  it('有效尺寸与位置构造带坐标的恢复记录', () => {
    const record = buildRestoreRecord({
      logicalWidth: 1200.4,
      logicalHeight: 750.6,
      mainPos: { x: 2000, y: 300 },
    })
    expect(record).toEqual({ width: 1200, height: 751, x: 2000, y: 300 })
  })

  it('尺寸非法时回退兜底尺寸且不带坐标；位置非法时只保留尺寸', () => {
    const fallback = buildRestoreRecord({
      logicalWidth: NaN,
      logicalHeight: 300,
      mainPos: { x: 10, y: 20 },
    })
    expect(fallback).toEqual({ ...FALLBACK_RESTORE_SIZE })

    const noPos = buildRestoreRecord({
      logicalWidth: 1000,
      logicalHeight: 700,
      mainPos: null,
    })
    expect(noPos).toEqual({ width: 1000, height: 700 })
  })

  it('selectSafeRestore：有效记录原样返回，null 或非法尺寸回退兜底', () => {
    const record = { width: 1000, height: 700, x: 10, y: 20 }
    expect(selectSafeRestore(record)).toEqual(record)
    expect(selectSafeRestore(null)).toEqual({ ...FALLBACK_RESTORE_SIZE })
    expect(selectSafeRestore({ width: 0, height: 700 })).toEqual({ ...FALLBACK_RESTORE_SIZE })
  })
})

describe('deriveQueueResizeTarget', () => {
  it('由物理尺寸 + 缩放系数推导目标边长与高度', () => {
    expect(
      deriveQueueResizeTarget({
        physicalWidth: 640,
        physicalHeight: 640,
        scale: 2,
        queueOpen: false,
      })
    ).toEqual({ side: 320, targetHeight: 320 })
    expect(
      deriveQueueResizeTarget({
        physicalWidth: 640,
        physicalHeight: 976,
        scale: 2,
        queueOpen: true,
      })
    ).toEqual({ side: 320, targetHeight: 320 + MINI_QUEUE_EXTENT })
  })

  it('边长在 [240, 800] 内钳制', () => {
    expect(
      deriveQueueResizeTarget({
        physicalWidth: 1600,
        physicalHeight: 1600,
        scale: 2,
        queueOpen: false,
      })
    ).toEqual({ side: 800, targetHeight: 800 })
    expect(
      deriveQueueResizeTarget({
        physicalWidth: 480,
        physicalHeight: 480,
        scale: 2,
        queueOpen: false,
      })
    ).toEqual({ side: 240, targetHeight: 240 })
  })

  it('缩放系数非法或尺寸无效时返回 null', () => {
    expect(
      deriveQueueResizeTarget({
        physicalWidth: 640,
        physicalHeight: 640,
        scale: 0,
        queueOpen: false,
      })
    ).toBeNull()
    expect(
      deriveQueueResizeTarget({ physicalWidth: 0, physicalHeight: 640, scale: 2, queueOpen: false })
    ).toBeNull()
  })
})

describe('computeExpandedShift', () => {
  it('窗口探出工作区右下角时夹回可用范围（物理坐标换算）', () => {
    const shifted = computeExpandedShift({
      original: { x: 1700, y: 900 },
      side: 320,
      targetHeight: 320,
      scale: 1,
      workAreas: AREA_1920_1080,
    })
    expect(shifted).toEqual({ x: 1600, y: 760 })
  })

  it('原位贴合时返回 null（不移动）；工作区为空也返回 null', () => {
    expect(
      computeExpandedShift({
        original: { x: 300, y: 180 },
        side: 320,
        targetHeight: 320,
        scale: 1,
        workAreas: AREA_1920_1080,
      })
    ).toBeNull()
    expect(
      computeExpandedShift({
        original: { x: 5000, y: 5000 },
        side: 320,
        targetHeight: 320,
        scale: 1,
        workAreas: [],
      })
    ).toBeNull()
  })
})

describe('shouldRestoreAfterCollapse', () => {
  const shift = { original: { x: 300, y: 180 }, shifted: { x: 300, y: 400 } }

  it('当前位置仍在自动上移后的位置（2px 容差）时恢复原位置', () => {
    expect(shouldRestoreAfterCollapse({ current: { x: 301, y: 401 }, shift })).toBe(true)
  })

  it('偏离超过 2px、当前位置或 shift 为空时不恢复', () => {
    expect(shouldRestoreAfterCollapse({ current: { x: 400, y: 400 }, shift })).toBe(false)
    expect(shouldRestoreAfterCollapse({ current: null, shift })).toBe(false)
    expect(shouldRestoreAfterCollapse({ current: { x: 300, y: 400 }, shift: null })).toBe(false)
  })
})

describe('clampSavedPosition', () => {
  it('工作区为空时原样返回保存位置', () => {
    expect(
      clampSavedPosition({
        position: { x: 300, y: 180 },
        sideLogical: 320,
        scaleFactor: 2,
        extraHeightLogical: 0,
        workAreas: [],
      })
    ).toEqual({ x: 300, y: 180 })
  })

  it('完全离屏的位置按正方形尺寸夹回最近显示器', () => {
    expect(
      clampSavedPosition({
        position: { x: 5000, y: 5000 },
        sideLogical: 320,
        scaleFactor: 2,
        extraHeightLogical: 0,
        workAreas: AREA_1920_1080,
      })
    ).toEqual({ x: 1280, y: 440 })
  })

  it('队列打开时按展开后的高度走扩展夹取规则', () => {
    const area = { position: { x: 0, y: 0 }, size: { width: 1920, height: 1040 } }
    const targetHeight = 320 + MINI_QUEUE_EXTENT
    const shifted = clampSavedPosition({
      position: { x: 1700, y: 700 },
      sideLogical: 320,
      scaleFactor: 1,
      extraHeightLogical: MINI_QUEUE_EXTENT,
      workAreas: [area],
    })
    expect(shifted.x).toBe(1600)
    expect(shifted.y).toBe(1040 - targetHeight)
    expect(shifted.y + targetHeight).toBe(1040)
  })
})

describe('deriveReadyFlags', () => {
  it('进入 mini 时两个就绪标记都置 false', () => {
    expect(deriveReadyFlags(true, false)).toEqual({ miniReady: false, normalReady: false })
    expect(deriveReadyFlags(true, true)).toEqual({ miniReady: false, normalReady: false })
  })

  it('退出 mini：有待恢复记录时 normalReady 置 false，否则保持 true', () => {
    expect(deriveReadyFlags(false, true)).toEqual({ miniReady: false, normalReady: false })
    expect(deriveReadyFlags(false, false)).toEqual({ miniReady: false, normalReady: true })
  })
})
