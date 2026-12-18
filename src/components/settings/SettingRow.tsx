import { cn } from '../../utils/cn'

interface SettingRowProps {
  title: string
  description?: string
  children: React.ReactNode
  className?: string
}

export function SettingRow({ title, description, children, className }: SettingRowProps) {
  return (
    <div
      className={cn(
        'flex items-center justify-between p-4 rounded-[16px]',
        'bg-[var(--surface-2)]',
        'border border-[color:var(--hairline)]',
        className
      )}
    >
      <div className="flex-1 min-w-0 mr-4">
        <p className="text-[13px] font-medium text-white">{title}</p>
        {description && <p className="text-[11px] text-zinc-500 mt-0.5">{description}</p>}
      </div>
      <div className="flex-shrink-0">{children}</div>
    </div>
  )
}
