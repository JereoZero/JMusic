import { Heart, Music, EyeOff, Settings, History, Keyboard } from 'lucide-react'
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
}

interface NavItemProps {
  icon: React.ElementType
  label: string
  active: boolean
  onClick: () => void
  primaryColor: string
}

// M11 修复：memo 包裹 NavItem，仅当自身 props 变化时重渲染
// 避免 Sidebar 因 bgColor 变化（切歌）导致所有 NavItem 重渲染
const NAV_ITEM_CLASS =
  'group w-full flex items-center gap-3 pl-3 pr-3 py-2.5 rounded-lg transition-colors duration-150 select-none'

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
      className={cn(
        NAV_ITEM_CLASS,
        active ? 'font-semibold' : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
      )}
      style={
        active ? { backgroundColor: primaryColor, color: getOnPrimary(primaryColor) } : undefined
      }
      aria-label={label}
      aria-current={active ? 'page' : undefined}
    >
      <span
        className={cn(
          'flex items-center justify-center w-7 h-7',
          !active && 'text-zinc-500 group-hover:text-zinc-200'
        )}
      >
        <Icon size={19} strokeWidth={active ? 2.4 : 2} />
      </span>
      <span className="text-[14px] tracking-[-0.01em]">{label}</span>
    </button>
  )
})

const Sidebar = memo(function Sidebar({
  currentView,
  onViewChange,
  onToggleSettings,
  onShowShortcuts,
}: SidebarProps) {
  const primaryColor = useThemeStore((s) => THEMES[s.currentThemeId].primary)

  const navItems = useMemo(
    () => [
      { id: 'liked' as ViewType, icon: Heart, label: '我喜欢' },
      { id: 'history' as ViewType, icon: History, label: '播放历史' },
      { id: 'local' as ViewType, icon: Music, label: '本地音乐' },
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
    <div className="h-full flex flex-col p-3 w-48 bg-[var(--surface-1)] border-r border-[color:var(--hairline)] select-none">
      {/* Logo - 同时作为窗口拖动区域（macOS titleBarStyle=Overlay 时需要） */}
      <div className="flex items-center gap-3 px-2 py-5 mb-4" data-drag-region>
        <img src="/logo.png" alt="Jlocal" className="w-9 h-9 object-contain" draggable={false} />
        <div className="flex flex-col leading-tight">
          <span className="text-[16px] font-bold text-white tracking-[-0.02em]">Jlocal</span>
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
            className={cn(NAV_ITEM_CLASS, 'text-zinc-400 hover:text-white hover:bg-white/[0.05]')}
            aria-label="键盘快捷键"
            title="键盘快捷键 (⌘/)"
          >
            <span className="flex items-center justify-center w-7 h-7 text-zinc-500 group-hover:text-zinc-200 transition-colors">
              <Keyboard size={19} strokeWidth={2} />
            </span>
            <span className="text-[14px] tracking-[-0.01em]">快捷键</span>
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
