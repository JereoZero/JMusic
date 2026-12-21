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
  X,
} from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ViewType } from '../types'
import { APP_CONFIG } from '../config'
import { getOnPrimary } from '../config/themes'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { useUpdateStore } from '../stores/updateStore'
import { useUiStore } from '../stores/uiStore'
import { cn } from '../utils/cn'
import { isMacOS, MOD_KEY_LABEL } from '../utils/platform'
import Tooltip from './Tooltip'
import { usePlaylistStore } from '../stores/playlistStore'
import { useLibraryStore } from '../stores/libraryStore'
import { toast } from 'sonner'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { handleError } from '../utils/errorHandler'
import { endSongDrag, hasSongDrag, readSongDragPaths } from '../utils/songDrag'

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
          active ? 'bg-[var(--surface-0)]' : 'text-zinc-500 group-hover:text-zinc-200'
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
  const playlists = usePlaylistStore((s) => s.playlists)
  const rootRef = useRef<HTMLDivElement>(null)

  // 拖歌曲悬停「歌单」导航项：在侧栏右侧弹出歌单选择浮层
  const [playlistDropOpen, setPlaylistDropOpen] = useState(false)
  const [dropOverPlaylistNav, setDropOverPlaylistNav] = useState(false)
  const [dropHoverTarget, setDropHoverTarget] = useState<string | null>(null)
  const [pendingDropPaths, setPendingDropPaths] = useState<string[] | null>(null)

  const closePlaylistDrop = useCallback(() => {
    setPlaylistDropOpen(false)
    setDropOverPlaylistNav(false)
    setDropHoverTarget(null)
    setPendingDropPaths(null)
  }, [])

  useEscapeLayer(playlistDropOpen, closePlaylistDrop)

  const handlePlaylistNavDragOver = useCallback(
    (e: React.DragEvent) => {
      if (!hasSongDrag(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
      setDropOverPlaylistNav(true)
      if (!playlistDropOpen) {
        setPlaylistDropOpen(true)
        void usePlaylistStore.getState().fetchPlaylists()
      }
    },
    [playlistDropOpen]
  )

  const handlePlaylistNavDragLeave = useCallback((e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setDropOverPlaylistNav(false)
    }
  }, [])

  const handlePlaylistNavDrop = useCallback((e: React.DragEvent) => {
    if (!hasSongDrag(e)) return
    e.preventDefault()
    e.stopPropagation()
    const paths = readSongDragPaths(e)
    setDropOverPlaylistNav(false)
    if (paths.length === 0) return
    endSongDrag()
    setPendingDropPaths(paths)
    setPlaylistDropOpen(true)
    void usePlaylistStore.getState().fetchPlaylists()
  }, [])

  const addPathsToTarget = useCallback(
    async (
      target: { type: 'liked' } | { type: 'playlist'; id: string; name: string },
      paths: string[]
    ) => {
      if (paths.length === 0) return
      try {
        if (target.type === 'liked') {
          await useLibraryStore.getState().batchToggleLike(paths, true, { silent: true })
          toast.success(
            paths.length === 1
              ? '已添加到「我喜欢」'
              : `已将 ${paths.length} 首歌曲添加到「我喜欢」`
          )
        } else {
          const added = await usePlaylistStore.getState().addSongsToPlaylist(target.id, paths)
          if (added === 0) {
            toast('所选歌曲已在歌单中')
          } else {
            toast.success(`已将 ${added} 首歌曲添加到「${target.name}」`)
          }
        }
      } catch (error) {
        handleError(error, '添加歌曲到歌单')
      } finally {
        closePlaylistDrop()
      }
    },
    [closePlaylistDrop]
  )

  const handleOverlayDrop = useCallback(
    (
      e: React.DragEvent,
      target: { type: 'liked' } | { type: 'playlist'; id: string; name: string }
    ) => {
      if (!hasSongDrag(e)) return
      e.preventDefault()
      e.stopPropagation()
      const paths = readSongDragPaths(e)
      endSongDrag()
      void addPathsToTarget(target, paths)
    },
    [addPathsToTarget]
  )

  // 拖拽离开整个侧栏（包括右侧选择浮层）时收起浮层
  const handleRootDragLeave = useCallback(
    (e: React.DragEvent) => {
      if (!playlistDropOpen || pendingDropPaths) return
      const related = e.relatedTarget as Node | null
      if (related && e.currentTarget.contains(related)) return
      setDropOverPlaylistNav(false)
      setDropHoverTarget(null)
      setPlaylistDropOpen(false)
    },
    [playlistDropOpen, pendingDropPaths]
  )

  // 拖拽结束（取消 / 在别处松手）时收起尚未选择的浮层
  useEffect(() => {
    if (!playlistDropOpen) return
    const onDragEnd = () => {
      setDropOverPlaylistNav(false)
      setDropHoverTarget(null)
      if (!pendingDropPaths) setPlaylistDropOpen(false)
    }
    window.addEventListener('dragend', onDragEnd)
    return () => window.removeEventListener('dragend', onDragEnd)
  }, [playlistDropOpen, pendingDropPaths])

  // 点击侧栏外部关闭浮层
  useEffect(() => {
    if (!playlistDropOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current?.contains(e.target as Node)) return
      closePlaylistDrop()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [playlistDropOpen, closePlaylistDrop])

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
      ref={rootRef}
      onClick={handleRootClick}
      onContextMenu={handleContextMenu}
      onDragLeave={handleRootDragLeave}
      data-sidebar-collapsed={collapsed ? 'true' : 'false'}
      // 整个侧栏都是拖动区：导航按钮 / Logo 按钮会被 useDragRegion 自动排除，
      // 其余空白处按下即可拖窗口（原先只有 Logo 那一小块能拖）
      data-drag-region
      className={cn(
        'relative flex h-full flex-col border-r border-[color:var(--hairline)] bg-[var(--surface-1)] select-none transition-[width,padding,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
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
                className="h-12 w-12 flex-shrink-0 rounded-[14px] object-contain"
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
              className="h-12 w-12 flex-shrink-0 rounded-[14px] object-contain"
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
        {navItems.map((item) =>
          item.id === 'playlists' ? (
            <div
              key={item.id}
              className={cn(
                'rounded-full transition-shadow',
                dropOverPlaylistNav && 'ring-2 ring-white/40'
              )}
              onDragOver={handlePlaylistNavDragOver}
              onDragLeave={handlePlaylistNavDragLeave}
              onDrop={handlePlaylistNavDrop}
            >
              <NavItem
                icon={item.icon}
                label={item.label}
                active={currentView === item.id}
                onClick={navClickHandlers[item.id]}
                primaryColor={primaryColor}
                collapsed={collapsed}
                onPrefetch={onPrefetchView ? () => onPrefetchView(item.id) : undefined}
              />
            </div>
          ) : (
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
          )
        )}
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

      {/* 拖歌曲悬停「歌单」后弹出的目标选择浮层（挂在侧栏右侧） */}
      {playlistDropOpen && (
        <div
          role="menu"
          aria-label="选择要添加到的歌单"
          className="absolute left-full top-1/2 z-[80] ml-3 w-56 -translate-y-1/2 p-2 rounded-[18px] bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none"
          onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
        >
          <div className="flex items-center justify-between px-2 pb-1.5">
            <span className="text-[11px] text-zinc-500">
              {pendingDropPaths?.length
                ? `选择添加目标（${pendingDropPaths.length} 首）`
                : '拖到歌单上松手'}
            </span>
            <button
              type="button"
              onClick={closePlaylistDrop}
              aria-label="关闭歌单选择"
              className="p-0.5 rounded-full text-zinc-500 hover:text-white"
            >
              <X size={12} />
            </button>
          </div>
          <div className="max-h-72 overflow-y-auto space-y-1">
            <button
              type="button"
              onDragOver={(e) => {
                if (!hasSongDrag(e)) return
                e.preventDefault()
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
                setDropHoverTarget((prev) => (prev === 'liked' ? prev : 'liked'))
              }}
              onDragLeave={() => setDropHoverTarget((prev) => (prev === 'liked' ? null : prev))}
              onDrop={(e) => handleOverlayDrop(e, { type: 'liked' })}
              onClick={() => {
                if (pendingDropPaths?.length)
                  void addPathsToTarget({ type: 'liked' }, pendingDropPaths)
              }}
              className={cn(
                'm3-state w-full flex items-center gap-2.5 px-3 h-9 rounded-full text-[13px] text-left text-zinc-200 hover:text-white',
                dropHoverTarget === 'liked' && 'ring-1 ring-white/40 bg-white/[0.08]'
              )}
            >
              <Heart size={15} className="text-zinc-400 flex-shrink-0" />
              <span className="truncate">我喜欢</span>
            </button>
            {playlists.map((playlist) => {
              const targetKey = `playlist:${playlist.id}`
              const target = { type: 'playlist' as const, id: playlist.id, name: playlist.name }
              return (
                <button
                  key={playlist.id}
                  type="button"
                  onDragOver={(e) => {
                    if (!hasSongDrag(e)) return
                    e.preventDefault()
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
                    setDropHoverTarget((prev) => (prev === targetKey ? prev : targetKey))
                  }}
                  onDragLeave={() =>
                    setDropHoverTarget((prev) => (prev === targetKey ? null : prev))
                  }
                  onDrop={(e) => handleOverlayDrop(e, target)}
                  onClick={() => {
                    if (pendingDropPaths?.length) void addPathsToTarget(target, pendingDropPaths)
                  }}
                  className={cn(
                    'm3-state w-full flex items-center gap-2.5 px-3 h-9 rounded-full text-[13px] text-left text-zinc-200 hover:text-white',
                    dropHoverTarget === targetKey && 'ring-1 ring-white/40 bg-white/[0.08]'
                  )}
                >
                  <ListMusic size={15} className="text-zinc-400 flex-shrink-0" />
                  <span className="truncate">{playlist.name}</span>
                </button>
              )
            })}
            {playlists.length === 0 && (
              <p className="px-3 py-2 text-[11px] text-zinc-600">还没有歌单</p>
            )}
          </div>
        </div>
      )}

      {/* 底部操作区 */}
      <div className="mt-3 space-y-1 border-t border-[color:var(--hairline)] pt-3">
        <Tooltip
          label={collapsed ? '展开侧栏' : '收起侧栏'}
          align="left"
          className={collapsed ? 'w-full justify-center' : 'w-full'}
        >
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            className={cn(
              NAV_ITEM_BASE,
              collapsed ? 'mx-auto h-11 w-11 justify-center p-0' : 'w-full gap-3 py-2 pl-2 pr-4',
              'text-zinc-400 hover:text-white'
            )}
            aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
            aria-pressed={collapsed}
          >
            <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors group-hover:text-zinc-200">
              {collapsed ? (
                <PanelLeftOpen size={18} strokeWidth={2} />
              ) : (
                <PanelLeftClose size={18} strokeWidth={2} />
              )}
            </span>
            <span
              aria-hidden={collapsed || undefined}
              className={cn(
                'overflow-hidden whitespace-nowrap text-left transition-[max-width,opacity] duration-200 ease-out',
                collapsed ? 'max-w-0 opacity-0' : 'max-w-[140px] opacity-100'
              )}
            >
              收起侧栏
            </span>
          </button>
        </Tooltip>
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
