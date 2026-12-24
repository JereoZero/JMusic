import { getCurrentWindow } from '@tauri-apps/api/window'
import { WebviewWindow } from '@tauri-apps/api/webviewWindow'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { toast } from 'sonner'
import api from '../api'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistStore } from '../stores/playlistStore'
import { toggleMiniLyricsPanel, toggleMiniQueuePanel } from '../stores/miniPanels'
import { useMiniLyricsStore } from '../stores/miniLyricsStore'
import { useMiniQueueStore } from '../stores/miniQueueStore'
import { getPrimaryColor } from '../stores/themeStore'
import type { Song } from '../types'
import {
  MINI_POPUP_ACTION_EVENT,
  MINI_POPUP_LABEL,
  MINI_POPUP_SHADOW_PAD,
  MINI_POPUP_STORAGE_KEY,
  MINI_POPUP_URL,
  MINI_POPUP_WIDTH,
  type MiniPopupAction,
  type MiniPopupMenuOptions,
  type MiniPopupPayload,
} from './miniPopupProtocol'

let actionHandler: ((action: MiniPopupAction) => void) | null = null
let actionListenerReady: Promise<UnlistenFn | null> | null = null

function ensureActionListener(): Promise<UnlistenFn | null> {
  if (!actionListenerReady) {
    actionListenerReady = listen<MiniPopupAction>(MINI_POPUP_ACTION_EVENT, (event) => {
      actionHandler?.(event.payload)
    }).catch((err) => {
      console.error('[mini] 无法监听弹出菜单动作:', err)
      actionListenerReady = null
      return null
    })
  }
  return actionListenerReady
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function createPopupWindow(anchorX: number, anchorY: number): Promise<WebviewWindow> {
  const popup = new WebviewWindow(MINI_POPUP_LABEL, {
    url: MINI_POPUP_URL,
    x: anchorX - MINI_POPUP_SHADOW_PAD,
    y: anchorY - MINI_POPUP_SHADOW_PAD,
    width: MINI_POPUP_WIDTH + MINI_POPUP_SHADOW_PAD * 2,
    height: 360,
    decorations: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    // Windows 上无边框窗口开启原生 shadow 会被系统额外套一圈 1px 白边 + 圆角外框；
    // 关闭原生阴影，只保留透明窗口内由 .mini-popup-panel 自绘的圆角与外投影
    shadow: false,
    // 透明窗口让菜单以 16px 圆角 + 外投影的浮层形态出现，和主界面右键菜单一致，
    // 而不是一整块方形独立窗口
    transparent: true,
    visible: false,
    focus: true,
    title: 'JlocalMusic',
  })

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('弹出菜单创建超时')), 4000)
    popup.once('tauri://created', () => {
      clearTimeout(timer)
      resolve()
    })
    popup.once('tauri://error', (event) => {
      clearTimeout(timer)
      reject(new Error(String(event.payload)))
    })
  })
  return popup
}

async function openPopupWindow(anchorX: number, anchorY: number): Promise<void> {
  // 正常情况下弹窗失焦会自行关闭；这里防御快速再次右键时旧窗口还没销毁完
  const existing = await WebviewWindow.getByLabel(MINI_POPUP_LABEL).catch(() => null)
  if (existing) {
    await existing.close().catch(() => {})
    await wait(80)
  }
  try {
    await createPopupWindow(anchorX, anchorY)
  } catch (err) {
    // 偶发旧窗口销毁竞态：等一会儿再试一次
    await wait(120)
    const leftover = await WebviewWindow.getByLabel(MINI_POPUP_LABEL).catch(() => null)
    if (leftover) await leftover.close().catch(() => {})
    await wait(60)
    await createPopupWindow(anchorX, anchorY).catch(() => {
      throw err
    })
  }
}

