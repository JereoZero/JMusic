import {
  Heart,
  Music,
  EyeOff,
  Settings,
  History,
  Keyboard,
  Disc3,
  ListMusic,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react'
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
  /** 无障碍名称（默认同 label） */
  ariaLabel?: string
  ariaPressed?: boolean
  /** 悬停提示（默认同 label） */
  tooltip?: string
  /** 展开态是否也包一层 Tooltip（底部操作区使用） */
  tooltipAlways?: boolean
  tooltipSide?: 'top' | 'bottom' | 'right'
}

// M3 Expressive 导航：胶囊形交互态 + 选中项整块主题色（含柔和投影），
// hover/focus/pressed 统一走 .m3-state 状态层叠加；收起后变成 44px 圆球图标按钮。
const NAV_ITEM_BASE =
  'sidebar-nav-item m3-state gravity-press-soft group flex h-11 items-center text-[14px] tracking-[-0.01em] select-none rounded-full transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'

const NavItem = memo(function NavItem({
  icon: Icon,
  label,
  active,
  onClick,
  primaryColor,
  collapsed,
  badge = false,
  onPrefetch,
  ariaLabel,
  ariaPressed,
  tooltip,
  tooltipAlways = false,
  tooltipSide,
}: NavItemProps) {
  const button = (
    <button
      onClick={onClick}
      onPointerEnter={onPrefetch}
      onFocus={onPrefetch}
      className={cn(
        NAV_ITEM_BASE,
        collapsed ? 'mx-auto w-11 justify-center p-0' : 'w-full gap-[35px] pl-px pr-4',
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
      aria-label={ariaLabel ?? label}
      aria-pressed={ariaPressed}
      aria-current={active ? 'page' : undefined}
    >
      <span
        className={cn(
          'sidebar-nav-icon relative flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full',
          // 展开态把图标包裹层微左移 0.5px：Lucide 描边在 24 视口内有内边距，
          // 抵消后图标可见左缘才能与 48px Logo 左缘落在同一条线上（文字位置不变）
          !collapsed && '-translate-x-[0.5px]',
          // 激活项整块保持主题色（与按钮底色一致），不再在图标后面垫一层深色圆底
          active ? 'bg-transparent' : 'text-zinc-500 group-hover:text-zinc-200'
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
          'overflow-hidden whitespace-nowrap text-left transition-[max-width,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          collapsed ? 'max-w-0 opacity-0' : 'max-w-[140px] opacity-100'
        )}
      >
        {label}
      </span>
    </button>
  )

  if (!collapsed && !tooltipAlways) return button
  return (
    <Tooltip
      label={tooltip ?? label}
      side={tooltipSide ?? 'bottom'}
      align="left"
      className={cn('!flex w-full', collapsed && 'justify-center')}
    >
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

  // macOS 收起态只有 68px 宽，原生红黄绿交通灯固定在窗口左上角，会压到侧栏右边框。
  // 此时给交通灯单独留出一块顶部区域（底部分隔线 + 右边框从该区域下方开始），
  // 避免绿色按钮和侧栏竖线叠在一起。
  const macCollapsed = isMacOS && collapsed
  const logoLabel = miniMode ? '退出 mini 模式' : '进入 mini 模式'
  const brandClass = cn(
    'flex flex-col overflow-hidden leading-tight transition-[max-width,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
    collapsed ? 'max-w-0 opacity-0' : 'max-w-[120px] opacity-100'
  )
  // 收起为 68px 窄栏时内容宽度只有 47px：Logo 缩到 40px 并留出左右空隙，
  // 圆角按尺寸匹配；同时保持 flex-shrink-0 与上下内边距，避免上下被裁切。
  const logoIconClass = cn(
    'flex-shrink-0 object-contain transition-[width,height,border-radius] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
    collapsed ? 'h-10 w-10 rounded-[12px]' : 'h-12 w-12 rounded-[14px]'
  )

  return (
    <div
      onClick={handleRootClick}
      onContextMenu={handleContextMenu}
      data-sidebar-collapsed={collapsed ? 'true' : 'false'}
      data-context-hint
      // 整个侧栏都是拖动区：导航按钮 / Logo 按钮会被 useDragRegion 自动排除，
      // 其余空白处按下即可拖窗口（原先只有 Logo 那一小块能拖）
      data-drag-region
      className={cn(
        'sidebar-shell relative flex h-full flex-col bg-[var(--surface-1)] select-none transition-[width,padding,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
        collapsed ? 'w-[68px] p-2.5' : 'w-48 p-3',
        macCollapsed ? 'border-r-0' : 'border-r border-[color:var(--hairline)]'
      )}
      style={backgroundColor ? { backgroundColor } : undefined}
    >
      {/* macOS 收起态：交通灯独立顶区，右侧竖线从顶区下方开始，绿色按钮不再压线 */}
      {macCollapsed && (
        <>
          <div
            aria-hidden="true"
            data-mac-traffic-zone
            className="-mx-2.5 -mt-2.5 mb-2 h-10 flex-shrink-0 border-b border-[color:var(--hairline)]"
          />
          <div
            aria-hidden="true"
            data-mac-traffic-zone-divider
            className="pointer-events-none absolute bottom-0 right-0 top-10 w-px bg-[color:var(--hairline)]"
          />
        </>
      )}
      {/* Logo：外层是窗口拖动区域（macOS titleBarStyle=Overlay 时需要），
          点在 Logo 本体上进入 / 退出 mini 模式；收起后只保留 Logo 图标 */}
      <div
        className={cn(
          'sidebar-logo-row mb-4 flex flex-shrink-0 items-center overflow-visible transition-[padding,gap] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          collapsed ? 'justify-center gap-0 px-0' : 'gap-3 px-2',
          isMacOS ? (macCollapsed ? 'py-0' : 'py-5') : 'py-3'
        )}
        data-drag-region
      >
        {onLogoClick ? (
          <Tooltip label={logoLabel} side="bottom" align="left" className="flex">
            <button
              type="button"
              onClick={onLogoClick}
              className={cn(
                'm3-state gravity-press-soft flex flex-shrink-0 items-center rounded-[16px] p-0 text-left transition-[gap] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
                // 展开态右侧留出内边距：hover 胶囊的右边缘不会紧贴「JLocal」最后一个字母
                collapsed ? 'gap-0' : 'gap-3 pr-3'
              )}
              aria-label={logoLabel}
            >
              <img src="/logo.png" alt="JLocal" className={logoIconClass} draggable={false} />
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
            <img src="/logo.png" alt="JLocal" className={logoIconClass} draggable={false} />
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
      <nav className="sidebar-nav-primary space-y-1">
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
          label="右键切换侧栏状态"
          side="right"
          align="center"
          // 用 flex-1 + self-stretch 吃满空白区，不依赖百分比高度；展开 / 收起两种侧栏都能整块悬停触发
          className="!flex w-full flex-1 self-stretch"
        >
          <span className="block w-full flex-1 self-stretch" aria-hidden="true" />
        </Tooltip>
      </div>

      {/* 底部操作区：与主导航共用同一个 NavItem，收起动画（宽度 / 高度 / 文字收放）完全一致 */}
      <div className="mt-3 space-y-1 border-t border-[color:var(--hairline)] pt-3">
        <NavItem
          icon={collapsed ? PanelLeftOpen : PanelLeftClose}
          label={collapsed ? '展开侧栏' : '收起侧栏'}
          active={false}
          onClick={toggleSidebarCollapsed}
          primaryColor={primaryColor}
          collapsed={collapsed}
          ariaLabel={collapsed ? '展开侧栏' : '收起侧栏'}
          ariaPressed={collapsed}
          tooltip={collapsed ? '展开侧栏' : '收起侧栏'}
          tooltipAlways
          tooltipSide="top"
        />
        {onShowShortcuts && (
          <NavItem
            icon={Keyboard}
            label="快捷键"
            active={false}
            onClick={onShowShortcuts}
            primaryColor={primaryColor}
            collapsed={collapsed}
            ariaLabel="键盘快捷键"
            tooltip={`键盘快捷键 (${MOD_KEY_LABEL}/)`}
            tooltipAlways
            tooltipSide="top"
            onPrefetch={onPrefetchView ? () => onPrefetchView('settings') : undefined}
          />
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
