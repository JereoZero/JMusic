import { describe, expect, it } from 'vitest'
import {
  AURA_MINI_CARD_SIZE,
  AURA_SLEEVE_HERO_MAX,
  isAuraStagePhase,
  resolveAuraOrigin,
  resolveAuraSleeveFrame,
} from '../auraTransitionMotion'

describe('Aura Mini ↔ 全屏歌词转场运动参数', () => {
  it('阶段分类只把真正需要全屏舞台的相位交给 AuraTransitionStage', () => {
    expect(isAuraStagePhase('idle')).toBe(false)
    expect(isAuraStagePhase('mini-prelude')).toBe(false)
    expect(isAuraStagePhase('expanding')).toBe(true)
    expect(isAuraStagePhase('lyrics-reveal')).toBe(true)
    expect(isAuraStagePhase('lyrics-veil')).toBe(true)
    expect(isAuraStagePhase('shrinking')).toBe(true)
    expect(isAuraStagePhase('mini-reveal')).toBe(true)
  })

  it('方向锚点缺失时退回居中，越界值夹到 0..1', () => {
    expect(resolveAuraOrigin(null)).toEqual({ originX: 0.5, originY: 0.5 })
    expect(resolveAuraOrigin({ originX: 0.24, originY: 0.82, shiftX: 0, shiftY: 8 })).toEqual({
      originX: 0.24,
      originY: 0.82,
    })
    expect(resolveAuraOrigin({ originX: -3, originY: 4, shiftX: 0, shiftY: 0 })).toEqual({
      originX: 0,
      originY: 1,
    })
  })

  it('进入阶段袖卡先以 240px 挂在 Mini 方向锚点，再滑到中央放大到 hero 尺寸', () => {
    const origin = { originX: 0.2, originY: 0.8 }
    const waiting = resolveAuraSleeveFrame({
      phase: 'expanding',
      origin,
      centered: false,
      veilShown: false,
      canStart: false,
    })
    expect(waiting.visible).toBe(false)
    expect(waiting.style.opacity).toBe(0)

    const atOrigin = resolveAuraSleeveFrame({
      phase: 'expanding',
      origin,
      centered: false,
      veilShown: false,
      canStart: true,
    })
    expect(atOrigin.visible).toBe(true)
    expect(atOrigin.style).toMatchObject({
      left: '20%',
      top: '80%',
      width: `${AURA_MINI_CARD_SIZE}px`,
      height: `${AURA_MINI_CARD_SIZE}px`,
      opacity: 1,
    })

    const centered = resolveAuraSleeveFrame({
      phase: 'expanding',
      origin,
      centered: true,
      veilShown: false,
      canStart: true,
    })
    expect(centered.style).toMatchObject({
      left: '50%',
      top: '50%',
      width: `min(${AURA_SLEEVE_HERO_MAX}px, 100vmin)`,
      height: `min(${AURA_SLEEVE_HERO_MAX}px, 100vmin)`,
      opacity: 1,
    })
  })

  it('歌词揭示阶段袖卡放大 12% 淡出；歌词退出幕布阶段袖卡从 0.94 轻抬浮现', () => {
    const revealing = resolveAuraSleeveFrame({
      phase: 'lyrics-reveal',
      origin: { originX: 0.5, originY: 0.5 },
      centered: true,
      veilShown: false,
      canStart: true,
    })
    expect(revealing.visible).toBe(true)
    expect(revealing.style.opacity).toBe(0)
    expect(revealing.style.transform).toContain('scale(1.12)')

    const veilBefore = resolveAuraSleeveFrame({
      phase: 'lyrics-veil',
      origin: { originX: 0.5, originY: 0.5 },
      centered: false,
      veilShown: false,
      canStart: true,
    })
    expect(veilBefore.style.opacity).toBe(0)
    expect(veilBefore.style.transform).toContain('scale(0.94)')

    const veilShown = resolveAuraSleeveFrame({
      phase: 'lyrics-veil',
      origin: { originX: 0.5, originY: 0.5 },
      centered: false,
      veilShown: true,
      canStart: true,
    })
    expect(veilShown.style.opacity).toBe(1)
    expect(veilShown.style.transform).toContain('scale(1)')
  })

  it('缩回 Mini 时袖卡随 100vmin 收束到整张封面；落位阶段轻放大淡出交接真实 Mini', () => {
    const shrinking = resolveAuraSleeveFrame({
      phase: 'shrinking',
      origin: { originX: 0.5, originY: 0.5 },
      centered: true,
      veilShown: true,
      canStart: true,
    })
    expect(shrinking.style).toMatchObject({
      left: '50%',
      top: '50%',
      width: `min(${AURA_SLEEVE_HERO_MAX}px, 100vmin)`,
      height: `min(${AURA_SLEEVE_HERO_MAX}px, 100vmin)`,
      opacity: 1,
    })

    const settling = resolveAuraSleeveFrame({
      phase: 'mini-reveal',
      origin: { originX: 0.5, originY: 0.5 },
      centered: true,
      veilShown: true,
      canStart: true,
    })
    expect(settling.visible).toBe(true)
    expect(settling.style.opacity).toBe(0)
    expect(settling.style.transform).toContain('scale(1.025)')
  })

  it('量到歌词页封面落点时：袖卡落到真实封面的中心、尺寸、圆角与暂停倾斜，而不是中央大卡', () => {
    const target = {
      cx: 255,
      cy: 302,
      width: 241,
      height: 241,
      radius: 30.6,
      rotation: -2.2,
    }
    const landed = resolveAuraSleeveFrame({
      phase: 'expanding',
      origin: { originX: 0.5, originY: 0.5 },
      centered: true,
      veilShown: false,
      canStart: true,
      target,
    })
    expect(landed.visible).toBe(true)
    expect(landed.style).toMatchObject({
      left: '255px',
      top: '302px',
      width: '241px',
      height: '241px',
      opacity: 1,
      borderRadius: '30.6px',
    })
    expect(landed.style.transform).toContain('rotate(-2.2deg)')
    expect(landed.style.transform).toContain('scale(1)')

    const revealing = resolveAuraSleeveFrame({
      phase: 'lyrics-reveal',
      origin: { originX: 0.5, originY: 0.5 },
      centered: true,
      veilShown: false,
      canStart: true,
      target,
    })
    expect(revealing.style).toMatchObject({
      left: '255px',
      top: '302px',
      width: '241px',
      height: '241px',
      opacity: 0,
      borderRadius: '30.6px',
    })
    expect(revealing.style.transform).not.toContain('scale(1.12)')

    const veilHidden = resolveAuraSleeveFrame({
      phase: 'lyrics-veil',
      origin: { originX: 0.5, originY: 0.5 },
      centered: false,
      veilShown: false,
      canStart: true,
      target,
    })
    expect(veilHidden.style).toMatchObject({ left: '255px', width: '241px', opacity: 0 })
    const veilShown = resolveAuraSleeveFrame({
      phase: 'lyrics-veil',
      origin: { originX: 0.5, originY: 0.5 },
      centered: false,
      veilShown: true,
      canStart: true,
      target,
    })
    expect(veilShown.style).toMatchObject({ left: '255px', width: '241px', opacity: 1 })

    // 窗口未缩回前保持贴住歌词封面（小窗媒体查询接管前的帧不再跳到中央 420）
    const shrinking = resolveAuraSleeveFrame({
      phase: 'shrinking',
      origin: { originX: 0.5, originY: 0.5 },
      centered: true,
      veilShown: true,
      canStart: true,
      target,
    })
    expect(shrinking.style).toMatchObject({
      left: '255px',
      top: '302px',
      width: '241px',
      opacity: 1,
    })

    // 落位阶段仍回到整张小窗封面的 hero 帧淡出交接真实 Mini
    const settling = resolveAuraSleeveFrame({
      phase: 'mini-reveal',
      origin: { originX: 0.5, originY: 0.5 },
      centered: true,
      veilShown: true,
      canStart: true,
      target,
    })
    expect(settling.style).toMatchObject({
      left: '50%',
      top: '50%',
      width: `min(${AURA_SLEEVE_HERO_MAX}px, 100vmin)`,
      opacity: 0,
    })
  })
})
