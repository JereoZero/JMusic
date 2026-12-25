import { useLayoutEffect } from 'react'
import { useUiStore } from '../../stores/uiStore'
import { useEffectDiagnosticsStore } from '../../stores/effectDiagnosticsStore'
import {
  EFFECT_DIAGNOSTIC_OPTIONS,
  getActiveEffectDiagnostics,
} from '../../utils/effectDiagnostics'

/** 根节点诊断总标记：仅开发者模式开启时写入，作为下游诊断样式层的作用域 */
const DIAGNOSTICS_ROOT_ATTR = 'data-effect-diagnostics'

/**
 * 把五类渲染效果诊断开关同步到 <html>：
 * - 开发者模式开启：写入总标记，并为被关闭的效果挂 `data-effect-*="off"`；
 *   已开启的效果不挂属性，保持中性；
 * - 开发者模式关闭：剥离总标记与全部子属性，CSS 规则失去作用域，界面恢复默认观感。
 */
export default function EffectDiagnosticsSync() {
  const developerMode = useUiStore((s) => s.developerMode)
  const effects = useEffectDiagnosticsStore((s) => s.effects)

  useLayoutEffect(() => {
    const root = document.documentElement
    const active = getActiveEffectDiagnostics(developerMode, effects)

    if (!developerMode) {
      root.removeAttribute(DIAGNOSTICS_ROOT_ATTR)
      for (const option of EFFECT_DIAGNOSTIC_OPTIONS) {
        root.removeAttribute(option.dataAttr)
      }
      return
    }

    root.setAttribute(DIAGNOSTICS_ROOT_ATTR, 'on')
    for (const option of EFFECT_DIAGNOSTIC_OPTIONS) {
      if (active[option.id]) {
        root.removeAttribute(option.dataAttr)
      } else {
        root.setAttribute(option.dataAttr, 'off')
      }
    }

    return () => {
      root.removeAttribute(DIAGNOSTICS_ROOT_ATTR)
      for (const option of EFFECT_DIAGNOSTIC_OPTIONS) {
        root.removeAttribute(option.dataAttr)
      }
    }
  }, [developerMode, effects])

  return null
}
