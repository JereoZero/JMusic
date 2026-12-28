import { cn } from '../../utils/cn'
import { useOneShotEntranceAnimation } from '../../hooks/useOneShotEntranceAnimation'

interface SettingCardProps {
  children: React.ReactNode
  className?: string
}

export function SettingCard({ children, className }: SettingCardProps) {
  // M5 修复：CSS 动画替代 motion.section，避免每张卡片注册独立 RAF 订阅；
  // 使用一次性入场类，避免 Activity 常驻视图恢复时 CSS 动画重播。
  const { ref, className: entranceClassName } = useOneShotEntranceAnimation<HTMLElement>()
  return (
    <section
      ref={ref}
      className={cn(
        'setting-card',
        entranceClassName,
        'rounded-[24px] border border-[color:var(--hairline)] overflow-hidden',
        'bg-[var(--surface-1)]',
        className
      )}
    >
      {children}
    </section>
  )
}
