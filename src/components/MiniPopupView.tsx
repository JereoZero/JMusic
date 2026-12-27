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
import { invoke } from '@tauri-apps/api/core'
import { emitTo, listen, type UnlistenFn } from '@tauri-apps/api/event'
import api from '../api'
import { getLanguage } from '../stores/languageStore'
import { translateUiText } from '../i18n/translations'
import type { PlaylistSummary } from '../types'
import {
  MINI_POPUP_PLAYLIST_WIDTH,
  MINI_POPUP_READY_EVENT,
  MINI_POPUP_UPDATE_EVENT,
  MINI_POPUP_WIDTH,
  type MiniPopupAction,
  type MiniPopupPayload,
} from '../utils/miniPopupProtocol'
import {
  clampPopupPosition,
  computeMaxPanelHeight,
  computePanelHeight,
  computeWindowSize,
  resolveWorkAreaBounds,
} from '../utils/miniPopupFit'
import { MiniPopupMenuPanel } from './miniPopup/MiniPopupMenuPanel'
import { MiniPopupPlaylistPanel } from './miniPopup/MiniPopupPlaylistPanel'
import { EDGE, SHADOW_PAD } from './miniPopup/miniPopupStyles'
import { sendAction } from './miniPopup/sendAction'

/**
 * Windows mini 右键弹出窗口：
 * - 透明窗口里承载 16px 圆角浮层面板，配合外投影，视觉与主界面右键菜单一致；
 * - menu：复用主界面 SongContextMenu 的尺寸（208px）、圆角、行高、分隔线与图标规格；返回主界面使用放大符号；
 * - playlist：复用主界面 PlaylistPickerPopover / AddToPlaylistPanel 的 280px 面板、标题、行与底部操作；
 *   去掉内部固定高度滚动条，窗口按内容高度展开，右键后一次性展示所有歌单（超出屏幕时无滚动条滚轮兜底）。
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

  const contentRef = useRef<HTMLDivElement>(null)
  const shownRef = useRef(false)
  const lastFrameRef = useRef('')
  const lastSizeRef = useRef('')
  const lastPosRef = useRef('')
  const fitSeqRef = useRef(0)
  const dataLoadedRef = useRef(false)
  const lang = getLanguage()
  const t = (zh: string) => (lang === 'en' ? translateUiText(zh) : zh)
  const song = payload?.song ?? null

  // 常驻隐藏弹窗：用完只隐藏，不销毁窗口，避免下次右键重新冷启动 WebView2
  const hideSelf = useCallback(() => {
    shownRef.current = false
    lastFrameRef.current = ''
    fitSeqRef.current += 1
    void getCurrentWindow()
      .hide()
      .catch((err) => {
        console.error('[mini-popup] 隐藏弹窗失败:', err)
      })
  }, [])

  const sendAndHide = useCallback(
    (action: MiniPopupAction) => {
      void sendAction(action).then(() => hideSelf())
    },
    [hideSelf]
  )

  // 预取歌单与「我喜欢」数量；已有缓存时不重新显示加载态，避免点开「加入歌单…」闪一下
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
      lastFrameRef.current = ''
      fitSeqRef.current += 1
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
  }, [refreshData])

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

  // 按当前内容量尺寸并把窗口夹在屏幕工作区内；工作区由主窗口随 payload 一并传入，无需再发 IPC
  const fitWindow = useCallback(async () => {
    const el = contentRef.current
    if (!el || !payload) return
    const seq = ++fitSeqRef.current
    const panelWidth = mode === 'playlist' ? MINI_POPUP_PLAYLIST_WIDTH : MINI_POPUP_WIDTH

    const bounds = resolveWorkAreaBounds(payload.workArea)
    if (seq !== fitSeqRef.current) return
    const maxPanel = computeMaxPanelHeight(bounds, EDGE, SHADOW_PAD)
    const naturalHeight = Math.max(el.scrollHeight, el.offsetHeight) + 2
    const panelHeight = computePanelHeight(naturalHeight, maxPanel)
    setMaxPanelHeight((prev) => (prev !== null && Math.abs(prev - maxPanel) < 1 ? prev : maxPanel))

    const { winWidth, winHeight } = computeWindowSize(panelWidth, panelHeight, SHADOW_PAD)
    const anchorX = payload?.anchorX ?? 0
    const anchorY = payload?.anchorY ?? 0
    // 面板左上角对齐鼠标位置，透明边距只负责投影展示
    const { left, top } = clampPopupPosition(
      anchorX,
      anchorY,
      { winWidth, winHeight },
      bounds,
      EDGE,
      SHADOW_PAD
    )
    const roundedLeft = Math.round(left)
    const roundedTop = Math.round(top)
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
      // 尺寸变化后同步 DWM 圆角模糊区域（面板内模糊，透明投影边距不染色）
      if (lastSizeRef.current !== sizeKey) {
        await invoke('set_mini_popup_glass_region', {
          panelWidth,
          panelHeight,
          shadowPad: SHADOW_PAD,
          radius: 16,
        }).catch((err) => {
          console.error('[mini-popup] 更新圆角模糊区域失败:', err)
        })
        if (seq !== fitSeqRef.current) return
      }
      if (!shownRef.current) {
        shownRef.current = true
        await win.show()
        if (seq !== fitSeqRef.current) return
        await win.setFocus()
      }
      if (seq === fitSeqRef.current) {
        lastSizeRef.current = sizeKey
        lastPosRef.current = posKey
        lastFrameRef.current = key
      }
    } catch (err) {
      console.error('[mini-popup] 调整弹窗尺寸失败:', err)
    }
  }, [mode, payload])

  useLayoutEffect(() => {
    if (!payload) return
    void fitWindow()
    const el = contentRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      void fitWindow()
    })
    if (typeof observer.observe !== 'function') return
    observer.observe(el)
    return () => observer.disconnect()
  }, [payload, fitWindow])

  if (!payload) return null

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

  const panelWidth = mode === 'playlist' ? MINI_POPUP_PLAYLIST_WIDTH : MINI_POPUP_WIDTH
  const surfaceColor = payload.surfaceColor || '#17171b'
  const surfaceRaised = payload.surfaceRaised || '#1e1e23'
  const hairlineColor = payload.hairlineColor || 'rgba(255, 255, 255, 0.08)'

  return (
    <div
      className="mini-popup-frame"
      onMouseDown={(e) => {
        // 点到透明阴影边距时与点到桌面一致：关闭弹窗
        if (e.target === e.currentTarget) hideSelf()
      }}
      style={
        {
          width: panelWidth + SHADOW_PAD * 2,
          padding: SHADOW_PAD,
          '--primary-color': payload.primaryColor,
          '--surface-2': surfaceColor,
          '--surface-3': surfaceRaised,
          '--hairline': hairlineColor,
        } as CSSProperties
      }
    >
      <div
        ref={contentRef}
        className="mini-popup-panel mini-popup-scroll overflow-y-auto overscroll-contain rounded-[16px] bg-[var(--surface-2)] text-zinc-200 border border-[color:var(--hairline)] select-none animate-menu-in"
        style={{ width: panelWidth, maxHeight: maxPanelHeight ?? undefined }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {mode === 'menu' ? (
          <MiniPopupMenuPanel
            payload={payload}
            song={song}
            t={t}
            onAction={sendAndHide}
            onOpenPlaylist={startPlaylistMode}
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
    </div>
  )
}
