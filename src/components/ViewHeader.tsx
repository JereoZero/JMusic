import { memo, useCallback, useRef, useState, ReactNode } from 'react'
import { History, RefreshCw, Search, X } from 'lucide-react'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { cn } from '../utils/cn'
import Tooltip from './Tooltip'
import NowPlayingButton from './NowPlayingButton'
import { usePlayerBarSurfaceVars } from '../hooks/usePlayerBarSurface'
import { useRecentSearchStore } from '../stores/recentSearchStore'

interface ViewHeaderProps {
  title: string
  count?: number
  /** 总数（未搜索时的数量）：搜索中时标题旁显示「匹配 X / 共 Y」 */
  totalCount?: number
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
  /** 点击标题栏「正在播放」按钮：定位到当前播放的歌曲 / 专辑 / 歌手 */
  onLocateCurrent?: () => void
  /** 「正在播放」按钮悬停提示 */
  locateTooltip?: string
}

function ViewHeader({
  title,
  count,
  totalCount,
  countUnit = '首',
  searchValue,
  onSearchChange,
  onRefresh,
  isLoading = false,
  searchPlaceholder = '搜索歌曲、歌手...',
  searchAriaLabel = '搜索歌曲',
  actions,
  onLocateCurrent,
  locateTooltip,
}: ViewHeaderProps) {
  const primaryColor = useThemeStore(selectPrimaryColor)
  // 搜索框与「正在播放」都对齐底边栏的专辑色深度
  const searchSurfaceVars = usePlayerBarSurfaceVars()
  const inputRef = useRef<HTMLInputElement>(null)
  const [searchFocused, setSearchFocused] = useState(false)
  const recentSearches = useRecentSearchStore((s) => s.items)
  const addRecentSearch = useRecentSearchStore((s) => s.add)
  const removeRecentSearch = useRecentSearchStore((s) => s.remove)
  const clearRecentSearches = useRecentSearchStore((s) => s.clear)
  const showRecent = searchFocused && !searchValue.trim() && recentSearches.length > 0

  // 平面化焦点态：M3 风格 — 主题色描边 + 柔和 tonal 光环
  const handleSearchFocus = useCallback(
    (e: React.FocusEvent<HTMLInputElement>) => {
      e.currentTarget.style.borderColor = primaryColor
      e.currentTarget.style.boxShadow = `0 0 0 3px color-mix(in srgb, ${primaryColor} 22%, transparent)`
    },
    [primaryColor]
  )
  const handleSearchBlur = useCallback(
    (e: React.FocusEvent<HTMLInputElement>) => {
      e.currentTarget.style.borderColor = ''
      e.currentTarget.style.boxShadow = ''
      if (searchValue.trim()) addRecentSearch(searchValue)
      setSearchFocused(false)
    },
    [searchValue, addRecentSearch]
  )

  return (
    <div
      className="view-header window-controls-safe px-6 h-[72px] flex items-center justify-between gap-4 hairline-b flex-shrink-0"
      data-drag-region
    >
      <div className="flex items-baseline gap-3 min-w-0">
        <h2 className="text-[26px] font-bold text-white tracking-[-0.03em] leading-none truncate">
          {title}
        </h2>
        {count !== undefined && (
          <span
            className="text-[12px] font-medium text-zinc-500 tabular-nums leading-none whitespace-nowrap"
            data-testid="view-header-count"
          >
            {searchValue.trim() && totalCount !== undefined
              ? `匹配 ${count} / 共 ${totalCount} ${countUnit}`
              : `${count} ${countUnit}`}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        {actions}
        {onLocateCurrent && <NowPlayingButton onClick={onLocateCurrent} tooltip={locateTooltip} />}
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
        <div className="view-search-surface relative group" style={searchSurfaceVars}>
          <Search
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 transition-colors duration-200 group-focus-within:text-zinc-200"
            size={16}
          />
          <input
            ref={inputRef}
            type="text"
            id="search-input"
            placeholder={searchPlaceholder}
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && searchValue.trim()) {
                addRecentSearch(searchValue)
              }
            }}
            aria-label={searchAriaLabel}
            title="支持中文、拼音全拼或首字母搜索"
            className={cn(
              'pl-10 h-10 rounded-full text-[13px] w-64',
              searchValue ? 'pr-9' : 'pr-4',
              'bg-[var(--surface-2)] text-white placeholder-zinc-600',
              'border border-[color:var(--hairline)]',
              'focus:outline-none focus:bg-[var(--surface-3)]',
              'transition-[border-color,box-shadow] duration-200'
            )}
            onFocus={(e) => {
              handleSearchFocus(e)
              setSearchFocused(true)
            }}
            onBlur={handleSearchBlur}
          />
          {searchValue && (
            <button
              type="button"
              aria-label="清空搜索"
              title="清空搜索"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (searchValue.trim()) addRecentSearch(searchValue)
                onSearchChange('')
                inputRef.current?.focus()
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-500 hover:text-white"
            >
              <X size={14} />
            </button>
          )}
          {showRecent && (
            <div
              role="listbox"
              aria-label="最近搜索"
              onMouseDown={(e) => e.preventDefault()}
              className="absolute right-0 top-[calc(100%+8px)] z-40 w-72 p-2 rounded-[18px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] animate-menu-in"
            >
              <div className="flex items-center justify-between px-2 pb-1.5">
                <span className="text-[11px] text-zinc-500">最近搜索</span>
                <button
                  type="button"
                  onClick={() => clearRecentSearches()}
                  className="text-[11px] text-zinc-500 hover:text-white"
                >
                  清除
                </button>
              </div>
              <div className="max-h-64 overflow-y-auto space-y-0.5">
                {recentSearches.map((query) => (
                  <div key={query} className="group flex items-center">
                    <button
                      type="button"
                      role="option"
                      aria-selected={false}
                      onClick={() => {
                        onSearchChange(query)
                        addRecentSearch(query)
                        inputRef.current?.focus()
                      }}
                      className="flex-1 min-w-0 flex items-center gap-2 px-2 h-8 rounded-full text-left text-[12px] text-zinc-300 hover:text-white hover:bg-white/[0.06]"
                    >
                      <History size={13} className="text-zinc-500 flex-shrink-0" />
                      <span className="truncate">{query}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`删除最近搜索 ${query}`}
                      onClick={() => removeRecentSearch(query)}
                      className="p-1.5 rounded-full text-zinc-600 hover:text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default memo(ViewHeader)
