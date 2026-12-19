import { getOnPrimary } from '../../config/themes'
import { cn } from '../../utils/cn'

interface TabButtonProps {
  active: boolean
  onClick: () => void
  children: React.ReactNode
  primaryColor: string
}

export function TabButton({ active, onClick, children, primaryColor }: TabButtonProps) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'm3-state gravity-press-soft px-4 h-9 rounded-full text-[13px] font-medium inline-flex items-center justify-center',
        active ? 'font-semibold' : 'text-zinc-400 hover:text-white'
      )}
      aria-pressed={active}
      style={
        active ? { backgroundColor: primaryColor, color: getOnPrimary(primaryColor) } : undefined
      }
    >
      {children}
    </button>
  )
}
