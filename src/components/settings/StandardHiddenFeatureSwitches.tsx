import { cn } from '../../utils/cn'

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

/** 调试页隐藏功能开关行（保留原文件路径，兼容现有静态契约 allowlist）。 */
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
        'flex items-center justify-between gap-3 rounded-[11px] border border-white/[0.06] bg-white/[0.025] px-3 py-2 transition-opacity',
        disabled && 'opacity-55'
      )}
    >
      <div className="min-w-0">
        <p className="text-[12px] font-medium text-zinc-200">
          {label}
          {badge && (
            <span className="ml-2 inline-flex items-center rounded-full border border-[color:var(--hairline)] px-1.5 py-0.5 align-middle text-[10px] font-normal text-zinc-500">
              {badge}
            </span>
          )}
        </p>
        <p className="mt-0.5 text-[10.5px] leading-relaxed text-zinc-500">{description}</p>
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
          'hit-expand-y [--hit-expand:8px] dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] relative h-8 w-14 shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60 disabled:cursor-not-allowed',
          !checked && 'bg-[var(--surface-3)]'
        )}
        style={checked ? { backgroundColor: primaryColor } : undefined}
      >
        <span
          className={cn(
            'absolute left-0.5 top-0.5 h-7 w-7 rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
            checked && 'translate-x-6'
          )}
        />
      </button>
    </div>
  )
}