function handlePopupAction(
  action: MiniPopupAction,
  song: Song | null,
  options: MiniPopupMenuOptions
): void {
  switch (action.type) {
    case 'toggle-lyrics':
      toggleMiniLyricsPanel()
      break
    case 'toggle-queue':
      toggleMiniQueuePanel()
      break
    case 'reveal':
      if (song) {
        void api.revealSongInFolder(song.path).catch((err) => {
          toast.error(err instanceof Error ? err.message : '无法打开所在文件夹')
        })
      }
      break
    case 'minimize':
      options.onMinimize?.()
      break
    case 'back-to-main':
      options.onBackToMain?.()
      break
    case 'add-liked':
      void addLikedSong(action.path)
      break
    case 'add-to-playlist':
      void addSongToPlaylistById(action.path, action.playlistId, action.playlistName)
      break
    case 'create-playlist-and-add':
      void createPlaylistAndAdd(action.path, action.name)
      break
  }
}

async function addLikedSong(path: string): Promise<void> {
  try {
    if (useLibraryStore.getState().likedPaths.has(path)) {
      toast('这首歌已在「我喜欢」中', { duration: 1800 })
      return
    }
    await useLibraryStore.getState().batchToggleLike([path], true, { silent: true })
    toast.success('已添加到「我喜欢」')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '添加到喜欢失败')
  }
}

async function addSongToPlaylistById(
  path: string,
  playlistId: string,
  playlistName: string
): Promise<void> {
  try {
    const added = await usePlaylistStore.getState().addSongsToPlaylist(playlistId, [path])
    if (added === 0) {
      toast(`这首歌已在歌单「${playlistName}」中`, { duration: 1800 })
      return
    }
    toast.success(`已添加到歌单「${playlistName}」`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '添加失败')
  }
}

async function createPlaylistAndAdd(path: string, name: string): Promise<void> {
  try {
    const store = usePlaylistStore.getState()
    const created = await store.createPlaylist(name)
    const added = await store.addSongsToPlaylist(created.id, [path])
    if (added === 0) {
      toast(`这首歌已在歌单「${name}」中`, { duration: 1800 })
      return
    }
    toast.success(`已新建歌单「${name}」并添加歌曲`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '新建歌单失败')
  }
}

function readRootCssVar(name: string, fallback: string): string {
  try {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    return value || fallback
  } catch {
    return fallback
  }
}

/**
 * Windows mini 右键菜单：使用独立的无边框小窗口承载软件内样式的菜单，
 * 窗口直接贴在鼠标屏幕位置弹出，因此不被 320px 的 mini 窗口裁切；
 * 点击「加入歌单」后在同一个弹窗内切换为更大的歌单选择面板。
 */
export async function showMiniPopupSongMenu(
  song: Song | null,
  options: MiniPopupMenuOptions
): Promise<void> {
  await ensureActionListener()
  const mainWindow = getCurrentWindow()
  const [outer, scale] = await Promise.all([mainWindow.outerPosition(), mainWindow.scaleFactor()])
  const anchorX = outer.x / scale + options.x
  const anchorY = outer.y / scale + options.y

  const payload: MiniPopupPayload = {
    song,
    canMinimize: Boolean(options.onMinimize),
    canBackToMain: Boolean(options.onBackToMain),
    lyricsOpen: useMiniLyricsStore.getState().open,
    queueOpen: useMiniQueueStore.getState().open,
    primaryColor: getPrimaryColor(),
    surfaceColor: readRootCssVar('--theme-surface-2', '#17171b'),
    surfaceRaised: readRootCssVar('--theme-surface-3', '#1e1e23'),
    hairlineColor: readRootCssVar('--hairline', 'rgba(255, 255, 255, 0.08)'),
    anchorX,
    anchorY,
  }
  try {
    localStorage.setItem(MINI_POPUP_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // localStorage 不可用时仍继续尝试打开（弹窗会自行关闭）
  }

  actionHandler = (action) => handlePopupAction(action, song, options)
  await openPopupWindow(anchorX, anchorY)
}
