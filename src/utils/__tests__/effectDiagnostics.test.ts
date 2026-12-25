import { describe, expect, it } from 'vitest'
import {
  DEFAULT_EFFECT_DIAGNOSTICS,
  EFFECT_DIAGNOSTIC_IDS,
  EFFECT_DIAGNOSTIC_OPTIONS,
  areAllEffectsDisabled,
  areAllEffectsEnabled,
  getActiveEffectDiagnostics,
  isValidEffectDiagnosticId,
  normalizeEffectDiagnostics,
  type EffectDiagnosticsState,
} from '../effectDiagnostics'

describe('effectDiagnostics 诊断项定义', () => {
  it('固定覆盖五类效果，id 唯一且与选项表一致', () => {
    expect(EFFECT_DIAGNOSTIC_OPTIONS).toHaveLength(5)
    expect(EFFECT_DIAGNOSTIC_IDS).toEqual([
      'backdropGlass',
      'coverBlur',
      'shadowGlow',
      'animation',
      'hoverGlass',
    ])
    expect(new Set(EFFECT_DIAGNOSTIC_IDS).size).toBe(EFFECT_DIAGNOSTIC_IDS.length)
    for (const option of EFFECT_DIAGNOSTIC_OPTIONS) {
      expect(option.dataAttr.startsWith('data-effect-')).toBe(true)
      expect(option.label.length).toBeGreaterThan(0)
      expect(option.description.length).toBeGreaterThan(0)
    }
  })

  it('默认全部开启：保证正式体验与改动前一致', () => {
    for (const id of EFFECT_DIAGNOSTIC_IDS) {
      expect(DEFAULT_EFFECT_DIAGNOSTICS[id]).toBe(true)
    }
    expect(areAllEffectsEnabled(DEFAULT_EFFECT_DIAGNOSTICS)).toBe(true)
    expect(areAllEffectsDisabled(DEFAULT_EFFECT_DIAGNOSTICS)).toBe(false)
  })

  it('isValidEffectDiagnosticId 只承认已知五类 id', () => {
    expect(isValidEffectDiagnosticId('backdropGlass')).toBe(true)
    expect(isValidEffectDiagnosticId('hoverGlass')).toBe(true)
    expect(isValidEffectDiagnosticId('unknown')).toBe(false)
    expect(isValidEffectDiagnosticId(null)).toBe(false)
    expect(isValidEffectDiagnosticId(undefined)).toBe(false)
  })
})

describe('normalizeEffectDiagnostics 持久化归一化', () => {
  it('空值 / 脏数据回退到默认全开', () => {
    expect(normalizeEffectDiagnostics(undefined)).toEqual(DEFAULT_EFFECT_DIAGNOSTICS)
    expect(normalizeEffectDiagnostics(null)).toEqual(DEFAULT_EFFECT_DIAGNOSTICS)
    expect(normalizeEffectDiagnostics('bogus')).toEqual(DEFAULT_EFFECT_DIAGNOSTICS)
    expect(normalizeEffectDiagnostics({})).toEqual(DEFAULT_EFFECT_DIAGNOSTICS)
  })

  it('保留已保存的布尔值，缺省项补开启，非法值与未知键丢弃', () => {
    const normalized = normalizeEffectDiagnostics({
      backdropGlass: false,
      coverBlur: 'no',
      shadowGlow: 0,
      unknownKey: false,
    })
    expect(normalized.backdropGlass).toBe(false)
    expect(normalized.coverBlur).toBe(true)
    expect(normalized.shadowGlow).toBe(true)
    expect(normalized.animation).toBe(true)
    expect(normalized.hoverGlass).toBe(true)
    expect(Object.prototype.hasOwnProperty.call(normalized, 'unknownKey')).toBe(false)
  })
})

describe('getActiveEffectDiagnostics 开发者模式 gating', () => {
  const saved: EffectDiagnosticsState = {
    backdropGlass: false,
    coverBlur: false,
    shadowGlow: false,
    animation: false,
    hoverGlass: false,
  }

  it('开发者模式关闭：即使保存了关闭项，也按全开（默认观感）向下游生效', () => {
    const active = getActiveEffectDiagnostics(false, saved)
    expect(active).toEqual(DEFAULT_EFFECT_DIAGNOSTICS)
    expect(areAllEffectsEnabled(active)).toBe(true)
  })

  it('开发者模式开启：按保存的开关状态生效', () => {
    const active = getActiveEffectDiagnostics(true, saved)
    expect(active).toEqual(saved)
    expect(areAllEffectsDisabled(active)).toBe(true)

    const partial = getActiveEffectDiagnostics(true, DEFAULT_EFFECT_DIAGNOSTICS)
    expect(partial).toEqual(DEFAULT_EFFECT_DIAGNOSTICS)
  })
})

describe('全量开关判定', () => {
  it('areAllEffectsEnabled / areAllEffectsDisabled 按五项聚合', () => {
    const disabled: EffectDiagnosticsState = {
      backdropGlass: false,
      coverBlur: false,
      shadowGlow: false,
      animation: false,
      hoverGlass: false,
    }
    expect(areAllEffectsDisabled(disabled)).toBe(true)
    expect(areAllEffectsEnabled(disabled)).toBe(false)

    const mixed: EffectDiagnosticsState = { ...disabled, coverBlur: true }
    expect(areAllEffectsEnabled(mixed)).toBe(false)
    expect(areAllEffectsDisabled(mixed)).toBe(false)
  })
})
