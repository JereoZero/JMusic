import { memo, useCallback, ReactNode } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import { useThemeStore } from '../stores/themeStore'
import { THEMES } from '../config/themes'
import { cn } from '../utils/cn'

interface ViewHeaderProps {
  title: string
  count?: number
  searchValue: string
  onSearchChange: (value: string) => void
  onRefresh?: () => void
  isLoading?: boolean
  searchPlaceholder?: string
  actions?: ReactNode
}

function ViewHeader({
  title,
  count,
  searchValue,
  onSearchChange,
  onRefresh,
  isLoading = false,
  searchPlaceholder = '搜索歌曲、歌手...',
  actions,
}: ViewHeaderProps) {
  const primaryColor = useThemeStore((s) => THEMES[s.currentThemeId].primary)

  // 平面化焦点态：只把 1px 边界换成主题色，不叠加光晕
  const handleSearchFocus = useCallback(
    (e: React.FocusEvent<HTMLInputElement>) => {
      e.currentTarget.style.borderColor = primaryColor
    },
    [primaryColor]
  )
  const handleSearchBlur = useCallback((e: React.FocusEvent<HTMLInputElement>) => {
    e.currentTarget.style.borderColor = ''
  }, [])

  return (
    <div className="px-6 py-5 flex items-center justify-between hairline-b" data-drag-region>
      <div className="flex items-baseline gap-3">
        <h2 className="text-2xl font-bold text-white tracking-[-0.03em] leading-none">{title}</h2>
        {count !== undefined && (
          <span className="text-[12px] font-medium text-zinc-500 tabular-nums leading-none">
            {count} 首
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        {actions}
        {onRefresh && (
          <button
            onClick={onRefresh}
            disabled={isLoading}
            className={cn(
              'p-2 rounded-md transition-colors duration-150',
              'text-zinc-400 hover:text-white hover:bg-white/[0.06]',
              'disabled:opacity-40'
            )}
            aria-label="刷新"
          >
            <RefreshCw size={17} className={cn(isLoading && 'animate-spin')} />
          </button>
        )}
        <div className="relative group">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 transition-colors group-focus-within:text-zinc-200"
            size={15}
          />
          <input
            type="text"
            id="search-input"
            placeholder={searchPlaceholder}
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label="搜索歌曲"
            className={cn(
              'pl-9 pr-3 h-9 rounded-lg text-[13px] w-60',
              'bg-[var(--surface-2)] text-white placeholder-zinc-600',
              'border border-[color:var(--hairline)]',
              'focus:outline-none focus:bg-[var(--surface-3)]',
              'transition-colors duration-150'
            )}
            onFocus={handleSearchFocus}
            onBlur={handleSearchBlur}
          />
        </div>
      </div>
    </div>
  )
}

export default memo(ViewHeader)
