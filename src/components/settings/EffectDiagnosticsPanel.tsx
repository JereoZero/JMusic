import { Activity, EyeOff, RotateCcw } from 'lucide-react'
import { useThemeStore, selectPrimaryColor } from '../../stores/themeStore'
import { useEffectDiagnosticsStore } from '../../stores/effectDiagnosticsStore'
import {
  EFFECT_DIAGNOSTIC_OPTIONS,
  areAllEffectsDisabled,
  areAllEffectsEnabled,
} from '../../utils/effectDiagnostics'
import { cn } from '../../utils/cn'
import ToggleSwitch from './ToggleSwitch'
import { SettingCard, SettingRow } from './index'

const actionButtonClass = cn(
  'm3-state gravity-press-soft flex flex-shrink-0 items-center gap-2 whitespace-nowrap px-4 h-10 rounded-full text-[13px] font-medium',
  'bg-white/[0.06] text-zinc-200 hover:text-white'
)

/**
 * 渲染效果诊断面板：仅在开发者模式下由 SettingsDebugTab 挂载。
 * 逐项关闭五类视觉效果，用于在 Mac 上定位 CPU / GPU / 内存 / 能耗 / 掉帧归因；
 * 默认全部开启，开关状态持久化，开发者模式关闭后诊断自动失效。
 */
export default function EffectDiagnosticsPanel() {
  const primaryColor = useThemeStore(selectPrimaryColor)
  const effects = useEffectDiagnosticsStore((s) => s.effects)
  const setEffect = useEffectDiagnosticsStore((s) => s.setEffect)
  const disableAll = useEffectDiagnosticsStore((s) => s.disableAll)
  const enableAll = useEffectDiagnosticsStore((s) => s.enableAll)

  const allEnabled = areAllEffectsEnabled(effects)
  const allDisabled = areAllEffectsDisabled(effects)

  return (
    <SettingCard>
      <div className="p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-[16px] font-semibold text-white mb-1 flex items-center gap-2 tracking-[-0.01em]">
              <Activity size={20} className="text-violet-400" />
              渲染效果诊断
            </h3>
            <p className="text-[11px] leading-relaxed text-zinc-400">
              逐项关闭下列视觉效果以对比 CPU / GPU / 内存 / 能耗与掉帧变化；默认全部开启，
              关闭开发者模式后诊断自动失效并恢复默认观感。
            </p>
          </div>
          <div className="flex flex-shrink-0 flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={disableAll}
              disabled={allDisabled}
              className={cn(actionButtonClass, 'disabled:opacity-50')}
              aria-label="全部关闭诊断效果"
            >
              <EyeOff size={14} />
              全部关闭
            </button>
            <button
              type="button"
              onClick={enableAll}
              disabled={allEnabled}
              className={cn(actionButtonClass, 'disabled:opacity-50')}
              aria-label="全部恢复诊断效果"
            >
              <RotateCcw size={14} />
              全部恢复
            </button>
          </div>
        </div>
        <div className="mt-4 space-y-2 border-t border-[color:var(--hairline)] pt-4">
          {EFFECT_DIAGNOSTIC_OPTIONS.map((option) => {
            const enabled = effects[option.id]
            return (
              <SettingRow key={option.id} title={option.label} description={option.description}>
                <ToggleSwitch
                  checked={enabled}
                  onChange={() => setEffect(option.id, !enabled)}
                  color={primaryColor}
                  label={option.label}
                />
              </SettingRow>
            )
          })}
        </div>
      </div>
    </SettingCard>
  )
}
