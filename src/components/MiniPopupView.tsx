import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react'
import {
  currentMonitor,
  getCurrentWindow,
  LogicalPosition,
  LogicalSize,
} from '@tauri-apps/api/window'
import { emitTo } from '@tauri-apps/api/event'
import {
  ArrowLeft,
  ChevronLeft,
  FolderOpen,
  Heart,
  ListMusic,
  MicVocal,
  Minus,
  Plus,
} from 'lucide-react'
import api from '../api'
import { useSongCover } from '../hooks/useSongCover'
import { getLanguage } from '../stores/languageStore'
import { translateUiText } from '../i18n/translations'
import type { PlaylistSummary } from '../types'
import {
  MINI_POPUP_ACTION_EVENT,
  MINI_POPUP_PLAYLIST_WIDTH,
  MINI_POPUP_STORAGE_KEY,
  MINI_POPUP_WIDTH,
  type MiniPopupAction,
  type MiniPopupPayload,
} from '../utils/miniPopupProtocol'

const MAX_POPUP_HEIGHT = 520
const EDGE = 8

const MENU_ITEM_CLASS =
  'm3-state w-full flex items-center gap-2.5 px-3 h-10 rounded-full text-[13.5px] text-left text-zinc-200 hover:text-white'
const ROW_CLASS = 'm3-state w-full flex items-center gap-3 px-3 py-2 rounded-[12px] text-left'
const INPUT_CLASS =
  'w-full h-10 px-4 rounded-full bg-[#25252c] border border-[rgba(255,255,255,0.1)] text-[13px] text-white placeholder-zinc-600 focus:outline-none focus:border-[var(--primary-color)] transition-colors'

