import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react'
import { isImeComposing } from '../utils/keyboard'
import { getCurrentWindow, LogicalPosition, LogicalSize } from '@tauri-apps/api/window'
import { emitTo, listen, type UnlistenFn } from '@tauri-apps/api/event'
import api from '../api'
import { getLanguage } from '../stores/languageStore'
import { translateUiText } from '../i18n/translations'
import type { PlaylistSummary } from '../types'
import {
  MINI_POPUP_PLAYLIST_WIDTH,
  MINI_POPUP_READY_EVENT,
  MINI_POPUP_SETTINGS_SUBMENU_WIDTH,
  MINI_POPUP_SUBMENU_OVERLAP,
  MINI_POPUP_SUBMENU_PADDING,
  MINI_POPUP_SUBMENU_WIDTH,
  MINI_POPUP_UPDATE_EVENT,
  MINI_POPUP_WIDTH,
  type MiniPopupAction,
  type MiniPopupPayload,
} from '../utils/miniPopupProtocol'
import {
  computeMaxPanelHeight,
  computeMiniPopupLayout,
  computePanelHeight,
  resolveWorkAreaBounds,
  type MiniPopupLayout,
} from '../utils/miniPopupFit'
import { MiniPopupMenuPanel } from './miniPopup/MiniPopupMenuPanel'
import { MiniPopupPlaylistPanel } from './miniPopup/MiniPopupPlaylistPanel'
import {
  MiniPopupAuraSubmenuPanel,
  type MiniPopupAuraSubmenuKind,
} from './miniPopup/MiniPopupAuraSubmenuPanel'
import { EDGE, SHADOW_PAD } from './miniPopup/miniPopupStyles'
import { sendAction } from './miniPopup/sendAction'

/** 二级菜单收起延迟：给指针从主菜单移入二级面板留出缓冲，避免斜向移动时闪关 */
const SUBMENU_CLOSE_DELAY_MS = 140

/**
 * Windows mini 右键弹出窗口：
 * - 透明窗口里承载 16px 圆角浮层面板，配合外投影，视觉与主界面右键菜单一致；
 * - menu：复用主界面 SongContextMenu 的尺寸（208px）、圆角、行高、分隔线与图标规格；
 * - 标准版「加入歌单…」仍切换为 280px 歌单选择面板；
 * - Aura compact 的「切换歌单 / 加入歌单 / 设置」使用同款圆角面板向右贴边展开二级菜单，
 *   二级首行与父项对齐，空间不足时翻转/夹回工作区，主面板保持原位不动。
 */
