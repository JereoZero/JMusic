import { beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen } from '../../../test/utils'
import EffectDiagnosticsSync from '../EffectDiagnosticsSync'
import { useEffectDiagnosticsStore } from '../../../stores/effectDiagnosticsStore'
import {
  DEFAULT_EFFECT_DIAGNOSTICS,
  EFFECT_DIAGNOSTIC_OPTIONS,
} from '../../../utils/effectDiagnostics'

const ROOT_ATTR = 'data-effect-diagnostics'

function stripDiagnosticAttrs() {
  const root = document.documentElement
  root.removeAttribute(ROOT_ATTR)
  for (const option of EFFECT_DIAGNOSTIC_OPTIONS) root.removeAttribute(option.dataAttr)
}

describe('EffectDiagnosticsSync 根节点属性同步', () => {
  beforeEach(() => {
    stripDiagnosticAttrs()
    useEffectDiagnosticsStore.setState({ effects: { ...DEFAULT_EFFECT_DIAGNOSTICS } })
  })

  it('全部开启（默认）：只写总标记，不挂任何降级子属性', () => {
    render(<EffectDiagnosticsSync />)

    const root = document.documentElement
    expect(root.getAttribute(ROOT_ATTR)).toBe('on')
    for (const option of EFFECT_DIAGNOSTIC_OPTIONS) {
      expect(root.hasAttribute(option.dataAttr)).toBe(false)
    }
    // 同步组件不渲染任何可见节点
    expect(screen.queryByRole('heading')).toBeNull()
  })

  it('被关闭的效果挂 off 属性，已开启的保持中性', () => {
    render(<EffectDiagnosticsSync />)

    act(() => {
      useEffectDiagnosticsStore.getState().setEffect('backdropGlass', false)
      useEffectDiagnosticsStore.getState().setEffect('animation', false)
    })

    const root = document.documentElement
    expect(root.getAttribute(ROOT_ATTR)).toBe('on')
    expect(root.getAttribute('data-effect-backdrop-glass')).toBe('off')
    expect(root.getAttribute('data-effect-animation')).toBe('off')
    expect(root.hasAttribute('data-effect-cover-blur')).toBe(false)
    expect(root.hasAttribute('data-effect-shadow-glow')).toBe(false)
    expect(root.hasAttribute('data-effect-hover-glass')).toBe(false)
  })

  it('子开关状态在组件挂载期间持续生效，卸载时清理全部诊断属性', () => {
    const { unmount } = render(<EffectDiagnosticsSync />)

    act(() => {
      useEffectDiagnosticsStore.getState().setEffect('hoverGlass', false)
    })
    const root = document.documentElement
    expect(root.getAttribute(ROOT_ATTR)).toBe('on')
    expect(root.getAttribute('data-effect-hover-glass')).toBe('off')

    unmount()
    expect(root.hasAttribute(ROOT_ATTR)).toBe(false)
    for (const option of EFFECT_DIAGNOSTIC_OPTIONS) {
      expect(root.hasAttribute(option.dataAttr)).toBe(false)
    }
  })
})
