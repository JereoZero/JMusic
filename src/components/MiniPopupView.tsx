import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react'
import { getCurrentWindow, LogicalPosition, LogicalSize } from '@tauri-apps/api/window'
import { emitTo, listen, type UnlistenFn } from '@tauri-apps/api/event'
import { FolderOpen, Heart, ListMusic, Maximize2, MicVocal, Minus, Plus, X } from 'lucide-react'
import api from '../api'
import { useSongCover } from '../hooks/useSongCover'
import { getLanguage } from '../stores/languageStore'
import { translateUiText } from '../i18n/translations'
import { getOnPrimary } from '../config/themes'
import type { PlaylistSummary } from '../types'
import {
  MINI_POPUP_ACTION_EVENT,
  MINI_POPUP_PLAYLIST_WIDTH,
  MINI_POPUP_READY_EVENT,
  MINI_POPUP_SHADOW_PAD,
  MINI_POPUP_UPDATE_EVENT,
  MINI_POPUP_WIDTH,
  type MiniPopupAction,
  type MiniPopupPayload,
} from '../utils/miniPopupProtocol'

const EDGE = 8
const SHADOW_PAD = MINI_POPUP_SHADOW_PAD

/** 与主界面 SongContextMenu 完全一致的菜单项样式 */
const MENU_ITEM_CLASS =
  'm3-state gravity-press-soft w-full flex items-center gap-2.5 px-3 h-9 rounded-full text-[13px] text-left text-zinc-200 hover:text-white'
/** 与主界面 AddToPlaylistPanel 完全一致的行 / 输入框样式 */
const ROW_CLASS = 'm3-state w-full flex items-center gap-3 px-3 py-2 rounded-[12px] text-left'
const INPUT_CLASS =
  'w-full h-10 px-4 rounded-full bg-[var(--surface-3)] border border-[color:var(--hairline)] text-[13px] text-white placeholder-zinc-600 focus:outline-none focus:border-[var(--primary-color)] transition-colors'

function PopupPlaylistCover({ coverPath }: { coverPath: string | null }) {
  const { cover } = useSongCover(coverPath ?? '', 'small')
  return (
    <div className="w-9 h-9 rounded-[8px] flex-shrink-0 overflow-hidden bg-[var(--surface-3)] flex items-center justify-center">
      {cover ? (
        <img
          src={`data:image/jpeg;base64,${cover}`}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="w-full h-full object-cover"
        />
      ) : (
        <ListMusic size={16} className="text-zinc-500" />
      )}
    </div>
  )
}

