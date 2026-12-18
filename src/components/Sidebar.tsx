import { Heart, Music, EyeOff, Settings, History, Keyboard, Disc3, ListMusic } from 'lucide-react'
import { memo, useMemo } from 'react'
import type { ViewType } from '../types'
import { APP_CONFIG } from '../config'
import { THEMES, getOnPrimary } from '../config/themes'
import { useThemeStore } from '../stores/themeStore'
import { cn } from '../utils/cn'

interface SidebarProps {
  currentView: ViewType
  onViewChange: (view: ViewType) => void
  onToggleSettings: () => void
  onShowShortcuts?: () => void
  /** 随专辑变化的底色（比内容区略暗）；不传则用默认表面色 */
  backgroundColor?: string
}

interface NavItemProps {
  icon: React.ElementType
  label: string
  active: boolean
  onClick: () => void
  primaryColor: string
}

// M3 Expressive 导航：胶囊形交互态 + 选中项整块主题色（含柔和投影），
// hover/focus/pressed 统一走 .m3-state 状态层叠加
const NAV_ITEM_CLASS =
  'm3-state group w-full flex items-center gap-3 pl-2 pr-4 py-2 rounded-full text-[14px] tracking-[-0.01em] select-none'

const NavItem = memo(function NavItem({
  icon: Icon,
  label,
  active,
  onClick,
  primaryColor,
}: NavItemProps) {
  return (
    <button
      onClick={onClick}
      className={cn(NAV_ITEM_CLASS, active ? 'font-semibold' : 'text-zinc-400 hover:text-white')}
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
          'flex items-center justify-center w-8 h-8 rounded-full transition-colors duration-200',
          active ? 'bg-black/10' : 'text-zinc-500 group-hover:text-zinc-200'
        )}
      >
        <Icon size={18} strokeWidth={active ? 2.4 : 2} />
      </span>
      <span>{label}</span>
    </button>
  )
})

const Sidebar = memo(function Sidebar({
  currentView,
  onViewChange,
  onToggleSettings,
  onShowShortcuts,
  backgroundColor,
}: SidebarProps) {
  const primaryColor = useThemeStore((s) => THEMES[s.currentThemeId].primary)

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

  return (
    <div
      className="h-full flex flex-col p-3 w-48 bg-[var(--surface-1)] border-r border-[color:var(--hairline)] select-none transition-colors duration-300"
      style={backgroundColor ? { backgroundColor } : undefined}
    >
      {/* Logo - 同时作为窗口拖动区域（macOS titleBarStyle=Overlay 时需要） */}
      <div className="flex items-center gap-3 px-2 py-5 mb-4" data-drag-region>
        <img
          src="/logo.png"
          alt="Jlocal"
          className="w-10 h-10 object-contain rounded-[12px]"
          draggable={false}
        />
        <div className="flex flex-col leading-tight">
          <span className="text-[17px] font-bold text-white tracking-[-0.02em]">Jlocal</span>
          <span className="eyebrow mt-0.5">{APP_CONFIG.version}</span>
        </div>
      </div>

      {/* 主导航 */}
      <nav className="space-y-1 mb-auto">
        {navItems.map((item) => (
          <NavItem
            key={item.id}
            icon={item.icon}
            label={item.label}
            active={currentView === item.id}
            onClick={navClickHandlers[item.id]}
            primaryColor={primaryColor}
          />
        ))}
      </nav>

      {/* 底部操作区 */}
      <div className="pt-3 mt-3 space-y-1 border-t border-[color:var(--hairline)]">
        {onShowShortcuts && (
          <button
            onClick={onShowShortcuts}
            className={cn(NAV_ITEM_CLASS, 'text-zinc-400 hover:text-white')}
            aria-label="键盘快捷键"
            title="键盘快捷键 (⌘/)"
          >
            <span className="flex items-center justify-center w-8 h-8 rounded-full text-zinc-500 group-hover:text-zinc-200 transition-colors">
              <Keyboard size={18} strokeWidth={2} />
            </span>
            <span>快捷键</span>
          </button>
        )}
        <NavItem
          icon={Settings}
          label="设置"
          active={currentView === 'settings'}
          onClick={onToggleSettings}
          primaryColor={primaryColor}
        />
      </div>
    </div>
  )
})

export default Sidebar
