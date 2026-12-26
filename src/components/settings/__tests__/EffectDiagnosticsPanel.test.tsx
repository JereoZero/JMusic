import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, fireEvent } from '../../../test/utils'
import EffectDiagnosticsPanel from '../EffectDiagnosticsPanel'
import { useEffectDiagnosticsStore } from '../../../stores/effectDiagnosticsStore'
import {
  DEFAULT_EFFECT_DIAGNOSTICS,
  EFFECT_DIAGNOSTIC_OPTIONS,
} from '../../../utils/effectDiagnostics'

describe('EffectDiagnosticsPanel', () => {
  beforeEach(() => {
    useEffectDiagnosticsStore.setState({ effects: { ...DEFAULT_EFFECT_DIAGNOSTICS } })
  })

  it('默认渲染五类开关且全部开启，「全部恢复」处于禁用态', () => {
    render(<EffectDiagnosticsPanel />)

    expect(screen.getByRole('heading', { name: '渲染效果诊断' })).toBeInTheDocument()
    const switches = screen.getAllByRole('switch')
    expect(switches).toHaveLength(EFFECT_DIAGNOSTIC_OPTIONS.length)
    for (const option of EFFECT_DIAGNOSTIC_OPTIONS) {
      expect(screen.getByRole('switch', { name: option.label })).toHaveAttribute(
        'aria-checked',
        'true'
      )
    }
    expect(screen.getByRole('button', { name: '全部恢复诊断效果' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '全部关闭诊断效果' })).not.toBeDisabled()
  })

  it('逐项关闭：点击开关只切换对应效果并写入 store', () => {
    render(<EffectDiagnosticsPanel />)

    fireEvent.click(screen.getByRole('switch', { name: EFFECT_DIAGNOSTIC_OPTIONS[0].label }))

    const effects = useEffectDiagnosticsStore.getState().effects
    expect(effects.backdropGlass).toBe(false)
    expect(effects.coverBlur).toBe(true)
    expect(
      screen.getByRole('switch', { name: EFFECT_DIAGNOSTIC_OPTIONS[0].label })
    ).toHaveAttribute('aria-checked', 'false')
  })

  it('高级开关锁定时禁用全部诊断开关与批量按钮，不改变当前状态', () => {
    render(<EffectDiagnosticsPanel locked />)
    for (const option of EFFECT_DIAGNOSTIC_OPTIONS) {
      expect(screen.getByRole('switch', { name: option.label })).toBeDisabled()
    }
    expect(screen.getByRole('button', { name: '全部关闭诊断效果' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '全部恢复诊断效果' })).toBeDisabled()
    expect(useEffectDiagnosticsStore.getState().effects).toEqual(DEFAULT_EFFECT_DIAGNOSTICS)
  })

  it('全部关闭后所有开关关闭，「全部关闭」禁用；全部恢复后回到全开', () => {
    render(<EffectDiagnosticsPanel />)

    fireEvent.click(screen.getByRole('button', { name: '全部关闭诊断效果' }))
    let effects = useEffectDiagnosticsStore.getState().effects
    for (const option of EFFECT_DIAGNOSTIC_OPTIONS) {
      expect(effects[option.id]).toBe(false)
      expect(screen.getByRole('switch', { name: option.label })).toHaveAttribute(
        'aria-checked',
        'false'
      )
    }
    expect(screen.getByRole('button', { name: '全部关闭诊断效果' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '全部恢复诊断效果' })).not.toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: '全部恢复诊断效果' }))
    effects = useEffectDiagnosticsStore.getState().effects
    expect(effects).toEqual(DEFAULT_EFFECT_DIAGNOSTICS)
    expect(screen.getByRole('button', { name: '全部恢复诊断效果' })).toBeDisabled()
  })
})
