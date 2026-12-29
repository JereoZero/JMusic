import { getOnPrimary } from '../../config/themes'
import { cn } from '../../utils/cn'

interface TabButtonProps {
  active: boolean
  onClick: () => void
  children: React.ReactNode
  primaryColor: string
  /** 页签内的轻量提示点（如「通用」有可用更新） */
  badge?: boolean
}

export function TabButton({
  active,
  onClick,
  children,
  primaryColor,
  badge = false,
}: TabButtonProps) {
  return (
    <button
      type="button"
      data-tab-item
      onClick={onClick}
      className={cn(
        'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] relative z-[1] px-4 h-9 rounded-full text-[13px] font-medium inline-flex items-center justify-center',
        active ? 'font-semibold' : 'text-zinc-400 hover:text-white'
      )}
      aria-pressed={active}
      style={active ? { color: getOnPrimary(primaryColor) } : undefined}
    >
      {children}
      {badge && (
        <span
          className="ml-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-500"
          aria-hidden="true"
          data-update-badge
        />
      )}
    </button>
  )
}