/** 交给主窗口执行的 Toast 文案由主窗口拥有；弹窗只负责选择并回传动作，随后隐藏自身等待下次右键 */
async function sendAction(action: MiniPopupAction): Promise<void> {
  await emitTo('main', MINI_POPUP_ACTION_EVENT, action).catch((err) => {
    console.error('[mini-popup] 发送动作失败:', err)
  })
}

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

    const area = payload.workArea
    const minX = area?.x ?? 0
    const minY = area?.y ?? 0
    const maxX = area ? area.x + area.width : Number.MAX_SAFE_INTEGER
    const maxY = area ? area.y + area.height : Number.MAX_SAFE_INTEGER
    const workHeight = maxY - minY
    if (seq !== fitSeqRef.current) return
    const maxPanel =
      Number.isFinite(workHeight) && workHeight < Number.MAX_SAFE_INTEGER / 2
        ? Math.max(120, workHeight - EDGE * 2 - SHADOW_PAD * 2)
        : 100000
    const naturalHeight = Math.max(el.scrollHeight, el.offsetHeight) + 2
    const panelHeight = Math.min(naturalHeight, maxPanel)
    setMaxPanelHeight((prev) => (prev !== null && Math.abs(prev - maxPanel) < 1 ? prev : maxPanel))

    const winWidth = panelWidth + SHADOW_PAD * 2
    const winHeight = panelHeight + SHADOW_PAD * 2
    const anchorX = payload?.anchorX ?? 0
    const anchorY = payload?.anchorY ?? 0
    // 面板左上角对齐鼠标位置，透明边距只负责投影展示
    const left = Math.min(
      Math.max(minX + EDGE, anchorX - SHADOW_PAD),
      Math.max(minX + EDGE, maxX - winWidth - EDGE)
    )
    const top = Math.min(
      Math.max(minY + EDGE, anchorY - SHADOW_PAD),
      Math.max(minY + EDGE, maxY - winHeight - EDGE)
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

  const countLabel = (count: number) =>
    lang === 'en' ? (count === 1 ? '1 song' : `${count} songs`) : `${count} 首`

  const panelWidth = mode === 'playlist' ? MINI_POPUP_PLAYLIST_WIDTH : MINI_POPUP_WIDTH
  const surfaceColor = payload.surfaceColor || '#17171b'
  const surfaceRaised = payload.surfaceRaised || '#1e1e23'
  const hairlineColor = payload.hairlineColor || 'rgba(255, 255, 255, 0.08)'
  const hasLowerMenuItems = Boolean(song || payload.canMinimize || payload.canBackToMain)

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
        className="mini-popup-panel mini-popup-scroll overflow-y-auto overscroll-contain rounded-[16px] bg-[var(--surface-2)] text-zinc-200 border border-[color:var(--hairline)] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] select-none animate-menu-in"
        style={{ width: panelWidth, maxHeight: maxPanelHeight ?? undefined }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {mode === 'menu' ? (
          <div role="menu" aria-label={t('mini 播放器操作')} className="p-1.5">
            <button
              type="button"
              role="menuitem"
              className={MENU_ITEM_CLASS}
              onClick={() => sendAndHide({ type: 'toggle-lyrics' })}
            >
              <MicVocal size={15} className="text-zinc-400 flex-shrink-0" />
              <span>{payload.lyricsOpen ? t('关闭歌词') : t('显示歌词')}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className={MENU_ITEM_CLASS}
              onClick={() => sendAndHide({ type: 'toggle-queue' })}
            >
              <ListMusic size={15} className="text-zinc-400 flex-shrink-0" />
              <span>{payload.queueOpen ? t('隐藏播放列表') : t('显示播放列表')}</span>
            </button>

            {hasLowerMenuItems && (
              <div role="separator" className="my-1 h-px bg-[color:var(--hairline)]" />
            )}

            {song && (
              <button
                type="button"
                role="menuitem"
                className={MENU_ITEM_CLASS}
                onClick={startPlaylistMode}
              >
                <Plus size={15} className="text-zinc-400 flex-shrink-0" />
                <span>{t('加入歌单…')}</span>
              </button>
            )}
            {song && (
              <button
                type="button"
                role="menuitem"
                className={MENU_ITEM_CLASS}
                onClick={() => sendAndHide({ type: 'reveal' })}
              >
                <FolderOpen size={15} className="text-zinc-400 flex-shrink-0" />
                <span>{t('在资源管理器中显示')}</span>
              </button>
            )}
            {payload.canMinimize && (
              <button
                type="button"
                role="menuitem"
                className={MENU_ITEM_CLASS}
                onClick={() => sendAndHide({ type: 'minimize' })}
              >
                <Minus size={15} className="text-zinc-400 flex-shrink-0" />
                <span>{t('最小化')}</span>
              </button>
            )}
            {payload.canBackToMain && (
              <button
                type="button"
                role="menuitem"
                className={MENU_ITEM_CLASS}
                onClick={() => sendAndHide({ type: 'back-to-main' })}
              >
                <Maximize2 size={15} className="text-zinc-400 flex-shrink-0" />
                <span>{t('返回主界面')}</span>
              </button>
            )}
          </div>
        ) : (
          <div role="dialog" aria-label={t('添加到歌单')} className="p-2.5">
            <div className="flex items-center justify-between gap-3 px-1 pb-1.5">
              <span className="text-[13px] font-semibold text-white truncate">
                {t('添加到歌单')}
              </span>
              <button
                type="button"
                onClick={hideSelf}
                aria-label={t('关闭')}
                className="m3-state p-1 rounded-full text-zinc-500 hover:text-white flex-shrink-0"
              >
                <X size={14} />
              </button>
            </div>

            {creating ? (
              <form onSubmit={handleCreateAndAdd} className="space-y-2.5">
                <p className="text-[12px] text-zinc-500">
                  {lang === 'en'
                    ? 'Create a playlist and add this song'
                    : '新建歌单并把这 1 首加进去'}
                </p>
                <input
                  autoFocus
                  type="text"
                  maxLength={60}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={t('歌单名称')}
                  aria-label={t('歌单名称')}
                  className={INPUT_CLASS}
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCreating(false)
                      setNewName('')
                    }}
                    disabled={busy}
                    className="m3-state px-4 h-9 rounded-full text-[13px] font-medium text-zinc-300 hover:text-white"
                  >
                    {t('返回')}
                  </button>
                  <button
                    type="submit"
                    disabled={!newName.trim() || busy}
                    className="m3-state px-4 h-9 rounded-full text-[13px] font-semibold active:scale-[0.98]"
                    style={{
                      backgroundColor: payload.primaryColor,
                      color: getOnPrimary(payload.primaryColor),
                    }}
                  >
                    {busy ? t('处理中...') : t('新建并添加')}
                  </button>
                </div>
              </form>
            ) : (
              <div>
                <p className="px-1 pb-2 text-[11px] text-zinc-500">
                  {lang === 'en' ? 'Select playlist · 1 selected' : '选择歌单 · 已选 1 首'}
                </p>
                <div className="space-y-0.5">
                  <button
                    type="button"
                    disabled={busy || !song}
                    onClick={() => {
                      if (!song) return
                      setBusy(true)
                      sendAndHide({ type: 'add-liked', path: song.path })
                    }}
                    className={ROW_CLASS}
                  >
                    <div className="w-9 h-9 rounded-[8px] flex-shrink-0 flex items-center justify-center bg-[var(--surface-3)]">
                      <Heart
                        size={16}
                        fill="currentColor"
                        style={{ color: payload.primaryColor }}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-white truncate">{t('我喜欢')}</p>
                      <p className="text-[11px] text-zinc-500 tabular-nums">
                        {countLabel(likedCount)}
                      </p>
                    </div>
                    <Plus size={15} className="text-zinc-500 flex-shrink-0" />
                  </button>

                  <div className="my-1 h-px bg-[color:var(--hairline)]" role="separator" />

                  {loading && (
                    <div className="py-6 text-center text-[12px] text-zinc-500">
                      {t('加载中...')}
                    </div>
                  )}
                  {!loading && loadError && (
                    <div className="py-6 text-center text-[12px] text-red-400">
                      {lang === 'en' ? 'Failed to load playlists' : '加载歌单失败，请关闭后重试'}
                    </div>
                  )}
                  {!loading &&
                    !loadError &&
                    playlists.map((playlist) => (
                      <button
                        key={playlist.id}
                        type="button"
                        disabled={busy || !song}
                        onClick={() => {
                          if (!song) return
                          setBusy(true)
                          sendAndHide({
                            type: 'add-to-playlist',
                            path: song.path,
                            playlistId: playlist.id,
                            playlistName: playlist.name,
                          })
                        }}
                        className={ROW_CLASS}
                      >
                        <PopupPlaylistCover coverPath={playlist.cover_path} />
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-medium text-white truncate">
                            {playlist.name}
                          </p>
                          <p className="text-[11px] text-zinc-500 tabular-nums">
                            {countLabel(playlist.song_count)}
                          </p>
                        </div>
                        <Plus size={15} className="text-zinc-500 flex-shrink-0" />
                      </button>
                    ))}
                  {!loading && !loadError && playlists.length === 0 && (
                    <div className="py-6 text-center text-[12px] text-zinc-500">
                      {lang === 'en'
                        ? 'No playlists yet. Create one first.'
                        : '还没有歌单，先新建一个吧'}
                    </div>
                  )}
                </div>

                <div className="mt-2 pt-2 border-t border-[color:var(--hairline)] flex flex-wrap items-center justify-between gap-1.5">
                  <button
                    type="button"
                    disabled={busy || !song}
                    onClick={() => {
                      setCreating(true)
                    }}
                    className="m3-state inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-medium bg-white/[0.06] text-zinc-200"
                  >
                    <Plus size={14} />
                    {t('新建歌单')}
                  </button>
                  <button
                    type="button"
                    onClick={hideSelf}
                    className="m3-state h-8 px-3 rounded-full text-[12px] font-medium text-zinc-400 hover:text-white"
                  >
                    {t('取消')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
