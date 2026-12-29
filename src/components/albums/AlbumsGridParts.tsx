import { cn } from '../../utils/cn'
import OneShotEntranceDiv from '../OneShotEntranceDiv'
import { SlidingTabIndicator } from '../SlidingTabIndicator'
import { GRID_COLUMNS } from './albumShared'

interface SegmentedOption<T extends string> {
  key: T
  label: string
}

/** 通用胶囊分段控件：专辑/歌手切换与排序共用同一套 M3 样式 */
function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  primaryColor,
  ariaLabel,
  className,
}: {
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (key: T) => void
  primaryColor: string
  ariaLabel: string
  className?: string
}) {
  return (
    <div
      className={cn(
        'relative isolate flex items-center gap-0.5 p-1 rounded-full bg-[var(--surface-2)] border border-[color:var(--hairline)]',
        className
      )}
      role="group"
      aria-label={ariaLabel}
    >
      <SlidingTabIndicator activeKey={value} background="var(--primary-container)" />
      {options.map((option) => {
        const active = value === option.key
        return (
          <button
            key={option.key}
            type="button"
            data-tab-item
            onClick={() => onChange(option.key)}
            aria-pressed={active}
            className={cn(
              'm3-state gravity-press-soft px-3 h-8 rounded-full text-[12px] font-medium whitespace-nowrap relative z-[1]',
              active ? 'font-semibold' : 'text-zinc-400 hover:text-white'
            )}
            style={active ? { color: primaryColor } : undefined}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

function GridEmptyState({
  title,
  description,
  icon,
}: {
  title: string
  description: string
  icon: React.ReactNode
}) {
  return (
    <OneShotEntranceDiv className="flex-1 flex flex-col items-center justify-center px-6 text-center">
      <div className="w-14 h-14 rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-1)] flex items-center justify-center text-zinc-500 mb-5">
        {icon}
      </div>
      <p className="text-[15px] font-medium text-zinc-300">{title}</p>
      {description && <p className="text-[12px] text-zinc-600 mt-1.5">{description}</p>}
    </OneShotEntranceDiv>
  )
}

function GridSkeleton() {
  return (
    <div className="flex-1 overflow-hidden px-6 py-5">
      <div className="grid gap-x-4 gap-y-6" style={{ gridTemplateColumns: GRID_COLUMNS }}>
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i}>
            <div className="skeleton aspect-square w-full rounded-[16px]" />
            <div className="skeleton h-3 w-3/4 rounded mt-3" />
            <div className="skeleton h-2.5 w-1/2 rounded mt-2" />
          </div>
        ))}
      </div>
    </div>
  )
}

export { SegmentedControl, GridEmptyState, GridSkeleton }
export type { SegmentedOption }