export default function MiniPopupView() {
  const [payload, setPayload] = useState<MiniPopupPayload | null>(null)
  const [mode, setMode] = useState<'menu' | 'playlist'>('menu')
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([])
  const [likedCount, setLikedCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)
  const [maxPanelHeight, setMaxPanelHeight] = useState<number | null>(null)
  const [activeSubmenu, setActiveSubmenu] = useState<MiniPopupAuraSubmenuKind | null>(null)
  const [submenuAnchorTop, setSubmenuAnchorTop] = useState(0)
  const [panelLayout, setPanelLayout] = useState<MiniPopupLayout | null>(null)

  const mainPanelRef = useRef<HTMLDivElement>(null)
  const submenuPanelRef = useRef<HTMLDivElement>(null)
  const submenuCloseTimerRef = useRef<number | null>(null)
  const shownRef = useRef(false)
  const pendingShowRef = useRef(false)
  const lastFrameRef = useRef('')
  const lastSizeRef = useRef('')
  const lastPosRef = useRef('')
  const fitSeqRef = useRef(0)
  const dataLoadedRef = useRef(false)
  const lang = getLanguage()
  const t = (zh: string) => (lang === 'en' ? translateUiText(zh) : zh)
  const song = payload?.song ?? null

  const clearSubmenuDismissTimer = useCallback(() => {
    if (submenuCloseTimerRef.current !== null) {
      window.clearTimeout(submenuCloseTimerRef.current)
      submenuCloseTimerRef.current = null
    }
  }, [])

  // 常驻隐藏弹窗：用完只隐藏，不销毁窗口，避免下次右键重新冷启动 WebView2
  const hideSelf = useCallback(() => {
    shownRef.current = false
    pendingShowRef.current = false
    lastFrameRef.current = ''
    fitSeqRef.current += 1
    clearSubmenuDismissTimer()
    setActiveSubmenu(null)
    setSubmenuAnchorTop(0)
    void getCurrentWindow()
      .hide()
      .catch((err) => {
        console.error('[mini-popup] 隐藏弹窗失败:', err)
      })
  }, [clearSubmenuDismissTimer])

  const sendAndHide = useCallback(
    (action: MiniPopupAction) => {
      void sendAction(action).then(() => hideSelf())
    },
    [hideSelf]
  )

  // 预取歌单与「我喜欢」数量；已有缓存时不重新显示加载态，避免点开二级菜单闪一下
  const refreshData = useCallback(() => {
    if (!dataLoadedRef.current) setLoading(true)
    setLoadError(false)
    void Promise.all([api.getPlaylists(), api.getLikedPaths()])
      .then(([nextPlaylists, likedPaths]) => {
        dataLoadedRef.current = true
        setPlaylists(nextPlaylists)
        setLikedCount(likedPaths.length)
      })
      .catch((err) => {
        console.error('[mini-popup] 加载歌单失败:', err)
        if (!dataLoadedRef.current) setLoadError(true)
      })
      .finally(() => {
        setLoading(false)
      })
  }, [])

  // 预创建时就开始预取；建立监听后向主窗口握手，之后每次右键由更新事件驱动显示
  useEffect(() => {
    let canceled = false
    let unlisten: UnlistenFn | null = null
    void refreshData()
    void listen<MiniPopupPayload>(MINI_POPUP_UPDATE_EVENT, (event) => {
      const next = event.payload
      shownRef.current = false
      pendingShowRef.current = true
      lastFrameRef.current = ''
      fitSeqRef.current += 1
      clearSubmenuDismissTimer()
      setActiveSubmenu(null)
      setSubmenuAnchorTop(0)
      setMode('menu')
      setCreating(false)
      setNewName('')
      setBusy(false)
      setMaxPanelHeight(null)
      setPayload(next)
      refreshData()
    })
      .then((fn) => {
        if (canceled) {
          fn()
          return
        }
        unlisten = fn
        return emitTo('main', MINI_POPUP_READY_EVENT)
      })
      .catch((err) => {
        console.error('[mini-popup] 初始化常驻弹窗失败:', err)
      })
    return () => {
      canceled = true
      unlisten?.()
    }
  }, [clearSubmenuDismissTimer, refreshData])

  // 卸载时清理二级菜单收起定时器
  useEffect(() => clearSubmenuDismissTimer, [clearSubmenuDismissTimer])

  // 读取主窗口传入的强调色，让菜单与主界面右键菜单同源
  useEffect(() => {
    if (!payload) return
    document.documentElement.style.setProperty('--primary-color', payload.primaryColor)
  }, [payload])

  // 失焦 / Esc 关闭：只隐藏常驻窗口，不销毁，下次右键直接复用
  useEffect(() => {
    let armed = false
    const armTimer = setTimeout(() => {
      armed = true
    }, 150)
    const onBlur = () => {
      if (armed) hideSelf()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return
      if (event.key === 'Escape') hideSelf()
    }
    window.addEventListener('blur', onBlur)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      clearTimeout(armTimer)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [hideSelf])

  // 按当前内容量尺寸并把主/二级面板一起包进透明窗口；主面板屏幕位置在展开二级菜单时保持不变
  const fitWindow = useCallback(async () => {
    const mainEl = mainPanelRef.current
    if (!mainEl || !payload) return
    // 已被隐藏（点击动作 / 失焦 / Esc）时，后续由数据刷新或子菜单收起触发的布局重算只忽略，
    // 绝不把常驻隐藏窗口重新 show 出来；只有主窗口发来新的右键更新事件才重新允许显示。
    if (!pendingShowRef.current && !shownRef.current) return
    const seq = ++fitSeqRef.current
    const compact = payload.variant === 'compact'
    const activeKind = compact ? activeSubmenu : null
    const panelWidth = compact
      ? MINI_POPUP_WIDTH
      : mode === 'playlist'
        ? MINI_POPUP_PLAYLIST_WIDTH
        : MINI_POPUP_WIDTH
    const submenuEl = activeKind ? submenuPanelRef.current : null
    const submenuWidth =
      activeKind === 'settings' ? MINI_POPUP_SETTINGS_SUBMENU_WIDTH : MINI_POPUP_SUBMENU_WIDTH

    const bounds = resolveWorkAreaBounds(payload.workArea)
    if (seq !== fitSeqRef.current) return
    const maxPanel = computeMaxPanelHeight(bounds, EDGE, SHADOW_PAD)
    setMaxPanelHeight((prev) => (prev !== null && Math.abs(prev - maxPanel) < 1 ? prev : maxPanel))

    const mainNaturalHeight = Math.max(mainEl.scrollHeight, mainEl.offsetHeight) + 2
    const mainHeight = computePanelHeight(mainNaturalHeight, maxPanel)
    const submenu =
      activeKind && submenuEl
        ? {
            width: submenuWidth,
            height: computePanelHeight(
              Math.max(submenuEl.scrollHeight, submenuEl.offsetHeight) + 2,
              maxPanel
            ),
            anchorTop: submenuAnchorTop,
          }
        : null

    const layout = computeMiniPopupLayout({
      anchorX: payload.anchorX ?? 0,
      anchorY: payload.anchorY ?? 0,
      mainWidth: panelWidth,
      mainHeight,
      submenu,
      bounds,
      edge: EDGE,
      shadowPad: SHADOW_PAD,
      overlap: MINI_POPUP_SUBMENU_OVERLAP,
    })
    setPanelLayout((prev) => {
      if (
        prev &&
        prev.windowWidth === layout.windowWidth &&
        prev.windowHeight === layout.windowHeight &&
        prev.windowLeft === layout.windowLeft &&
        prev.windowTop === layout.windowTop &&
        prev.mainLeft === layout.mainLeft &&
        prev.mainTop === layout.mainTop &&
        prev.submenu?.left === layout.submenu?.left &&
        prev.submenu?.top === layout.submenu?.top
      ) {
        return prev
      }
      return layout
    })

    const { windowWidth: winWidth, windowHeight: winHeight, windowLeft, windowTop } = layout
    const roundedLeft = Math.round(windowLeft)
    const roundedTop = Math.round(windowTop)
    const key = `${winWidth}:${winHeight}:${roundedLeft}:${roundedTop}`
    if (lastFrameRef.current === key && shownRef.current) return
    if (seq !== fitSeqRef.current) return

    try {
      const win = getCurrentWindow()
      const sizeKey = `${winWidth}:${winHeight}`
      const posKey = `${roundedLeft}:${roundedTop}`
      const layoutOps: Promise<unknown>[] = []
      if (lastSizeRef.current !== sizeKey) {
        layoutOps.push(win.setSize(new LogicalSize(winWidth, winHeight)))
      }
      if (lastPosRef.current !== posKey) {
        layoutOps.push(win.setPosition(new LogicalPosition(roundedLeft, roundedTop)))
      }
      if (layoutOps.length > 0) await Promise.all(layoutOps)
      if (seq !== fitSeqRef.current) return
      if (!shownRef.current) {
        pendingShowRef.current = false
        await win.show()
        if (seq !== fitSeqRef.current) return
        shownRef.current = true
        await win.setFocus()
        if (seq !== fitSeqRef.current) return
      }
      if (seq === fitSeqRef.current) {
        lastSizeRef.current = sizeKey
        lastPosRef.current = posKey
        lastFrameRef.current = key
      }
    } catch (err) {
      console.error('[mini-popup] 调整弹窗尺寸失败:', err)
    }
  }, [activeSubmenu, mode, payload, submenuAnchorTop])

  useLayoutEffect(() => {
    if (!payload) return
    void fitWindow()
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => void fitWindow()) : null
    if (observer && typeof observer.observe === 'function') {
      if (mainPanelRef.current) observer.observe(mainPanelRef.current)
      if (submenuPanelRef.current) observer.observe(submenuPanelRef.current)
    }
    return () => observer?.disconnect()
  }, [payload, activeSubmenu, mode, fitWindow, playlists, loading, loadError])

  if (!payload) return null

  const compact = payload.variant === 'compact'
  const startPlaylistMode = () => {
    setCreating(false)
    setNewName('')
    setMode('playlist')
  }

  const handleCreateAndAdd = (event: FormEvent) => {
    event.preventDefault()
    const name = newName.trim()
    if (!name || busy || !song) return
    setBusy(true)
    sendAndHide({ type: 'create-playlist-and-add', path: song.path, name })
  }

  const handleAddLiked = () => {
    if (!song) return
    setBusy(true)
    sendAndHide({ type: 'add-liked', path: song.path })
  }

  const handleAddToPlaylist = (playlist: PlaylistSummary) => {
    if (!song) return
    setBusy(true)
    sendAndHide({
      type: 'add-to-playlist',
      path: song.path,
      playlistId: playlist.id,
      playlistName: playlist.name,
    })
  }

  const handleSubmenuIntent = (kind: MiniPopupAuraSubmenuKind, trigger: HTMLElement) => {
    clearSubmenuDismissTimer()
    const mainEl = mainPanelRef.current
    if (!mainEl) return
    const mainRect = mainEl.getBoundingClientRect()
    const rowRect = trigger.getBoundingClientRect()
    // 二级面板自身有 6px 内边距；让面板顶边落在父项上方 6px，首行即与父项对齐
    const anchorTop = rowRect.top - mainRect.top - MINI_POPUP_SUBMENU_PADDING
    setSubmenuAnchorTop(anchorTop)
    setActiveSubmenu(kind)
  }

  const scheduleSubmenuDismiss = () => {
    clearSubmenuDismissTimer()
    submenuCloseTimerRef.current = window.setTimeout(() => {
      submenuCloseTimerRef.current = null
      setActiveSubmenu(null)
      setSubmenuAnchorTop(0)
    }, SUBMENU_CLOSE_DELAY_MS)
  }

  const cancelSubmenuDismiss = () => {
    clearSubmenuDismissTimer()
  }

  const panelWidth = compact
    ? MINI_POPUP_WIDTH
    : mode === 'playlist'
      ? MINI_POPUP_PLAYLIST_WIDTH
      : MINI_POPUP_WIDTH
  const submenuWidth =
    activeSubmenu === 'settings' ? MINI_POPUP_SETTINGS_SUBMENU_WIDTH : MINI_POPUP_SUBMENU_WIDTH
  const frameWidth = panelLayout?.windowWidth ?? panelWidth + SHADOW_PAD * 2
  const frameHeight = panelLayout?.windowHeight ?? 0
  const mainLeft = panelLayout?.mainLeft ?? SHADOW_PAD
  const mainTop = panelLayout?.mainTop ?? SHADOW_PAD
  const surfaceColor = payload.surfaceColor || '#17171b'
  const surfaceRaised = payload.surfaceRaised || '#1e1e23'
  const hairlineColor = payload.hairlineColor || 'rgba(255, 255, 255, 0.08)'
  const showSubmenu = compact && Boolean(activeSubmenu)
  const submenuLeft =
    panelLayout?.submenu?.left ?? mainLeft + panelWidth - MINI_POPUP_SUBMENU_OVERLAP
  const submenuTop = panelLayout?.submenu?.top ?? mainTop + submenuAnchorTop

  return (
    <div
      className="mini-popup-frame"
      onMouseDown={(e) => {
        // 点到透明阴影边距时与点到桌面一致：关闭弹窗
        if (e.target === e.currentTarget) hideSelf()
      }}
      style={
        {
          width: frameWidth,
          height: frameHeight,
          '--primary-color': payload.primaryColor,
          '--surface-2': surfaceColor,
          '--surface-3': surfaceRaised,
          '--hairline': hairlineColor,
        } as CSSProperties
      }
    >
      <div
        ref={mainPanelRef}
        className="mini-popup-panel mini-popup-scroll overflow-y-auto overscroll-contain rounded-[16px] bg-[var(--surface-2)] text-zinc-200 border border-[color:var(--hairline)] select-none animate-menu-in absolute"
        style={{
          left: mainLeft,
          top: mainTop,
          width: panelWidth,
          maxHeight: maxPanelHeight ?? undefined,
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {mode === 'menu' ? (
          <MiniPopupMenuPanel
            payload={payload}
            song={song}
            t={t}
            onAction={sendAndHide}
            onOpenPlaylist={startPlaylistMode}
            activeSubmenu={compact ? activeSubmenu : null}
            onSubmenuIntent={compact ? handleSubmenuIntent : undefined}
            onSubmenuDismiss={compact ? scheduleSubmenuDismiss : undefined}
          />
        ) : (
          <MiniPopupPlaylistPanel
            payload={payload}
            song={song}
            playlists={playlists}
            likedCount={likedCount}
            loading={loading}
            loadError={loadError}
            creating={creating}
            newName={newName}
            busy={busy}
            t={t}
            onClose={hideSelf}
            onSubmitCreate={handleCreateAndAdd}
            onNewNameChange={setNewName}
            onBackToCreateList={() => {
              setCreating(false)
              setNewName('')
            }}
            onEnterCreate={() => setCreating(true)}
            onAddLiked={handleAddLiked}
            onAddToPlaylist={handleAddToPlaylist}
          />
        )}
      </div>

      {showSubmenu && activeSubmenu && (
        <div
          ref={submenuPanelRef}
          className="mini-popup-panel mini-popup-scroll overflow-y-auto overscroll-contain rounded-[16px] bg-[var(--surface-2)] text-zinc-200 border border-[color:var(--hairline)] select-none animate-menu-in absolute"
          style={{
            left: submenuLeft,
            top: submenuTop,
            width: submenuWidth,
            maxHeight: maxPanelHeight ?? undefined,
          }}
          onMouseEnter={cancelSubmenuDismiss}
          onMouseLeave={scheduleSubmenuDismiss}
          onContextMenu={(e) => e.preventDefault()}
        >
          <MiniPopupAuraSubmenuPanel
            kind={activeSubmenu}
            payload={payload}
            song={song}
            playlists={playlists}
            loading={loading}
            loadError={loadError}
            t={t}
            onAction={sendAndHide}
          />
        </div>
      )}
    </div>
  )
}
