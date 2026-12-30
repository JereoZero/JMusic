import { Heart, Music, EyeOff, Settings, History, Disc3, MicVocal, ListMusic } from 'lucide-react'
import { memo, useCallback, useMemo, useState } from 'react'
import type { ViewType } from '../types'
import { APP_CONFIG, APP_DISPLAY_VERSION } from '../config'
import { PRIMARY_COLOR_CSS_VAR, getOnPrimary } from '../config/themes'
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
  onPrefetch?: () => void
  /** 无障碍名称（默认同 label） */
  ariaLabel?: string
  ariaPressed?: boolean
  /** 悬停提示（默认同 label） */
  tooltip?: string
  /** 展开态是否也包一层 Tooltip（底部操作区使用） */
  tooltipAlways?: boolean
  tooltipSide?: 'top' | 'bottom' | 'right'
  /** 收起态被隐藏的导航项不可通过键盘聚焦 */
  tabIndex?: number
}

// M3 Expressive 导航：胶囊形交互态 + 选中项整块主题色（含柔和投影），
// hover/focus/pressed 统一走 .m3-state 状态层叠加；收起后变成 48px 圆球图标按钮。
// 收起 / 展开的宽度、内边距与文字淡出由 styles/sidebar.css 统一驱动。
const NAV_ITEM_BASE =
  'sidebar-nav-item m3-state gravity-press-soft group relative flex items-center overflow-hidden text-[14px] tracking-[-0.01em] select-none rounded-full'

