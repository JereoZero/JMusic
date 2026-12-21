import { Heart, Music, EyeOff, Settings, History, Keyboard, Disc3, ListMusic } from 'lucide-react'
import { memo, useCallback, useMemo } from 'react'
import type { ViewType } from '../types'
import { APP_CONFIG } from '../config'
import { getOnPrimary } from '../config/themes'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { useUpdateStore } from '../stores/updateStore'
import { useUiStore } from '../stores/uiStore'
import { cn } from '../utils/cn'
import { isMacOS, MOD_KEY_LABEL } from '../utils/platform'
import Tooltip from './Tooltip'

interface SidebarProps {
  currentView: ViewType
  onViewChange: (view: ViewType) => void
  onToggleSettings: () => void
  onShowShortcuts?: () => void
  /** 悬停 / 聚焦导航项时预加载对应视图 chunk，避免首次切换等待 */
  onPrefetchView?: (view: ViewType) => void
  /** 随专辑变化的底色（比内容区略暗）；不传则用默认表面色 */
  backgroundColor?: string
  /** 点击 Logo 进入 / 退出 mini 模式 */
  onLogoClick?: () => void
  /** 当前是否处于 mini 模式（决定 Logo 的无障碍名称与提示） */
  miniMode?: boolean
  /**
   * 点击侧栏「没有按钮的空白处」时触发。
   * 歌词模式下用它退出歌词页；导航按钮自己会切视图，不走这里。
   */
  onBlankClick?: () => void
}

interface NavItemProps {
  icon: React.ElementType
  label: string
  active: boolean
  onClick: () => void
  primaryColor: string
  collapsed: boolean
  /** 右上角红点（如「设置」有可用更新） */
  badge?: boolean
  onPrefetch?: () => void
}

// M3 Expressive 导航：胶囊形交互态 + 选中项整块主题色（含柔和投影），
// hover/focus/pressed 统一走 .m3-state 状态层叠加；收起后变成 44px 圆球图标按钮。
const NAV_ITEM_BASE =
  'm3-state gravity-press-soft group flex items-center text-[14px] tracking-[-0.01em] select-none rounded-full transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'

const NavItem = memo(function NavItem({
  icon: Icon,
  label,
  active,
  onClick,
  primaryColor,
  collapsed,
  badge = false,
  onPrefetch,
}: NavItemProps) {
  const button = (
    <button
      onClick={onClick}
      onPointerEnter={onPrefetch}
      onFocus={onPrefetch}
      className={cn(
        NAV_ITEM_BASE,
        collapsed ? 'mx-auto h-11 w-11 justify-center p-0' : 'w-full gap-3 py-2 pl-2 pr-4',
        active ? 'font-semibold' : 'text-zinc-400 hover:text-white'
      )}
      style={
        active
          ? {
              backgroundColor: primaryColor,
              color: getOnPrimary(primaryColor),
              boxShadow: `0 8px 20px -10px ${primaryColor}`,
            }
          : undefined
      }
      aria-label={label}
      aria-current={active ? 'page' : undefined}
    >
      <span
        className={cn(
          'relative flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full transition-colors duration-200',
          active ? 'bg-black/10' : 'text-zinc-500 group-hover:text-zinc-200'
        )}
      >
        <Icon size={18} strokeWidth={active ? 2.4 : 2} />
        {badge && (
          <span
            className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-[var(--surface-1)]"
            aria-hidden="true"
            data-update-badge
          />
        )}
      </span>
      <span
        aria-hidden={collapsed || undefined}
        className={cn(
          'overflow-hidden whitespace-nowrap text-left transition-[max-width,opacity] duration-200 ease-out',
          collapsed ? 'max-w-0 opacity-0' : 'max-w-[140px] opacity-100'
        )}
      >
        {label}
      </span>
    </button>
  )

  if (!collapsed) return button
  return (
    <Tooltip label={label} side="bottom" align="left" className="w-full justify-center">
      {button}
    </Tooltip>
  )
})

