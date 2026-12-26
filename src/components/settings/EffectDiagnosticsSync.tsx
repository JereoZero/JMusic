import { useLayoutEffect } from 'react'
import { useEffectDiagnosticsStore } from '../../stores/effectDiagnosticsStore'
import {
  EFFECT_DIAGNOSTIC_OPTIONS,
  getActiveEffectDiagnostics,
} from '../../utils/effectDiagnostics'

/** 根节点诊断总标记：仅开发者模式开启时写入，作为下游诊断样式层的作用域 */
const DIAGNOSTICS_ROOT_ATTR = 'data-effect-diagnostics'

/**
 * 把五类渲染效果诊断子开关同步到 <html>：
 * - 始终写入诊断作用域总标记，并为被关闭的效果挂 `data-effect-*="off"`；
 * - 已开启的效果不挂属性，保持中性；
 * - 子开关状态独立持久化并生效，开发者模式只控制诊断面板显示/隐藏，不参与这里的判断。
 */
export default function EffectDiagnosticsSync() {
  const effects = useEffectDiagnosticsStore((s) => s.effects)

  useLayoutEffect(() => {
    const root = document.documentElement
    const active = getActiveEffectDiagnostics(effects)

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
  }, [effects])

  return null
}
