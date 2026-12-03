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
        'px-3.5 py-1.5 rounded-md text-[13px] font-medium transition-colors duration-150',
        active ? 'font-semibold' : 'text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.05]'
      )}
      style={
        active ? { backgroundColor: primaryColor, color: getOnPrimary(primaryColor) } : undefined
      }
    >
      {children}
    </button>
  )
}
