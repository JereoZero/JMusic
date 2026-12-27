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
  computeInitialMiniPosition,
  deriveReadyFlags,
  FALLBACK_RESTORE_SIZE,
  MINI_SQUARE_QUIET_MS,
  MINI_MOVE_SAVE_THROTTLE_MS,
  createResizeEnforcerState,
  requestResizeEnforcement,
  releaseResizeEnforcer,
  resetResizeEnforcerState,
  createMoveSaveState,
  queueMovedPosition,
  flushMovedPosition,
  resetMoveSaveState,
} from '../miniWindowState'
import {
  MINI_MIN_WINDOW_SIZE,
  MINI_MAX_WINDOW_SIZE,
  MINI_QUEUE_EXTENT,
  clampExpandedWindowToWorkAreas,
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

describe('resize 静默期状态机（S4-06）', () => {
  it('空闲时收到有效尺寸立即进入 enforcing 并清空待处理值', () => {
    const next = requestResizeEnforcement(createResizeEnforcerState(), {
      width: 800,
      height: 1200,
    })
    expect(next.shouldApply).toBe(true)
    expect(next.state).toEqual({ enforcing: true, lastPayload: null })
  })

  it('enforcing 期间只排队最新 payload，非法尺寸忽略且不覆盖已排队值', () => {
    let state = requestResizeEnforcement(createResizeEnforcerState(), {
      width: 800,
      height: 1200,
    }).state
    const queued1 = requestResizeEnforcement(state, { width: 1000, height: 600 })
    expect(queued1.shouldApply).toBe(false)
    state = queued1.state
    expect(state.lastPayload).toEqual({ width: 1000, height: 600 })

    const invalid = requestResizeEnforcement(state, { width: NaN, height: 600 })
    expect(invalid.shouldApply).toBe(false)
    expect(invalid.state.lastPayload).toEqual({ width: 1000, height: 600 })

    const queued2 = requestResizeEnforcement(invalid.state, { width: 900, height: 900 })
    expect(queued2.state.lastPayload).toEqual({ width: 900, height: 900 })
  })

  it('静默期结束返回最新排队 payload 并复位；没有排队或 reset 时清空', () => {
    const queued = requestResizeEnforcement(
      requestResizeEnforcement(createResizeEnforcerState(), { width: 800, height: 800 }).state,
      { width: 500, height: 500 }
    ).state
    const released = releaseResizeEnforcer(queued)
    expect(released.state).toEqual({ enforcing: false, lastPayload: null })
    expect(released.nextPayload).toEqual({ width: 500, height: 500 })

    const empty = releaseResizeEnforcer(createResizeEnforcerState())
    expect(empty.nextPayload).toBeNull()
    expect(resetResizeEnforcerState()).toEqual({ enforcing: false, lastPayload: null })
    expect(MINI_SQUARE_QUIET_MS).toBe(60)
  })
})

describe('mini 拖动位置节流状态（S4-06）', () => {
  it('有效拖动位置取整并覆盖 pending；非法位置忽略且不重排定时器', () => {
    const initial = createMoveSaveState()
    const bad = queueMovedPosition(initial, { x: NaN, y: 20 })
    expect(bad.shouldReschedule).toBe(false)
    expect(bad.state.pending).toBeNull()

    const first = queueMovedPosition(initial, { x: 880.6, y: 420.2 })
    expect(first.shouldReschedule).toBe(true)
    expect(first.state.pending).toEqual({ x: 881, y: 420 })

    const second = queueMovedPosition(first.state, { x: -2560, y: 120 })
    expect(second.state.pending).toEqual({ x: -2560, y: 120 })
  })

  it('定时器到点取走最新位置并清空；重复 flush 返回 null；reset 丢弃未写值', () => {
    const queued = queueMovedPosition(createMoveSaveState(), { x: 10, y: 20 }).state
    const flushed = flushMovedPosition(queued)
    expect(flushed.position).toEqual({ x: 10, y: 20 })
    expect(flushed.state.pending).toBeNull()
    expect(flushMovedPosition(flushed.state).position).toBeNull()

    const pending = queueMovedPosition(createMoveSaveState(), { x: 30, y: 40 }).state
    expect(resetMoveSaveState()).toEqual({ pending: null })
    expect(pending.pending).toEqual({ x: 30, y: 40 })
    expect(MINI_MOVE_SAVE_THROTTLE_MS).toBe(120)
  })
})

describe('多显示器 / 混合 DPI / 全屏边界（S4-09）', () => {
  const primary = {
    position: { x: 0, y: 0 },
    size: { width: 1920, height: 1080 },
    scaleFactor: 2,
  }
  const leftVertical = {
    position: { x: -2560, y: -200 },
    size: { width: 2560, height: 1440 },
    scaleFactor: 1.5,
  }
  const rightSecondary = {
    position: { x: 1920, y: 0 },
    size: { width: 2560, height: 1440 },
    scaleFactor: 1.5,
  }

  it('clampSavedPosition：保存位置在副屏时按副屏自身 DPI 换算物理尺寸，不沿用主屏 scaleFactor', () => {
    // 主屏 Retina 2x，副屏 1.5x；320 逻辑边在副屏为 480 物理像素，最大 x = 1920 + 2560 - 480 = 4000
    const position = clampSavedPosition({
      position: { x: 4450, y: 100 },
      sideLogical: 320,
      scaleFactor: 2,
      extraHeightLogical: 0,
      workAreas: [primary, rightSecondary],
    })
    expect(position).toEqual({ x: 4000, y: 100 })

    // 展开队列时按当前平台间距计算物理高度（间距 8/12 随平台变化），底部贴住工作区下沿
    const expandedHeight = Math.round((320 + MINI_QUEUE_EXTENT) * 1.5)
    const expanded = clampSavedPosition({
      position: { x: 4300, y: 1400 },
      sideLogical: 320,
      scaleFactor: 2,
      extraHeightLogical: MINI_QUEUE_EXTENT,
      workAreas: [primary, rightSecondary],
    })
    expect(expanded).toEqual({ x: 4000, y: 1440 - expandedHeight })
  })

  it('clampSavedPosition：副屏位于负坐标（左侧/上方）时可见位置保持不动，外接屏断开后夹回主屏', () => {
    const visible = clampSavedPosition({
      position: { x: -2000, y: 100 },
      sideLogical: 320,
      scaleFactor: 2,
      extraHeightLogical: 0,
      workAreas: [primary, leftVertical],
    })
    expect(visible).toEqual({ x: -2000, y: 100 })

    // 副屏已断开，仅剩主屏：按主屏 2x 宽 640 夹回 (0, 100)
    const disconnected = clampSavedPosition({
      position: { x: -2000, y: 100 },
      sideLogical: 320,
      scaleFactor: 2,
      extraHeightLogical: 0,
      workAreas: [primary],
    })
    expect(disconnected).toEqual({ x: 0, y: 100 })
  })

  it('clampExpandedWindowToWorkAreas：完全离屏时选择最近的显示器，而不是固定第一个工作区', () => {
    const width = 640
    const height = 588
    // 窗口在左侧显示器外侧更近；工作区顺序把主屏放第一位，仍应夹到左侧屏
    const leftOffscreen = clampExpandedWindowToWorkAreas({ x: -4200, y: 1200 }, width, height, [
      primary,
      leftVertical,
    ])
    expect(leftOffscreen.x).toBe(-2560)
    expect(leftOffscreen.y).toBe(1440 - 200 - height)

    // 多屏均可见时保持原位
    expect(
      clampExpandedWindowToWorkAreas({ x: -2000, y: 100 }, width, height, [primary, leftVertical])
    ).toEqual({ x: -2000, y: 100 })
  })

  it('混合 DPI 物理/逻辑换算：scale 1.25 / 1.5 / 2 下 800 逻辑边界正确分类', () => {
    const at125 = toLogicalSize({ width: 1000, height: 1000 }, 1.25)
    expect(at125).toEqual({ width: 800, height: 800 })
    expect(
      classifyMiniResize({
        logicalWidth: at125!.width,
        logicalHeight: at125!.height,
        queueOpen: false,
      })
    ).toMatchObject({
      looksFullscreen: false,
      shouldEnforce: false,
      persistSide: 800,
    })

    const at15 = toLogicalSize({ width: 1200, height: 1200 }, 1.5)
    expect(at15).toEqual({ width: 800, height: 800 })
    expect(
      classifyMiniResize({
        logicalWidth: at15!.width,
        logicalHeight: at15!.height,
        queueOpen: false,
      }).looksFullscreen
    ).toBe(false)

    // 1202 / 1.5 ≈ 801.33 超过上限，判定疑似全屏/需要校正
    const aboveMax = toLogicalSize({ width: 1202, height: 1202 }, 1.5)!
    const decision = classifyMiniResize({
      logicalWidth: aboveMax.width,
      logicalHeight: aboveMax.height,
      queueOpen: false,
    })
    expect(decision.looksFullscreen).toBe(true)
    expect(decision.shouldEnforce).toBe(true)
    expect(decision.targetSide).toBe(800)
  })

  it('deriveQueueResizeTarget：各 DPI 下物理边长换算与队列面板高度正确', () => {
    expect(
      deriveQueueResizeTarget({
        physicalWidth: 1000,
        physicalHeight: 1000,
        scale: 1.25,
        queueOpen: false,
      })
    ).toEqual({ side: 800, targetHeight: 800 })
    expect(
      deriveQueueResizeTarget({
        physicalWidth: 480,
        physicalHeight: 882,
        scale: 1.5,
        queueOpen: true,
      })
    ).toEqual({ side: 320, targetHeight: 320 + MINI_QUEUE_EXTENT })
    expect(
      deriveQueueResizeTarget({
        physicalWidth: 640,
        physicalHeight: 640,
        scale: 2,
        queueOpen: false,
      })
    ).toEqual({ side: 320, targetHeight: 320 })
  })

  it('副屏高 DPI 全屏尺寸（2560×1440 @1.5x → 1706×960 逻辑）判为疑似全屏', () => {
    const logical = toLogicalSize({ width: 2560, height: 1440 }, 1.5)!
    const d = classifyMiniResize({
      logicalWidth: logical.width,
      logicalHeight: logical.height,
      queueOpen: false,
    })
    expect(d.looksFullscreen).toBe(true)
    expect(d.shouldEnforce).toBe(true)
    expect(d.targetSide).toBe(800)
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

describe('computeInitialMiniPosition', () => {
  it('无保存位置时按居中主窗口左上角落位，而不是把小窗留在屏幕中央', () => {
    const areas = [{ position: { x: 0, y: 0 }, size: { width: 3840, height: 2160 } }]
    const pos = computeInitialMiniPosition({
      centeredMini: { x: 1680, y: 840 },
      miniSideLogical: 240,
      mainSizeLogical: FALLBACK_RESTORE_SIZE,
      scaleFactor: 2,
      extraHeightLogical: 0,
      workAreas: areas,
    })
    expect(pos).toEqual({ x: 720, y: 330 })
  })

  it('工作区较小时把默认落点夹回屏幕内', () => {
    const areas = [{ position: { x: 0, y: 0 }, size: { width: 1024, height: 768 } }]
    const pos = computeInitialMiniPosition({
      centeredMini: { x: 392, y: 264 },
      miniSideLogical: 240,
      mainSizeLogical: FALLBACK_RESTORE_SIZE,
      scaleFactor: 1,
      extraHeightLogical: 0,
      workAreas: areas,
    })
    expect(pos).toEqual({ x: 0, y: 9 })
  })
})
