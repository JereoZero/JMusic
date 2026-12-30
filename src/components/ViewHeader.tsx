import { memo, useCallback, useRef, ReactNode } from 'react'
import { PRIMARY_COLOR_CSS_VAR } from '../config/themes'
import { RefreshCw, Search, X } from 'lucide-react'
import { cn } from '../utils/cn'
import { loadPinyinEngine } from '../utils/pinyinMatch'
import Tooltip from './Tooltip'
import NowPlayingButton from './NowPlayingButton'
import { usePlayerBarSurfaceVars } from '../hooks/usePlayerBarSurface'
import { useOverlayPresence } from '../hooks/useOverlayPresence'
import { useViewActive } from '../app/viewActivity'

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
  /** 放在标题与数量右侧、靠页面左前方的操作（如主列表的「播放全部」） */
  leadingActions?: ReactNode
  /** 点击标题栏「正在播放」按钮：定位到当前播放的歌曲 / 专辑 / 歌手 */
  onLocateCurrent?: () => void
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
  leadingActions,
  onLocateCurrent,
}: ViewHeaderProps) {
  const primaryColor = PRIMARY_COLOR_CSS_VAR
  // 搜索框与「正在播放」都对齐底边栏的专辑色深度
  const searchSurfaceVars = usePlayerBarSurfaceVars()
  const inputRef = useRef<HTMLInputElement>(null)
  const viewActive = useViewActive()
  const clearPresence = useOverlayPresence(searchValue ? true : null, 120)

  // 平面化焦点态：M3 风格 — 主题色描边 + 柔和 tonal 光环
  const handleSearchFocus = useCallback(
    (e: React.FocusEvent<HTMLInputElement>) => {
      e.currentTarget.style.borderColor = primaryColor
      e.currentTarget.style.boxShadow = `0 0 0 3px color-mix(in srgb, ${primaryColor} 22%, transparent)`
      // 聚焦搜索框即开始按需加载拼音词典，不等首屏包带入
      void loadPinyinEngine().catch(() => {})
    },
    [primaryColor]
  )
  const handleSearchBlur = useCallback((e: React.FocusEvent<HTMLInputElement>) => {
    e.currentTarget.style.borderColor = ''
    e.currentTarget.style.boxShadow = ''
  }, [])

  return (
    <div
      className="view-header window-controls-safe px-6 h-[72px] flex items-center justify-between gap-4 hairline-b shrink-0"
      data-drag-region
    >
      <div className="view-header-left flex items-center gap-4 min-w-0 flex-1">
        <div className="view-header-title-group flex items-baseline gap-3 min-w-0">
          <h2 className="view-header-title text-[26px] font-bold text-white tracking-[-0.03em] leading-none truncate">
            {title}
          </h2>
          {count !== undefined && (
            <span
              className="view-header-count text-[12px] font-medium text-zinc-500 tabular-nums leading-none whitespace-nowrap"
              data-testid="view-header-count"
            >
              {searchValue.trim() && totalCount !== undefined
                ? `匹配 ${count} / 共 ${totalCount} ${countUnit}`
                : `${count} ${countUnit}`}
            </span>
          )}
        </div>
        {leadingActions && (
          <div
            className="flex items-center gap-2 shrink-0"
            data-testid="view-header-leading-actions"
          >
            {leadingActions}
          </div>
        )}
      </div>
      <div className="view-header-right flex items-center gap-2 shrink-0">
        {actions}
        {onLocateCurrent && <NowPlayingButton onClick={onLocateCurrent} />}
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
            data-search-input={viewActive ? 'true' : undefined}
            placeholder={searchPlaceholder}
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label={searchAriaLabel}
            aria-description="支持中文、拼音全拼或首字母搜索"
            className={cn(
              'pl-10 h-10 rounded-full text-[13px] w-64',
              searchValue ? 'pr-9' : 'pr-4',
              'bg-[var(--surface-2)] text-white placeholder:text-zinc-600',
              'border border-[color:var(--hairline)]',
              'focus:outline-hidden focus:bg-[var(--surface-3)]',
              'transition-[border-color,box-shadow] duration-200'
            )}
            onFocus={handleSearchFocus}
            onBlur={handleSearchBlur}
          />
          {clearPresence.value && (
            <Tooltip label="清空搜索" side="bottom" className="contents">
              <button
                type="button"
                aria-label="清空搜索"
                data-state={clearPresence.leaving ? 'closing' : 'open'}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onSearchChange('')
                  inputRef.current?.focus()
                }}
                className="clear-control-pop hit-expand dock-hover-scale [--dock-hover-scale:1.1] [--dock-press-scale:0.94] absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-500 hover:text-white"
              >
                <X size={14} />
              </button>
            </Tooltip>
          )}
        </div>
      </div>
    </div>
  )
}

export default memo(ViewHeader)
