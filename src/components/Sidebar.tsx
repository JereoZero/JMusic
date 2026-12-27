import {
  Heart,
  Music,
  EyeOff,
  Settings,
  History,
  Disc3,
  ListMusic,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react'
import { memo, useCallback, useMemo } from 'react'
import type { ViewType } from '../types'
import { APP_CONFIG, APP_DISPLAY_VERSION } from '../config'
import { PRIMARY_COLOR_CSS_VAR, getOnPrimary } from '../config/themes'
import { useUpdateStore } from '../stores/updateStore'
import { useBackgroundStore } from '../stores/backgroundStore'
import { useThemedLogoMask } from '../hooks/useThemedLogoMask'
import { useUiStore } from '../stores/uiStore'
import { cn } from '../utils/cn'
import { isMacOS } from '../utils/platform'
import Tooltip from './Tooltip'

interface SidebarProps {
  currentView: ViewType
  onViewChange: (view: ViewType) => void
  onToggleSettings: () => void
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
  'sidebar-nav-item m3-state gravity-press-soft group flex items-center text-[14px] tracking-[-0.01em] select-none rounded-full transition-[width,height,margin-left,padding-left,padding-right,background-color,box-shadow,color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'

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
        // 文字改为绝对定位淡出，按钮宽度收缩时不再逐帧重排文本，收起动画更跟手
        'relative overflow-hidden',
        // 展开态 48px 高（半径 24）配 32px 图标圆（半径 16），左侧外圆弧与内部图标圆同心。
        // 采用用户选定的 128px 胶囊宽度：侧栏 148px 内左右各留 10px，左侧内距 18px 使图标
        // 仍从 28px 开始、中心仍在 44px，文字起点仍与 Logo 右侧文字对齐。
        // 始终左对齐图标并只过渡宽度 / 左内距：收起时图标中心留在 34px 中轴，
        // 不再像 justify-center 那样在切换瞬间先跳到按钮中央再缩回
        collapsed
          ? 'ml-[10px] h-11 w-11 py-0 pl-1.5 pr-1.5'
          : '-ml-0.5 h-12 w-[128px] pl-[18px] pr-4',
        active ? 'font-semibold' : 'text-zinc-400 hover:text-white'
      )}
      style={{
        ...(active
          ? {
              backgroundColor: primaryColor,
              color: getOnPrimary(primaryColor),
              boxShadow: `0 8px 20px -10px ${primaryColor}`,
            }
          : {}),
      }}
      aria-label={ariaLabel ?? label}
      aria-pressed={ariaPressed}
      aria-current={active ? 'page' : undefined}
    >
      <span
        className={cn(
          'sidebar-nav-icon relative flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full',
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
      {/* 导航文字不参与收起时的逐帧布局：固定在图标右侧，仅用合成层 opacity / transform 淡出；
          按钮自身 width 收缩时由 overflow-hidden 平滑裁切 */}
      <span className="pointer-events-none absolute left-[66px] top-0 flex h-full items-center">
        <span
          aria-hidden={collapsed || undefined}
          className={cn(
            'whitespace-nowrap text-left transition-[opacity,transform] ease-[cubic-bezier(0.22,1,0.36,1)]',
            collapsed
              ? '-translate-x-2 opacity-0 duration-150 delay-0'
              : 'translate-x-0 opacity-100 duration-200 delay-100'
          )}
        >
          {label}
        </span>
      </span>
    </button>
  )

  // 始终保留 Tooltip 包裹结构：展开 ↔ 收起时按钮 DOM 不重建，宽度 / 圆角 / 文字淡出才能真正过渡
  return (
    <Tooltip
      label={tooltip ?? label}
      side={tooltipSide ?? 'bottom'}
      align="left"
      className="!flex w-full"
      disabled={!collapsed && !tooltipAlways}
    >
      {button}
    </Tooltip>
  )
})

