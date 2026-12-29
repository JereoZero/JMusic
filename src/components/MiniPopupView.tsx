import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react'
import api from '../api'
import { getLanguage } from '../stores/languageStore'
import { translateUiText } from '../i18n/translations'
import type { PlaylistSummary } from '../types'
import {
  MINI_POPUP_PLAYLIST_WIDTH,
  MINI_POPUP_WIDTH,
  type MiniPopupAction,
  type MiniPopupPayload,
} from '../utils/miniPopupProtocol'
import { useMiniPopupHost } from '../hooks/useMiniPopupHost'
import { SHADOW_PAD } from './miniPopup/miniPopupStyles'
import { MiniPopupMenuPanel } from './miniPopup/MiniPopupMenuPanel'
import { MiniPopupPlaylistPanel } from './miniPopup/MiniPopupPlaylistPanel'

/**
 * Windows mini 右键弹出窗口（标准版 / Pro）：
 * - 透明窗口里承载 16px 圆角浮层面板，配合外投影，视觉与主界面右键菜单一致；
 * - menu：复用主界面 SongContextMenu 的尺寸（208px）、圆角、行高、分隔线与图标规格；
 * - 「加入歌单…」切换为 280px 歌单选择面板；
 * - 常驻隐藏窗口的创建、握手、尺寸与定位全部由版次无关的 useMiniPopupHost 负责。
 */
export default function MiniPopupView() {
  const [mode, setMode] = useState<'menu' | 'playlist'>('menu')
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([])
  const [likedCount, setLikedCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)
  const dataLoadedRef = useRef(false)
  const lang = getLanguage()
  const t = (zh: string) => (lang === 'en' ? translateUiText(zh) : zh)

  // 预取歌单与「我喜欢」数量；已有缓存时不重新显示加载态，避免点开二级面板闪一下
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

  const resetForNewPayload = useCallback(() => {
    setMode('menu')
    setCreating(false)
    setNewName('')
    setBusy(false)
  }, [])

  const { payload, panelLayout, maxPanelHeight, mainPanelRef, hideSelf, sendAndHide, fitWindow } =
    useMiniPopupHost<MiniPopupPayload, MiniPopupAction>({
      refreshData,
      onUpdate: resetForNewPayload,
      onHide: resetForNewPayload,
    })

  const panelWidth = mode === 'playlist' ? MINI_POPUP_PLAYLIST_WIDTH : MINI_POPUP_WIDTH

  useLayoutEffect(() => {
    if (!payload) return
    const fit = () => void fitWindow({ mainWidth: panelWidth })
    fit()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null
    if (observer && typeof observer.observe === 'function' && mainPanelRef.current) {
      observer.observe(mainPanelRef.current)
    }
    return () => observer?.disconnect()
  }, [payload, mode, panelWidth, fitWindow, mainPanelRef, playlists, loading, loadError])

  if (!payload) return null

  const song = payload.song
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

  const frameWidth = panelLayout?.windowWidth ?? panelWidth + SHADOW_PAD * 2
  const frameHeight = panelLayout?.windowHeight ?? 0
  const mainLeft = panelLayout?.mainLeft ?? SHADOW_PAD
  const mainTop = panelLayout?.mainTop ?? SHADOW_PAD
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
