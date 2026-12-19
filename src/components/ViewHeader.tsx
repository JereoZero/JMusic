import { memo, useCallback, ReactNode } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { cn } from '../utils/cn'
import Tooltip from './Tooltip'

interface ViewHeaderProps {
  title: string
  count?: number
  /** 计数的量词，默认「首」（专辑页用「张」） */
  countUnit?: string
  searchValue: string
  onSearchChange: (value: string) => void
  onRefresh?: () => void
  isLoading?: boolean
  searchPlaceholder?: string
  /** 搜索框的无障碍名称，默认「搜索歌曲」（专辑视图传「搜索专辑或歌手」） */
  searchAriaLabel?: string
  actions?: ReactNode
}

function ViewHeader({
  title,
  count,
  countUnit = '首',
  searchValue,
  onSearchChange,
  onRefresh,
  isLoading = false,
  searchPlaceholder = '搜索歌曲、歌手...',
  searchAriaLabel = '搜索歌曲',
  actions,
}: ViewHeaderProps) {
  const primaryColor = useThemeStore(selectPrimaryColor)

  // 平面化焦点态：M3 风格 — 主题色描边 + 柔和 tonal 光环
  const handleSearchFocus = useCallback(
    (e: React.FocusEvent<HTMLInputElement>) => {
      e.currentTarget.style.borderColor = primaryColor
      e.currentTarget.style.boxShadow = `0 0 0 3px color-mix(in srgb, ${primaryColor} 22%, transparent)`
    },
    [primaryColor]
  )
  const handleSearchBlur = useCallback((e: React.FocusEvent<HTMLInputElement>) => {
    e.currentTarget.style.borderColor = ''
    e.currentTarget.style.boxShadow = ''
  }, [])

  return (
    <div
      className="px-6 h-[72px] flex items-center justify-between gap-4 hairline-b flex-shrink-0"
      data-drag-region
    >
      <div className="flex items-baseline gap-3 min-w-0">
        <h2 className="text-[26px] font-bold text-white tracking-[-0.03em] leading-none truncate">
          {title}
        </h2>
        {count !== undefined && (
          <span className="text-[12px] font-medium text-zinc-500 tabular-nums leading-none whitespace-nowrap">
            {count} {countUnit}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        {actions}
        {onRefresh && (
          <Tooltip label="刷新" side="bottom">
            <button
              onClick={onRefresh}
              disabled={isLoading}
              className="m3-state gravity-press w-10 h-10 rounded-full flex items-center justify-center text-zinc-400 hover:text-white"
              aria-label="刷新"
            >
              <RefreshCw size={18} className={cn(isLoading && 'animate-spin')} />
            </button>
          </Tooltip>
        )}
        {/* M3 Expressive 搜索栏：全圆角 pill 容器 */}
        <div className="relative group">
          <Search
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 transition-colors duration-200 group-focus-within:text-zinc-200"
            size={16}
          />
          <input
            type="text"
            id="search-input"
            placeholder={searchPlaceholder}
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label={searchAriaLabel}
            className={cn(
              'pl-10 pr-4 h-10 rounded-full text-[13px] w-64',
              'bg-[var(--surface-2)] text-white placeholder-zinc-600',
              'border border-[color:var(--hairline)]',
              'focus:outline-none focus:bg-[var(--surface-3)]',
              'transition-[background-color,border-color,box-shadow] duration-200'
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