const Sidebar = memo(function Sidebar({
  currentView,
  onViewChange,
  onToggleSettings,
  onPrefetchView,
  backgroundColor,
  onLogoClick,
  miniMode = false,
  onBlankClick,
}: SidebarProps) {
  const primaryColor = PRIMARY_COLOR_CSS_VAR
  const hasAvailableUpdate = useUpdateStore((s) => Boolean(s.updateInfo?.hasUpdate))
  const logoFollowTheme = useBackgroundStore((s) => s.logoFollowTheme)
  const glass = useBackgroundStore((s) => s.glass)
  // 白色 J 形遮罩叠在 var(--primary-color) 底色上：底色不再预烘焙成固定图片，
  // 切歌时跟随全局主色通道逐帧过渡，与按钮 / 进度条保持同一滑动渐变。
  const logoMask = useThemedLogoMask(logoFollowTheme)
  const themedLogoMask = logoFollowTheme ? logoMask : null
  const logoSrc = themedLogoMask ?? '/logo-256.png'
  const logoStyle = themedLogoMask ? { backgroundColor: 'var(--primary-color)' } : undefined
  const collapsed = useUiStore((s) => s.sidebarCollapsed)
  const toggleSidebarCollapsed = useUiStore((s) => s.toggleSidebarCollapsed)
  const navItems = useMemo(
    () => [
      { id: 'liked' as ViewType, icon: Heart, label: '喜欢' },
      { id: 'playlists' as ViewType, icon: ListMusic, label: '歌单' },
      { id: 'local' as ViewType, icon: Music, label: '本地' },
      { id: 'albums' as ViewType, icon: Disc3, label: '专辑' },
      { id: 'history' as ViewType, icon: History, label: '历史' },
      { id: 'hidden' as ViewType, icon: EyeOff, label: '隐藏' },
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

  // macOS 收起态与展开态统一使用整高侧栏表面 + 连续右边框：
  // 不再给交通灯留顶部透明切口和圆角上边线，避免窗口左上角看起来被切掉一块。
  const macCollapsed = isMacOS && collapsed
  const logoLabel = miniMode ? '退出 mini 模式' : '进入 mini 模式'
  const isTestBuild = APP_DISPLAY_VERSION !== APP_CONFIG.version
  const versionTextClass = cn(
    'eyebrow mt-0.5 whitespace-nowrap',
    isTestBuild && 'sidebar-test-version'
  )
  const brandClass = cn(
    'flex flex-col leading-tight transition-[opacity,transform] ease-[cubic-bezier(0.22,1,0.36,1)]',
    collapsed
      ? '-translate-x-2 opacity-0 duration-150 delay-0'
      : 'translate-x-0 opacity-100 duration-200 delay-100'
  )
  // Logo 用固定 48px 盒子 + transform scale 缩到 40px（圆角随 transform 等比缩小），
  // 收起 / 展开只走合成层，不再逐帧变更宽高触发排版。
  const logoIconClass = cn(
    'h-12 w-12 flex-shrink-0 rounded-[14px] object-contain transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
    collapsed ? 'scale-[0.8333]' : 'scale-100'
  )
  const logoNode = (
    // 固定 48px 锚点：收起时 Logo 在锚点中心缩小，不再跟随按钮宽度 / 居中方式切换而左右晃动；
    // 悬停时用带轻微回弹的缓动放大整块 Logo（与左下角封面悬停反馈同一观感）。
    <span className="dock-hover-group-scale [--dock-hover-scale:1.06] [--dock-press-scale:0.98] relative flex h-12 w-12 flex-shrink-0 items-center justify-center">
      <img
        src={logoSrc}
        alt="Jlocal"
        className={logoIconClass}
        style={logoStyle}
        draggable={false}
      />
      {glass && (
        <span
          aria-hidden="true"
          className={cn(
            'logo-liquid-glass pointer-events-none absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-[14px] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
            collapsed ? 'scale-[0.8333]' : 'scale-100'
          )}
        />
      )}
    </span>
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
        'sidebar-shell relative flex h-full flex-col overflow-hidden select-none transition-[width,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
        'bg-[var(--surface-1)]',
        collapsed ? 'w-[68px]' : 'w-[148px]',
        'border-r border-[color:var(--hairline)]'
      )}
      style={{
        ...(backgroundColor ? { backgroundColor } : {}),
        // 宽度收起仍保持原 300ms 曲线；专辑底色与全局 320ms 表面色通道对齐
        transition:
          'width 300ms cubic-bezier(0.22, 1, 0.36, 1), background-color 320ms cubic-bezier(0.33, 0, 0.67, 1)',
      }}
    >
      {/* 固定 148px 内层 + 整体平移：宽度和所有横向位置由同一条 300ms 曲线驱动，
          收起时内层平移 -10px，图标 / Logo / 分隔线共享同一路径，避免多属性各自过渡造成晃动 */}
      <div
        data-sidebar-inner
        className={cn(
          'sidebar-inner absolute inset-y-0 left-0 flex w-[148px] flex-col p-3 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          collapsed ? '-translate-x-[10px]' : 'translate-x-0'
        )}
      >
        {/* macOS 收起态：交通灯独立顶区。展开态保持挂载并平滑收放到 0 高，上边线跟着同一条曲线移动 */}
        {isMacOS && (
          <div
            aria-hidden="true"
            data-mac-traffic-zone
            className={cn(
              'relative -mx-3 -mt-3 flex-shrink-0 overflow-hidden transition-[height,margin-bottom] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
              // 收起态：交通灯胶囊高 32px，Logo 顶部留 14px（与 68px 窄栏左右 14px 留白一致）
              // → 胶囊下边线到 Logo 顶 = 14px；mb 0.5(2px) + Logo 盒子内 4px 居中缩进 = 6px
              collapsed ? 'mb-0.5 h-10' : 'mb-0 h-0'
            )}
          />
        )}
        {/* Logo：外层是窗口拖动区域（macOS titleBarStyle=Overlay 时需要），
            点在 Logo 本体上进入 / 退出 mini 模式；收起后只保留 Logo 图标 */}
        <div
          className={cn(
            'sidebar-logo-row relative mb-4 flex flex-shrink-0 items-center overflow-visible px-2 transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
            isMacOS ? (macCollapsed ? 'py-0' : 'pt-12 pb-2') : 'py-3'
          )}
          data-drag-region
        >
          {onLogoClick ? (
            <Tooltip label={logoLabel} side="bottom" align="left" className="flex">
              <button
                type="button"
                onClick={onLogoClick}
                className={cn(
                  'group/logo m3-state gravity-press-soft relative flex flex-shrink-0 items-center rounded-[16px] p-0 text-left transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
                  // 展开态 hover 胶囊宽 108px：侧栏 148px 内左右各留 20px，与 Logo 左缘留白对称；
                  // 文字区可用宽度 52px，小写 local 缩小到 14px 使上缘与大写 J 对齐并保证右缘不贴边
                  collapsed ? 'w-12' : 'w-[108px]'
                )}
                aria-label={logoLabel}
              >
                {logoNode}
                <span className="pointer-events-none absolute left-14 top-0 flex h-full items-center">
                  <span
                    aria-hidden={collapsed || undefined}
                    data-sidebar-brand
                    className={brandClass}
                  >
                    <span className="whitespace-nowrap text-[15px] font-bold tracking-[-0.02em] text-white">
                      J<span className="text-[14px]">local</span>
                    </span>
                    <span className={versionTextClass}>{APP_DISPLAY_VERSION}</span>
                  </span>
                </span>
              </button>
            </Tooltip>
          ) : (
            <>
              {logoNode}
              <span className="pointer-events-none absolute left-[68px] top-0 flex h-full items-center">
                <span
                  aria-hidden={collapsed || undefined}
                  data-sidebar-brand
                  className={brandClass}
                >
                  <span className="whitespace-nowrap text-[15px] font-bold tracking-[-0.02em] text-white">
                    J<span className="text-[14px]">local</span>
                  </span>
                  <span className={versionTextClass}>{APP_DISPLAY_VERSION}</span>
                </span>
              </span>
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
            label={collapsed ? '展开' : '收起'}
            active={false}
            onClick={toggleSidebarCollapsed}
            primaryColor={primaryColor}
            collapsed={collapsed}
            ariaLabel={collapsed ? '展开' : '收起'}
            ariaPressed={collapsed}
            tooltip={collapsed ? '展开' : '收起'}
            tooltipAlways
            tooltipSide="top"
          />
          <NavItem
            icon={Settings}
            label="设置"
            active={currentView === 'settings'}
            onClick={onToggleSettings}
            primaryColor={primaryColor}
            collapsed={collapsed}
            badge={hasAvailableUpdate}
            tooltipSide="top"
            onPrefetch={onPrefetchView ? () => onPrefetchView('settings') : undefined}
          />
        </div>
      </div>
    </div>
  )
})

export default Sidebar