function readPayload(): MiniPopupPayload | null {
  try {
    const raw = localStorage.getItem(MINI_POPUP_STORAGE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as MiniPopupPayload
  } catch {
    return null
  }
}

function PopupPlaylistCover({ coverPath }: { coverPath: string | null }) {
  const { cover } = useSongCover(coverPath ?? '', 'small')
  return (
    <div className="w-9 h-9 rounded-[8px] flex-shrink-0 overflow-hidden bg-white/[0.06] flex items-center justify-center">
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

/** 交给主窗口执行的 Toast 文案由主窗口拥有；弹窗只负责选择并回传动作 */
async function sendAction(action: MiniPopupAction): Promise<void> {
  await emitTo('main', MINI_POPUP_ACTION_EVENT, action).catch((err) => {
    console.error('[mini-popup] 发送动作失败:', err)
  })
  await getCurrentWindow()
    .close()
    .catch(() => {})
}

/**
 * Windows mini 右键弹出窗口：
 * - menu：和主界面 SongContextMenu 一致的自定义深色菜单（尺寸更大、可超出 mini 窗口）；
 * - playlist：同一窗口内切换为完整的「添加到歌单」面板，宽度更大、可滚动、可新建歌单。
 */
export default function MiniPopupView() {
  const [payload] = useState<MiniPopupPayload | null>(() => readPayload())
  const [mode, setMode] = useState<'menu' | 'playlist'>('menu')
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([])
  const [likedCount, setLikedCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)

  const contentRef = useRef<HTMLDivElement>(null)
  const shownRef = useRef(false)
  const lastFrameRef = useRef('')
  const lang = getLanguage()
  const t = (zh: string) => (lang === 'en' ? translateUiText(zh) : zh)
  const song = payload?.song ?? null

  const closeSelf = useCallback(() => {
    void getCurrentWindow()
      .close()
      .catch(() => {})
  }, [])

  // 读取主窗口传入的强调色，让菜单里的强调图标与主界面一致
  useEffect(() => {
    if (!payload) {
      closeSelf()
      return
    }
    document.documentElement.style.setProperty('--primary-color', payload.primaryColor)
  }, [payload, closeSelf])

  // 失焦 / Esc 关闭：只占用一个临时小窗口，不留下常驻窗口
  useEffect(() => {
    let armed = false
    const armTimer = setTimeout(() => {
      armed = true
    }, 150)
    const onBlur = () => {
      if (armed) closeSelf()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeSelf()
    }
    window.addEventListener('blur', onBlur)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      clearTimeout(armTimer)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [closeSelf])

  // 切换到歌单面板时再按需读取最新歌单与「我喜欢」数量
  useEffect(() => {
    if (mode !== 'playlist') return
    let canceled = false
    setLoading(true)
    setLoadError(false)
    void Promise.all([api.getPlaylists(), api.getLikedPaths()])
      .then(([nextPlaylists, likedPaths]) => {
        if (canceled) return
        setPlaylists(nextPlaylists)
        setLikedCount(likedPaths.length)
      })
      .catch((err) => {
        if (canceled) return
        console.error('[mini-popup] 加载歌单失败:', err)
        setLoadError(true)
      })
      .finally(() => {
        if (!canceled) setLoading(false)
      })
    return () => {
      canceled = true
    }
  }, [mode])

  // 按当前内容量尺寸并把窗口夹在屏幕工作区内；首次测量完成后才显示，避免错位闪动
  const fitWindow = useCallback(async () => {
    const el = contentRef.current
    if (!el) return
    const width = mode === 'playlist' ? MINI_POPUP_PLAYLIST_WIDTH : MINI_POPUP_WIDTH
    const minHeight = mode === 'playlist' ? 220 : 44
    const height = Math.min(
      MAX_POPUP_HEIGHT,
      Math.max(minHeight, Math.ceil(el.getBoundingClientRect().height))
    )
    const win = getCurrentWindow()
    const anchorX = payload?.anchorX ?? 0
    const anchorY = payload?.anchorY ?? 0

    let minX = 0
    let minY = 0
    let maxX = Number.MAX_SAFE_INTEGER
    let maxY = Number.MAX_SAFE_INTEGER
    try {
      const monitor = await currentMonitor()
      if (monitor) {
        const s = monitor.scaleFactor || 1
        minX = monitor.workArea.position.x / s
        minY = monitor.workArea.position.y / s
        maxX = minX + monitor.workArea.size.width / s
        maxY = minY + monitor.workArea.size.height / s
      }
    } catch {
      // 无法获取显示器工作区时退回左上角锚点，不做越界裁剪
    }

    const left = Math.min(
      Math.max(minX + EDGE, anchorX),
      Math.max(minX + EDGE, maxX - width - EDGE)
    )
    const top = Math.min(
      Math.max(minY + EDGE, anchorY),
      Math.max(minY + EDGE, maxY - height - EDGE)
    )
    const key = `${width}:${height}:${Math.round(left)}:${Math.round(top)}`
    if (lastFrameRef.current === key && shownRef.current) return
    lastFrameRef.current = key

    try {
      await win.setSize(new LogicalSize(width, height))
      await win.setPosition(new LogicalPosition(left, top))
      if (!shownRef.current) {
        shownRef.current = true
        await win.show()
        await win.setFocus()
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
    observer.observe(el)
    return () => observer.disconnect()
  }, [payload, fitWindow])

  if (!payload) return null

  const startPlaylistMode = () => {
    setCreating(false)
    setNewName('')
    setMode('playlist')
  }

  const backFromPlaylist = () => {
    if (creating) {
      setCreating(false)
      setNewName('')
      return
    }
    setMode('menu')
  }

  const handleCreateAndAdd = (event: FormEvent) => {
    event.preventDefault()
    const name = newName.trim()
    if (!name || busy || !song) return
    setBusy(true)
    void sendAction({ type: 'create-playlist-and-add', path: song.path, name })
  }

  const countLabel = (count: number) => (lang === 'en' ? `${count} songs` : `${count} 首`)

  return (
    <div
      ref={contentRef}
      className="w-full bg-[#17171b] text-zinc-200 select-none border border-white/[0.08] shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] animate-menu-in"
      style={
        {
          width: mode === 'playlist' ? MINI_POPUP_PLAYLIST_WIDTH : MINI_POPUP_WIDTH,
          '--primary-color': payload.primaryColor,
        } as CSSProperties
      }
      onContextMenu={(e) => e.preventDefault()}
    >
      {mode === 'menu' ? (
        <div role="menu" aria-label={t('mini 播放器操作')} className="p-2">
          <button
            type="button"
            role="menuitem"
            className={MENU_ITEM_CLASS}
            onClick={() => void sendAction({ type: 'toggle-lyrics' })}
          >
            <MicVocal size={16} className="text-zinc-400 flex-shrink-0" />
            <span>{payload.lyricsOpen ? t('关闭歌词') : t('显示歌词')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={MENU_ITEM_CLASS}
            onClick={() => void sendAction({ type: 'toggle-queue' })}
          >
            <ListMusic size={16} className="text-zinc-400 flex-shrink-0" />
            <span>{payload.queueOpen ? t('隐藏播放列表') : t('显示播放列表')}</span>
          </button>

          <div role="separator" className="my-1.5 h-px bg-white/[0.08]" />

          {song && (
            <button
              type="button"
              role="menuitem"
              className={MENU_ITEM_CLASS}
              onClick={startPlaylistMode}
            >
              <Plus size={16} className="text-zinc-400 flex-shrink-0" />
              <span>{t('加入歌单')}</span>
            </button>
          )}
          {song && (
            <button
              type="button"
              role="menuitem"
              className={MENU_ITEM_CLASS}
              onClick={() => void sendAction({ type: 'reveal' })}
            >
              <FolderOpen size={16} className="text-zinc-400 flex-shrink-0" />
              <span>{t('在资源管理器中显示')}</span>
            </button>
          )}
          {payload.canMinimize && (
            <button
              type="button"
              role="menuitem"
              className={MENU_ITEM_CLASS}
              onClick={() => void sendAction({ type: 'minimize' })}
            >
              <Minus size={16} className="text-zinc-400 flex-shrink-0" />
              <span>{t('最小化')}</span>
            </button>
          )}
          {payload.canBackToMain && (
            <button
              type="button"
              role="menuitem"
              className={MENU_ITEM_CLASS}
              onClick={() => void sendAction({ type: 'back-to-main' })}
            >
              <ArrowLeft size={16} className="text-zinc-400 flex-shrink-0" />
              <span>{t('返回主界面')}</span>
            </button>
          )}
        </div>
      ) : (
        <div role="dialog" aria-label={t('添加到歌单')} className="p-3">
          <div className="flex items-center gap-2 px-1 pb-2">
            <button
              type="button"
              aria-label={t('返回')}
              onClick={backFromPlaylist}
              className="m3-state p-1.5 -ml-1.5 rounded-full text-zinc-400 hover:text-white flex-shrink-0"
            >
              <ChevronLeft size={17} />
            </button>
            <span className="text-[14px] font-semibold text-white truncate flex-1">
              {creating ? t('新建歌单') : t('添加到歌单')}
            </span>
            <span className="text-[11px] text-zinc-500 tabular-nums flex-shrink-0">
              {lang === 'en' ? '1 song' : '已选 1 首'}
            </span>
          </div>

          {creating ? (
            <form onSubmit={handleCreateAndAdd} className="space-y-3 px-1 pb-1">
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
                placeholder={lang === 'en' ? 'Playlist name' : '歌单名称'}
                aria-label={lang === 'en' ? 'Playlist name' : '歌单名称'}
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
                  style={{ backgroundColor: payload.primaryColor, color: '#fff' }}
                >
                  {busy ? t('处理中...') : t('新建并添加')}
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="max-h-[340px] overflow-y-auto overscroll-contain space-y-0.5 pr-1">
                <button
                  type="button"
                  disabled={busy || !song}
                  onClick={() => {
                    if (!song) return
                    setBusy(true)
                    void sendAction({ type: 'add-liked', path: song.path })
                  }}
                  className={ROW_CLASS}
                >
                  <div className="w-9 h-9 rounded-[8px] flex-shrink-0 flex items-center justify-center bg-white/[0.06]">
                    <Heart size={16} fill="currentColor" style={{ color: payload.primaryColor }} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-medium text-white truncate">{t('我喜欢')}</p>
                    <p className="text-[11px] text-zinc-500 tabular-nums">
                      {countLabel(likedCount)}
                    </p>
                  </div>
                  <Plus size={15} className="text-zinc-500 flex-shrink-0" />
                </button>

                <div className="my-1 h-px bg-white/[0.08]" role="separator" />

                {loading && (
                  <div className="py-7 text-center text-[12px] text-zinc-500">{t('加载中...')}</div>
                )}
                {!loading && loadError && (
                  <div className="py-7 text-center text-[12px] text-red-400">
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
                        void sendAction({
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
                        <p className="text-[13.5px] font-medium text-white truncate">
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
                  <div className="py-7 text-center text-[12px] text-zinc-500">
                    {lang === 'en'
                      ? 'No playlists yet. Create one first.'
                      : '还没有歌单，先新建一个吧'}
                  </div>
                )}
              </div>

              <div className="mt-2 pt-2 border-t border-white/[0.08] flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={busy || !song}
                  onClick={() => {
                    setCreating(true)
                  }}
                  className="m3-state inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-[12.5px] font-medium bg-white/[0.06] text-zinc-200"
                >
                  <Plus size={14} />
                  {t('新建歌单')}
                </button>
                <button
                  type="button"
                  onClick={closeSelf}
                  className="m3-state h-9 px-3.5 rounded-full text-[12.5px] font-medium text-zinc-400 hover:text-white"
                >
                  {t('取消')}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
