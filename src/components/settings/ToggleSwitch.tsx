import { cn } from '../../utils/cn'

/** 轻量开关：只用 transform / opacity 过渡，不占额外算力 */
export default function ToggleSwitch({
  checked,
  onChange,
  disabled,
  color,
  label,
}: {
  checked: boolean
  onChange: () => void
  disabled?: boolean
  color: string
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      disabled={disabled}
      className={cn(
        'relative w-14 h-8 rounded-full transition-colors duration-200 disabled:opacity-50 dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]',
        !checked && 'bg-[var(--surface-3)]'
      )}
      style={checked ? { backgroundColor: color } : undefined}
    >
      <span
        className={cn(
          'absolute top-0.5 left-0.5 w-7 h-7 rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
          checked && 'translate-x-6'
        )}
      />
    </button>
  )
}
