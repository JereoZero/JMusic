import { beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen } from '../../../test/utils'
import EffectDiagnosticsSync from '../EffectDiagnosticsSync'
import { useUiStore } from '../../../stores/uiStore'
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
    useUiStore.setState({ developerMode: false })
    useEffectDiagnosticsStore.setState({ effects: { ...DEFAULT_EFFECT_DIAGNOSTICS } })
  })

  it('开发者模式关闭：不挂任何诊断标记，默认观感不受影响', () => {
    render(<EffectDiagnosticsSync />)

    const root = document.documentElement
    expect(root.hasAttribute(ROOT_ATTR)).toBe(false)
    for (const option of EFFECT_DIAGNOSTIC_OPTIONS) {
      expect(root.hasAttribute(option.dataAttr)).toBe(false)
    }
    // 面板不渲染任何可见节点
    expect(screen.queryByRole('heading')).toBeNull()
  })

  it('开发者模式开启：写总标记，被关闭的效果挂 off 属性，已开启的保持中性', () => {
    render(<EffectDiagnosticsSync />)

    act(() => {
      useUiStore.setState({ developerMode: true })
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

  it('关闭开发者模式后剥离全部诊断属性；卸载时同样清理', () => {
    const { unmount } = render(<EffectDiagnosticsSync />)

    act(() => {
      useUiStore.setState({ developerMode: true })
      useEffectDiagnosticsStore.getState().setEffect('hoverGlass', false)
    })
    expect(document.documentElement.getAttribute(ROOT_ATTR)).toBe('on')

    act(() => {
      useUiStore.setState({ developerMode: false })
    })
    const root = document.documentElement
    expect(root.hasAttribute(ROOT_ATTR)).toBe(false)
    for (const option of EFFECT_DIAGNOSTIC_OPTIONS) {
      expect(root.hasAttribute(option.dataAttr)).toBe(false)
    }

    act(() => {
      useUiStore.setState({ developerMode: true })
    })
    expect(root.getAttribute(ROOT_ATTR)).toBe('on')
    unmount()
    expect(root.hasAttribute(ROOT_ATTR)).toBe(false)
    for (const option of EFFECT_DIAGNOSTIC_OPTIONS) {
      expect(root.hasAttribute(option.dataAttr)).toBe(false)
    }
  })
})
