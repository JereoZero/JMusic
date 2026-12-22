import { cn } from '../../utils/cn'

interface SettingCardProps {
  children: React.ReactNode
  className?: string
}

export function SettingCard({ children, className }: SettingCardProps) {
  // M5 修复：CSS 动画替代 motion.section，避免每张卡片注册独立 RAF 订阅
  return (
    <section
      className={cn(
        'setting-card animate-card-in rounded-[24px] border border-[color:var(--hairline)] overflow-hidden',
        'bg-[var(--surface-1)]',
        className
      )}
    >
      {children}
    </section>
  )
}