const Sidebar = memo(function Sidebar({
  currentView,
  onViewChange,
  onToggleSettings,
  onShowShortcuts,
  onPrefetchView,
  backgroundColor,
  onLogoClick,
  miniMode = false,
  onBlankClick,
}: SidebarProps) {
  const primaryColor = useThemeStore(selectPrimaryColor)
  const hasAvailableUpdate = useUpdateStore((s) => Boolean(s.updateInfo?.hasUpdate))
  const collapsed = useUiStore((s) => s.sidebarCollapsed)
  const toggleSidebarCollapsed = useUiStore((s) => s.toggleSidebarCollapsed)

  const navItems = useMemo(
    () => [
      { id: 'liked' as ViewType, icon: Heart, label: '我喜欢' },
      { id: 'history' as ViewType, icon: History, label: '播放历史' },
      { id: 'local' as ViewType, icon: Music, label: '本地音乐' },
      { id: 'albums' as ViewType, icon: Disc3, label: '专辑' },
      { id: 'playlists' as ViewType, icon: ListMusic, label: '歌单' },
      { id: 'hidden' as ViewType, icon: EyeOff, label: '已隐藏' },
    ],
    []
  )

  // M11 修复：预计算每个 nav item 的 onClick，引用稳定，配合 memo 避免重渲染
  const navClickHandlers = useMemo(() => {
    const handlers: Record<string, () => void> = {}
    for (const item of navItems) {
      handlers[item.id] = () => onViewChange(item.id)
    }
    return handlers
  }, [navItems, onViewChange])

  // 只有点在「没有按钮的空白处」才算空白点击：落在按钮/链接/输入框上时
  // 它们自己的 onClick 已经处理了（导航按钮切视图会顺带关掉歌词页），
  // 这里再触发一次会造成重复处理。
  const handleRootClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!onBlankClick) return
      const target = e.target as HTMLElement
      if (target.closest('button, a, input, select, textarea, [role="button"]')) return
      onBlankClick()
    },
    [onBlankClick]
  )

  // 右键侧栏任意位置：在完整侧栏 ↔ 仅图标圆球侧栏之间切换（持久化到 uiStore）
  const handleContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault()
      toggleSidebarCollapsed()
    },
    [toggleSidebarCollapsed]
  )

  const logoLabel = miniMode ? '退出 mini 模式' : '进入 mini 模式'
  const brandClass = cn(
    'flex flex-col overflow-hidden leading-tight transition-[max-width,opacity] duration-200 ease-out',
    collapsed ? 'max-w-0 opacity-0' : 'max-w-[120px] opacity-100'
  )

  return (
    <div
      onClick={handleRootClick}
      onContextMenu={handleContextMenu}
      data-sidebar-collapsed={collapsed ? 'true' : 'false'}
      // 整个侧栏都是拖动区：导航按钮 / Logo 按钮会被 useDragRegion 自动排除，
      // 其余空白处按下即可拖窗口（原先只有 Logo 那一小块能拖）
      data-drag-region
      className={cn(
        'flex h-full flex-col border-r border-[color:var(--hairline)] bg-[var(--surface-1)] select-none transition-[width,padding,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
        collapsed ? 'w-[68px] p-2.5' : 'w-48 p-3'
      )}
      style={backgroundColor ? { backgroundColor } : undefined}
    >
      {/* Logo：外层是窗口拖动区域（macOS titleBarStyle=Overlay 时需要），
          点在 Logo 本体上进入 / 退出 mini 模式；收起后只保留 Logo 图标 */}
      <div
        className={cn(
          'mb-4 flex items-center',
          collapsed ? 'justify-center px-0' : 'gap-3 px-2',
          isMacOS ? 'py-5' : 'py-3'
        )}
        data-drag-region
      >
        {onLogoClick ? (
          <Tooltip
            label={logoLabel}
            side="bottom"
            align="left"
            className={collapsed ? '' : '-m-1.5'}
          >
            <button
              type="button"
              onClick={onLogoClick}
              className={cn(
                'm3-state gravity-press-soft flex items-center rounded-[16px] text-left transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
                collapsed ? 'justify-center p-0' : 'gap-3 p-1.5'
              )}
              aria-label={logoLabel}
            >
              <img
                src="/logo.png"
                alt="JLocal"
                className="h-10 w-10 flex-shrink-0 rounded-[12px] object-contain"
                draggable={false}
              />
              <span aria-hidden={collapsed || undefined} className={brandClass}>
                <span className="whitespace-nowrap text-[17px] font-bold tracking-[-0.02em] text-white">
                  JLocal
                </span>
                <span className="eyebrow mt-0.5 whitespace-nowrap">{APP_CONFIG.version}</span>
              </span>
            </button>
          </Tooltip>
        ) : (
          <>
            <img
              src="/logo.png"
              alt="JLocal"
              className="h-10 w-10 flex-shrink-0 rounded-[12px] object-contain"
              draggable={false}
            />
            <div aria-hidden={collapsed || undefined} className={brandClass}>
              <span className="whitespace-nowrap text-[17px] font-bold tracking-[-0.02em] text-white">
                JLocal
              </span>
              <span className="eyebrow mt-0.5 whitespace-nowrap">{APP_CONFIG.version}</span>
            </div>
          </>
        )}
      </div>

      {/* 主导航 */}
      <nav className="space-y-1">
        {navItems.map((item) => (
          <NavItem
            key={item.id}
            icon={item.icon}
            label={item.label}
            active={currentView === item.id}
            onClick={navClickHandlers[item.id]}
            primaryColor={primaryColor}
            collapsed={collapsed}
            onPrefetch={onPrefetchView ? () => onPrefetchView(item.id) : undefined}
          />
        ))}
      </nav>

      {/* 导航与底部之间的空白区：悬停提示可以右键切换侧栏（收起 / 展开）状态。
          右键事件冒泡到根节点统一处理；左侧点击仍走 onBlankClick（歌词页空白点击退出）。 */}
      <div className="flex min-h-0 flex-1" data-sidebar-blank>
        <Tooltip
          key={collapsed ? 'rail-blank' : 'full-blank'}
          label="右键切换菜单栏状态"
          side="right"
          align="center"
          // 用 flex-1 + self-stretch 吃满空白区，不依赖百分比高度；展开 / 收起两种侧栏都能整块悬停触发
          className="!flex w-full flex-1 self-stretch"
        >
          <span className="block w-full flex-1 self-stretch" aria-hidden="true" />
        </Tooltip>
      </div>

      {/* 底部操作区 */}
      <div className="mt-3 space-y-1 border-t border-[color:var(--hairline)] pt-3">
        {onShowShortcuts && (
          <Tooltip
            label={`键盘快捷键 (${MOD_KEY_LABEL}/)`}
            align="left"
            className={collapsed ? 'w-full justify-center' : 'w-full'}
          >
            <button
              onClick={onShowShortcuts}
              onPointerEnter={onPrefetchView ? () => onPrefetchView('settings') : undefined}
              className={cn(
                NAV_ITEM_BASE,
                collapsed ? 'mx-auto h-11 w-11 justify-center p-0' : 'w-full gap-3 py-2 pl-2 pr-4',
                'text-zinc-400 hover:text-white'
              )}
              aria-label="键盘快捷键"
            >
              <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors group-hover:text-zinc-200">
                <Keyboard size={18} strokeWidth={2} />
              </span>
              <span
                aria-hidden={collapsed || undefined}
                className={cn(
                  'overflow-hidden whitespace-nowrap text-left transition-[max-width,opacity] duration-200 ease-out',
                  collapsed ? 'max-w-0 opacity-0' : 'max-w-[140px] opacity-100'
                )}
              >
                快捷键
              </span>
            </button>
          </Tooltip>
        )}
        <NavItem
          icon={Settings}
          label="设置"
          active={currentView === 'settings'}
          onClick={onToggleSettings}
          primaryColor={primaryColor}
          collapsed={collapsed}
          badge={hasAvailableUpdate}
          onPrefetch={onPrefetchView ? () => onPrefetchView('settings') : undefined}
        />
      </div>
    </div>
  )
})

export default Sidebar