const NavItem = memo(function NavItem({
  icon: Icon,
  label,
  active,
  onClick,
  primaryColor,
  collapsed,
  onPrefetch,
  ariaLabel,
  ariaPressed,
  tooltip,
  tooltipAlways = false,
  tooltipSide,
  tabIndex,
}: NavItemProps) {
  // 每次点击（包括重复点当前项）递增，让图标重挂一次以重播落定回弹，不改变按钮或布局
  const [clickPulse, setClickPulse] = useState(0)
  const handleClick = useCallback(() => {
    setClickPulse((seq) => seq + 1)
    onClick()
  }, [onClick])
  const button = (
    <button
      onClick={handleClick}
      onPointerEnter={onPrefetch}
      onFocus={onPrefetch}
      tabIndex={tabIndex}
      className={cn(
        NAV_ITEM_BASE,
        // 文字绝对定位淡出，按钮宽度收缩时不再逐帧重排文本，收起动画更跟手。
        // 展开 128px / 收起 48px，高度始终 48px：左缘在视口恒为 10px、右缘恒距侧栏右缘 10px，
        // 收起时活动胶囊仅横向收成 48px 圆，图标随内层平移 10px 落到 34px 中轴；
        // 列表行高不变，因此收起过程不会出现整列纵向挤压。具体过渡见 styles/sidebar.css。
        collapsed ? 'ml-2 h-12 w-12 py-0 pl-2 pr-2' : '-ml-0.5 h-12 w-[128px] pl-[18px] pr-4',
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
        key={clickPulse}
        className={cn(
          'sidebar-nav-icon relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
          clickPulse > 0 && 'sidebar-nav-icon-click',
          // 激活项整块保持主题色（与按钮底色一致），不再在图标后面垫一层深色圆底
          active ? 'bg-transparent' : 'text-zinc-500 group-hover:text-zinc-200'
        )}
      >
        <Icon size={18} strokeWidth={active ? 2.4 : 2} />
      </span>
      {/* 导航文字固定在图标右侧，不参与收起时的逐帧布局，只由 sidebar.css 控制透明度淡出；
          按钮自身 width 收缩时由 overflow-hidden 平滑裁切 */}
      <span className="pointer-events-none absolute left-[66px] top-0 flex h-full items-center">
        <span
          aria-hidden={collapsed || undefined}
          className="sidebar-nav-label whitespace-nowrap text-left"
        >
          {label}
        </span>
      </span>
    </button>
  )

  // 始终保留 Tooltip 包裹结构：展开 ↔ 收起时按钮 DOM 不重建，宽度 / 圆角 / 文字淡出才能真正过渡
  // 收起态的导航提示统一从右侧垂直居中弹出，既不压住下方导航项，也不让图标从提示框边缘漏出来。
  const resolvedTooltipSide = tooltipSide ?? 'right'
  return (
    <Tooltip
      label={tooltip ?? label}
      side={resolvedTooltipSide}
      align={resolvedTooltipSide === 'right' ? 'center' : 'left'}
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
      { id: 'artists' as ViewType, icon: MicVocal, label: '歌手' },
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
  const brandClass = 'sidebar-brand-text flex flex-col leading-tight'
  // Logo 用固定 48px 盒子 + scale 缩到 40px（圆角随 scale 等比缩小），
  // 收起 / 展开只走合成层，不再逐帧变更宽高触发排版；时长与曲线由 sidebar.css 驱动。
  const logoIconClass = cn(
    'sidebar-logo-icon h-12 w-12 shrink-0 rounded-[14px] object-contain',
    collapsed ? 'scale-[0.8333]' : 'scale-100'
  )
  const logoNode = (
    // 固定 48px 锚点：收起时 Logo 在锚点中心缩小，不再跟随按钮宽度 / 居中方式切换而左右晃动；
    // 悬停时用带轻微回弹的缓动放大整块 Logo（与左下角封面悬停反馈同一观感）。
    <span className="dock-hover-group-scale [--dock-hover-scale:1.06] [--dock-press-scale:0.98] relative flex h-12 w-12 shrink-0 items-center justify-center">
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
            'logo-liquid-glass sidebar-logo-glass pointer-events-none absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-[14px]',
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
        'sidebar-shell relative flex h-full flex-col overflow-hidden select-none',
        'bg-[var(--surface-1)]',
        collapsed ? 'w-[68px]' : 'w-[148px]',
        'border-r border-[color:var(--hairline)]'
      )}
      style={backgroundColor ? { backgroundColor } : undefined}
    >
      {/* 固定 148px 内层 + 整体平移：宽度、内层平移与按钮水平几何由 sidebar.css 同一条
          200ms（收起）/ 280ms（展开）曲线驱动，图标 / Logo / 活动胶囊共享同一路径 */}
      <div
        data-sidebar-inner
        className="sidebar-inner absolute inset-y-0 left-0 flex w-[148px] flex-col p-3"
      >
        {/* macOS 收起态：交通灯独立顶区。展开态保持挂载并平滑收放到 0 高，上边线跟着同一条曲线移动 */}
        {isMacOS && (
          <div
            aria-hidden="true"
            data-mac-traffic-zone
            className={cn(
              'relative -mx-3 -mt-3 shrink-0 overflow-hidden',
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
            'sidebar-logo-row relative mb-4 flex shrink-0 items-center overflow-visible px-2',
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
                  'sidebar-logo-button group/logo m3-state gravity-press-soft relative flex shrink-0 items-center rounded-[16px] p-0 text-left',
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

        {/* 主导航：收起态只保留 4 个核心入口（喜欢 / 歌单 / 本地 / 歌手）；专辑 / 历史 / 隐藏
            继续挂载并用高度 + 透明度过渡隐藏，这样展开时可以沿同一节奏恢复，不出现图标瞬间跳变 */}
        <nav className="sidebar-nav-primary">
          {navItems.map((item) => {
            const collapseHidden =
              item.id === 'albums' || item.id === 'history' || item.id === 'hidden'
            return (
              <div
                key={item.id}
                data-sidebar-nav-slot={item.id}
                data-sidebar-nav-collapsible={collapseHidden ? 'true' : undefined}
                aria-hidden={collapseHidden && collapsed ? true : undefined}
                className={cn(
                  'sidebar-nav-slot',
                  collapseHidden && 'sidebar-nav-slot--collapsible'
                )}
              >
                <NavItem
                  icon={item.icon}
                  label={item.label}
                  active={currentView === item.id}
                  onClick={navClickHandlers[item.id]}
                  primaryColor={primaryColor}
                  collapsed={collapsed}
                  onPrefetch={onPrefetchView ? () => onPrefetchView(item.id) : undefined}
                  tabIndex={collapseHidden && collapsed ? -1 : undefined}
                />
              </div>
            )
          })}
        </nav>

        {/* 导航与底部之间的空白区：悬停提示可以右键切换侧栏（收起 / 展开）状态。
            右键事件冒泡到根节点统一处理；左侧点击仍走 onBlankClick（歌词页空白点击退出）。
            不可见的 48×48 锚点与导航项按钮同起点，提示位置与「喜欢」等导航提示一致；
            收起态悬停即显示「右键展开」，展开态停留 0.2s 才显示「右键收起」。 */}
        <div className="flex min-h-0 flex-1" data-sidebar-blank>
          <Tooltip
            key={collapsed ? 'rail-blank' : 'full-blank'}
            label={collapsed ? '右键展开' : '右键收起'}
            side="bottom"
            align="left"
            showDelayMs={collapsed ? 0 : 200}
            // 用 flex-1 + self-stretch 吃满空白区，不依赖百分比高度；展开 / 收起两种侧栏都能整块悬停触发
            className="!flex w-full flex-1 self-stretch"
          >
            {/* 展开态内容起点 x=12 + (-2) = 10，收起态 x=12 + 8 - 10(整体左移) = 10，
                与上方导航图标按钮左缘对齐；Tooltip 用第一个子元素矩形作为定位锚点 */}
            <span
              aria-hidden="true"
              data-sidebar-blank-anchor
              className={cn(
                'pointer-events-none block h-12 w-12 shrink-0',
                collapsed ? 'ml-2' : '-ml-0.5'
              )}
            />
          </Tooltip>
        </div>

        {/* 底部操作区：只剩设置入口，去掉展开/收起按钮与上方分隔线；shrink-0 保证窗口缩到最小时
            永远固定在底部，不会和主导航图标挤在一起 */}
        <div className="mt-3 shrink-0" data-sidebar-footer>
          <NavItem
            icon={Settings}
            label="设置"
            active={currentView === 'settings'}
            onClick={onToggleSettings}
            primaryColor={primaryColor}
            collapsed={collapsed}
            tooltipSide="top"
            onPrefetch={onPrefetchView ? () => onPrefetchView('settings') : undefined}
          />
        </div>
      </div>
    </div>
  )
})

export default Sidebar
