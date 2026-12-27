import { useEffect, useState } from 'react'
import * as api from '../../api/modules'
import { useBackgroundStore } from '../../stores/backgroundStore'
import { DEFAULT_MAIN_BACKGROUND_MODE } from '../../utils/mainBackground'
import { cn } from '../../utils/cn'
import { handleSettingsError } from './settingsError'

interface HiddenFeatureSwitchRowProps {
  featureId: string
  label: string
  description: string
  checked: boolean
  disabled?: boolean
  badge?: string
  primaryColor: string
  onChange: () => void
}

/** 调试页隐藏功能开关行：现有隐藏功能与标准版过渡开关共用同一套结构与交互。 */
export function HiddenFeatureSwitchRow({
  featureId,
  label,
  description,
  checked,
  disabled = false,
  badge,
  primaryColor,
  onChange,
}: HiddenFeatureSwitchRowProps) {
  return (
    <div
      data-hidden-feature={featureId}
      className={cn(
        'flex items-center justify-between gap-4 rounded-[14px] border border-[color:var(--hairline)] bg-[var(--surface-0)] px-4 py-3 transition-opacity',
        disabled && 'opacity-55'
      )}
    >
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-zinc-200">
          {label}
          {badge && (
            <span className="ml-2 inline-flex items-center rounded-full border border-[color:var(--hairline)] px-1.5 py-0.5 align-middle text-[10px] font-normal text-zinc-500">
              {badge}
            </span>
          )}
        </p>
        <p className="mt-0.5 text-[11px] text-zinc-500">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        aria-disabled={disabled || undefined}
        disabled={disabled}
        onClick={() => {
          if (disabled) return
          onChange()
        }}
        className={cn(
          'hit-expand-y [--hit-expand:8px] dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] relative h-6 w-11 flex-shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60 disabled:cursor-not-allowed',
          !checked && 'bg-[var(--surface-3)]'
        )}
        style={checked ? { backgroundColor: primaryColor } : undefined}
      >
        <span
          className={cn(
            'absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
            checked && 'translate-x-5'
          )}
        />
      </button>
    </div>
  )
}

/**
 * 标准版过渡开关：
 * - 常规界面不再展示 Agent 页面、「Mac 液态玻璃」主题与液态玻璃质感开关；
 * - 旧版本可能仍留着开启状态，这里保留可关闭/回退的开关；
 * - Pro 版有正常入口，不渲染本组件。
 */
export default function StandardHiddenFeatureSwitches({
  advancedSwitch,
  primaryColor,
}: {
  advancedSwitch: boolean
  primaryColor: string
}) {
  const mode = useBackgroundStore((s) => s.mode)
  const setMode = useBackgroundStore((s) => s.setMode)
  const glass = useBackgroundStore((s) => s.glass)
  const setGlass = useBackgroundStore((s) => s.setGlass)
  const [agentEnabled, setAgentEnabled] = useState<boolean | null>(null)
  const [agentBusy, setAgentBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    if (typeof api.getAgentControlStatus !== 'function') {
      setAgentEnabled(false)
      return
    }
    api
      .getAgentControlStatus()
      .then((status) => {
        if (!cancelled) setAgentEnabled(Boolean(status.enabled))
      })
      .catch((error) => {
        if (cancelled) return
        setAgentEnabled(false)
        handleSettingsError(error, '加载 Agent 控制状态', '加载 Agent 控制状态失败')
      })
    return () => {
      cancelled = true
    }
  }, [])

  const handleToggleAgent = async () => {
    if (typeof api.setAgentControlEnabled !== 'function' || agentEnabled === null || agentBusy) {
      return
    }
    setAgentBusy(true)
    try {
      const next = !agentEnabled
      await api.setAgentControlEnabled(next)
      setAgentEnabled(next)
    } catch (error) {
      handleSettingsError(error, '切换 Agent 控制', '切换 Agent 控制失败')
    } finally {
      setAgentBusy(false)
    }
  }

  const isGlassTheme = mode === 'liquid-glass'

  return (
    <>
      <HiddenFeatureSwitchRow
        featureId="agent-control"
        label="Agent 控制"
        description="标准版已隐藏 Agent 页面；旧版本遗留的本机 Agent 控制可在此关闭"
        checked={Boolean(agentEnabled)}
        disabled={!advancedSwitch || agentBusy || agentEnabled === null}
        primaryColor={primaryColor}
        onChange={() => void handleToggleAgent()}
      />
      <HiddenFeatureSwitchRow
        featureId="liquid-glass-theme"
        label="Mac 液态玻璃主题"
        description="标准版已隐藏该主题入口；旧版本遗留的液态玻璃主题可在此关闭，关闭后回退默认「渐变 1」"
        checked={isGlassTheme}
        disabled={!advancedSwitch}
        primaryColor={primaryColor}
        onChange={() => setMode(isGlassTheme ? DEFAULT_MAIN_BACKGROUND_MODE : 'liquid-glass')}
      />
      <HiddenFeatureSwitchRow
        featureId="liquid-glass-control"
        label="液态玻璃质感"
        description="标准版已隐藏液态玻璃质感开关；旧版本遗留的开启状态可在此关闭"
        checked={glass}
        disabled={!advancedSwitch}
        primaryColor={primaryColor}
        onChange={() => setGlass(!glass)}
      />
    </>
  )
}
