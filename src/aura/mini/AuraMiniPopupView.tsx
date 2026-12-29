import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import api from '../../api'
import { getLanguage } from '../../stores/languageStore'
import { translateUiText } from '../../i18n/translations'
import type { PlaylistSummary } from '../../types'
import { MINI_POPUP_WIDTH } from '../../utils/miniPopupProtocol'
import { useMiniPopupHost } from '../../hooks/useMiniPopupHost'
import { SHADOW_PAD } from '../../components/miniPopup/miniPopupStyles'
import { AuraMiniMenuPanel } from './AuraMiniMenuPanel'
import { AuraMiniSubmenuPanel } from './AuraMiniSubmenuPanel'
import {
  AURA_MINI_POPUP_SETTINGS_SUBMENU_WIDTH,
  AURA_MINI_POPUP_SUBMENU_PADDING,
  AURA_MINI_POPUP_SUBMENU_WIDTH,
  type AuraMiniPopupAction,
  type AuraMiniPopupPayload,
  type AuraMiniPopupSubmenuKind,
} from './popupProtocol'

/** 二级菜单收起延迟：给指针从主菜单移入二级面板留出缓冲，避免斜向移动时闪关 */
const SUBMENU_CLOSE_DELAY_MS = 140

/**
 * Aura Windows Mini 右键弹窗：
 * 主菜单 + 切换歌单 / 加入歌单 / 设置 二级子菜单；二级贴边展开、首行对齐父项，
 * 空间不足时翻转/夹回工作区，主面板保持原位。渲染与协议全部归 Aura 所有。
 */
export default function AuraMiniPopupView() {
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [activeSubmenu, setActiveSubmenu] = useState<AuraMiniPopupSubmenuKind | null>(null)
  const [submenuAnchorTop, setSubmenuAnchorTop] = useState(0)
  const submenuCloseTimerRef = useRef<number | null>(null)
  const dataLoadedRef = useRef(false)
  const lang = getLanguage()
  const t = (zh: string) => (lang === 'en' ? translateUiText(zh) : zh)

  const clearSubmenuDismissTimer = useCallback(() => {
    if (submenuCloseTimerRef.current !== null) {
      window.clearTimeout(submenuCloseTimerRef.current)
      submenuCloseTimerRef.current = null
    }
  }, [])

  // 预取歌单；已有缓存时不重新显示加载态，避免点开二级菜单闪一下
  const refreshData = useCallback(() => {
    if (!dataLoadedRef.current) setLoading(true)
    setLoadError(false)
    void api
      .getPlaylists()
      .then((nextPlaylists) => {
        dataLoadedRef.current = true
        setPlaylists(nextPlaylists)
      })
      .catch((err) => {
        console.error('[aura-popup] 加载歌单失败:', err)
        if (!dataLoadedRef.current) setLoadError(true)
      })
      .finally(() => {
        setLoading(false)
      })
  }, [])

  const resetSubmenu = useCallback(() => {
    clearSubmenuDismissTimer()
    setActiveSubmenu(null)
    setSubmenuAnchorTop(0)
  }, [clearSubmenuDismissTimer])

  const {
    payload,
    panelLayout,
    maxPanelHeight,
    mainPanelRef,
    submenuPanelRef,
    hideSelf,
    sendAndHide,
    fitWindow,
  } = useMiniPopupHost<AuraMiniPopupPayload, AuraMiniPopupAction>({
    refreshData,
    onUpdate: resetSubmenu,
    onHide: resetSubmenu,
  })

  useEffect(() => clearSubmenuDismissTimer, [clearSubmenuDismissTimer])

  const submenuWidth =
    activeSubmenu === 'settings'
      ? AURA_MINI_POPUP_SETTINGS_SUBMENU_WIDTH
      : AURA_MINI_POPUP_SUBMENU_WIDTH

  useLayoutEffect(() => {
    if (!payload) return
    void fitWindow({
      mainWidth: MINI_POPUP_WIDTH,
      submenu: activeSubmenu ? { width: submenuWidth, anchorTop: submenuAnchorTop } : null,
    })
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(
            () =>
              void fitWindow({
                mainWidth: MINI_POPUP_WIDTH,
                submenu: activeSubmenu
                  ? { width: submenuWidth, anchorTop: submenuAnchorTop }
                  : null,
              })
          )
        : null
    if (observer && typeof observer.observe === 'function') {
      if (mainPanelRef.current) observer.observe(mainPanelRef.current)
      if (submenuPanelRef.current) observer.observe(submenuPanelRef.current)
    }
    return () => observer?.disconnect()
  }, [
    payload,
    activeSubmenu,
    submenuAnchorTop,
    submenuWidth,
    fitWindow,
    playlists,
    loading,
    loadError,
    mainPanelRef,
    submenuPanelRef,
  ])

  if (!payload) return null

  const song = payload.song
  const handleSubmenuIntent = (kind: AuraMiniPopupSubmenuKind, trigger: HTMLElement) => {
    clearSubmenuDismissTimer()
    const mainEl = mainPanelRef.current
    if (!mainEl) return
    const mainRect = mainEl.getBoundingClientRect()
    const rowRect = trigger.getBoundingClientRect()
    // 二级面板自身有 6px 内边距；让面板顶边落在父项上方 6px，首行即与父项对齐
    const anchorTop = rowRect.top - mainRect.top - AURA_MINI_POPUP_SUBMENU_PADDING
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

  const panelWidth = MINI_POPUP_WIDTH
  const frameWidth = panelLayout?.windowWidth ?? panelWidth + SHADOW_PAD * 2
  const frameHeight = panelLayout?.windowHeight ?? 0
  const mainLeft = panelLayout?.mainLeft ?? SHADOW_PAD
  const mainTop = panelLayout?.mainTop ?? SHADOW_PAD
  const surfaceColor = payload.surfaceColor || '#17171b'
  const surfaceRaised = payload.surfaceRaised || '#1e1e23'
  const hairlineColor = payload.hairlineColor || 'rgba(255, 255, 255, 0.08)'
  const submenuLeft = panelLayout?.submenu?.left ?? mainLeft + panelWidth - 2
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
        <AuraMiniMenuPanel
          payload={payload}
          song={song}
          t={t}
          onAction={sendAndHide}
          activeSubmenu={activeSubmenu}
          onSubmenuIntent={handleSubmenuIntent}
          onSubmenuDismiss={scheduleSubmenuDismiss}
        />
      </div>

      {activeSubmenu && (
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
          <AuraMiniSubmenuPanel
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
