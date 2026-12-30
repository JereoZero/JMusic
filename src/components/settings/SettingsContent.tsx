import type { ComponentType, ReactNode } from 'react'
import { cn } from '../../utils/cn'
import Tooltip from '../Tooltip'
import { SettingCard } from './index'

/** S1 设置内容卡片：放宽内边距，给拆分后的单页留出呼吸感。 */
export function SettingsPanel({
  children,
  className,
  accent = false,
}: {
  children: ReactNode
  className?: string
  accent?: boolean
}) {
  return (
    <SettingCard
      className={cn(
        'rounded-[24px] px-6 py-5',
        accent &&
          'border-[color:color-mix(in_srgb,var(--primary-color)_22%,transparent)] bg-[linear-gradient(135deg,color-mix(in_srgb,var(--primary-color)_14%,transparent),var(--surface-1)_62%)]',
        className
      )}
    >
      {children}
    </SettingCard>
  )
}

interface SettingsCardHeaderProps {
  icon: ComponentType<{ size?: number; className?: string }>
  title: string
  hint?: ReactNode
  right?: ReactNode
  className?: string
}

export function SettingsCardHeader({
  icon: Icon,
  title,
  hint,
  right,
  className,
}: SettingsCardHeaderProps) {
  return (
    <div className={cn('mb-4 flex min-h-[28px] items-center gap-2.5', className)}>
      <Icon size={19} className="shrink-0 text-[color:var(--primary-color)]" />
      <h3 className="shrink-0 text-[15px] font-semibold leading-tight tracking-[0.005em] text-white">
        {title}
      </h3>
      {hint && (
        <span className="ml-0.5 min-w-0 truncate text-[11.5px] font-normal text-zinc-500">
          {hint}
        </span>
      )}
      {right && <div className="ml-auto flex shrink-0 items-center gap-2">{right}</div>}
    </div>
  )
}

export function SettingsRows({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('divide-y divide-white/[0.07]', className)}>{children}</div>
}

interface SettingsInfoRowProps {
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  className?: string
  /** 标题在左、操作控件在右；align 控制右侧控件的纵向对齐。 */
  align?: 'center' | 'start'
  titleClassName?: string
  descriptionClassName?: string
}

/** 设置信息行：标题与说明在左，操作控件（按钮、开关、分段选择等）统一靠右。 */
export function SettingsInfoRow({
  title,
  description,
  children,
  className,
  align = 'center',
  titleClassName,
}: SettingsInfoRowProps) {
  const descriptionText =
    typeof description === 'string'
      ? description
      : typeof description === 'number'
        ? String(description)
        : null

  return (
    <div
      className={cn(
        'flex justify-between gap-4 py-4 first:pt-0 last:pb-0',
        align === 'start' ? 'items-start' : 'items-center',
        className
      )}
    >
      <div className="min-w-0 flex-1">
        <h3 className={cn('text-[13px] font-medium leading-snug text-zinc-100', titleClassName)}>
          {descriptionText ? (
            <Tooltip
              label={descriptionText}
              side="right"
              align="left"
              className="max-w-full cursor-help align-baseline"
            >
              <span className="block max-w-full">{title}</span>
            </Tooltip>
          ) : (
            title
          )}
        </h3>
      </div>
      {children && (
        <div
          className={cn(
            'flex max-w-[68%] min-w-0 shrink-0 flex-wrap items-center justify-end gap-2.5',
            align === 'start' && 'items-start'
          )}
        >
          {children}
        </div>
      )}
    </div>
  )
}

/** 轻量小标题，用于卡片内的子分组（如隐藏功能开关、Pro 扩展格式）。 */
export function SettingsSubLabel({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <p className={cn('mb-2 text-[11px] font-semibold tracking-[0.02em] text-zinc-500', className)}>
      {children}
    </p>
  )
}
