import { currentMonitor, getCurrentWindow } from '@tauri-apps/api/window'
import { WebviewWindow } from '@tauri-apps/api/webviewWindow'
import { emitTo, listen, type UnlistenFn } from '@tauri-apps/api/event'
import { toast } from 'sonner'
import { useLibraryStore } from '../stores/libraryStore'
import { useSongMenuStore } from '../stores/songMenuStore'
import { toggleMiniLyricsPanel, toggleMiniQueuePanel } from '../stores/miniPanels'
import { useMiniLyricsStore } from '../stores/miniLyricsStore'
import { useMiniQueueStore } from '../stores/miniQueueStore'
import { getPrimaryColor } from '../stores/themeStore'
import type { Song } from '../types'
import {
  MINI_POPUP_ACTION_EVENT,
  MINI_POPUP_LABEL,
  MINI_POPUP_READY_EVENT,
  MINI_POPUP_SHADOW_PAD,
  MINI_POPUP_UPDATE_EVENT,
  MINI_POPUP_URL,
  MINI_POPUP_WIDTH,
  type MiniPopupAction,
  type MiniPopupMenuOptions,
  type MiniPopupPayload,
} from './miniPopupProtocol'
import {
  setSongsLiked,
  addSongsToPlaylist,
  createPlaylistAndAddSongs,
  openAddSongsDialog,
} from './songActions'
import { anchorFromPoint } from './anchor'
import { switchMiniPlaylist, selectMiniMusicFolder } from './miniMenuActions'

let actionHandler: ((action: MiniPopupAction) => void) | null = null
let actionListenerReady: Promise<UnlistenFn | null> | null = null
let popupWindow: WebviewWindow | null = null
let popupReady = false
let readyListenerReady: Promise<UnlistenFn | null> | null = null
let creatingPopup: Promise<WebviewWindow> | null = null
const popupWaiters: Array<{ resolve: () => void; reject: (err: Error) => void }> = []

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

/** 监听常驻弹窗发出的「就绪」握手，确保右键更新事件不会发在监听注册之前 */
function ensureReadyListener(): Promise<UnlistenFn | null> {
  if (!readyListenerReady) {
    readyListenerReady = listen(MINI_POPUP_READY_EVENT, () => {
      popupReady = true
      const waiters = popupWaiters.splice(0)
      for (const waiter of waiters) waiter.resolve()
    }).catch((err) => {
      console.error('[mini-popup] 无法监听弹窗就绪事件:', err)
      readyListenerReady = null
      return null
    })
  }
  return readyListenerReady
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function waitForPopupReady(timeoutMs = 5000): Promise<void> {
  if (popupReady) return Promise.resolve()
  return new Promise((resolve, reject) => {
    let settled = false
    const timer: { id?: ReturnType<typeof setTimeout> } = {}
    const waiter = {
      resolve: () => {
        if (settled) return
        settled = true
        if (timer.id) clearTimeout(timer.id)
        resolve()
      },
      reject: (err: Error) => {
        if (settled) return
        settled = true
        if (timer.id) clearTimeout(timer.id)
        reject(err)
      },
    }
    timer.id = setTimeout(() => {
      const index = popupWaiters.indexOf(waiter)
      if (index >= 0) popupWaiters.splice(index, 1)
      waiter.reject(new Error('弹出菜单前端就绪超时'))
    }, timeoutMs)
    popupWaiters.push(waiter)
  })
}

/**
 * 创建隐藏的常驻弹窗：只创建一次，右键时仅通过事件更新数据并 show/hide。
 * 旧实现每次右键都新建 WebviewWindow，Windows 上 WebView2 冷启动 + 页面装载 +
 * 多次 IPC 量尺寸/定位/显示会造成明显延迟；常驻窗口把这条冷路径从每次右键里拿掉。
 */
async function createPopupWindow(): Promise<WebviewWindow> {
  await ensureReadyListener()
  popupReady = false
  const popup = new WebviewWindow(MINI_POPUP_LABEL, {
    url: MINI_POPUP_URL,
    x: 0,
    y: 0,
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
    // 而不是一整块方形独立窗口。不要启用 DWM Acrylic/System Backdrop：
    // Win11 会把系统背景材质铺满整个窗口矩形，24px 投影留白与圆角外都会变成灰色方块。
    transparent: true,
    visible: false,
    // 预创建隐藏窗口绝不抢焦点，等右键更新事件到达后再 show + setFocus
    focus: false,
    theme: 'dark',
    title: 'JlocalMusic',
  })
  popupWindow = popup
  popup.once('tauri://destroyed', () => {
    if (popupWindow === popup) {
      popupWindow = null
      popupReady = false
      creatingPopup = null
    }
  })

  try {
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
    await waitForPopupReady()
    return popup
  } catch (err) {
    popupWindow = null
    popupReady = false
    await popup.close().catch(() => {})
    throw err
  }
}

async function getOrCreatePopupWindow(): Promise<WebviewWindow> {
  if (popupWindow && popupReady) return popupWindow
  if (creatingPopup) return creatingPopup
  creatingPopup = (async () => {
    await ensureReadyListener()
    // 防御较早版本或热重载遗留的 mini-popup 窗口；已就绪的当前实例直接复用
    const existing = await WebviewWindow.getByLabel(MINI_POPUP_LABEL).catch(() => null)
    if (existing) {
      if (existing === popupWindow && popupReady) return existing
      popupWindow = null
      popupReady = false
      await existing.close().catch(() => {})
      await wait(60)
    }
    try {
      return await createPopupWindow()
    } catch {
      // 偶发旧窗口销毁竞态：等一会儿再试一次
      await wait(100)
      const leftover = await WebviewWindow.getByLabel(MINI_POPUP_LABEL).catch(() => null)
      if (leftover) await leftover.close().catch(() => {})
      await wait(40)
      return await createPopupWindow()
    }
  })().finally(() => {
    creatingPopup = null
  })
  return creatingPopup
}

/** 进入 mini 模式后预创建隐藏弹窗，让第一次右键也走常驻窗口的快速路径 */
export async function prewarmMiniPopup(): Promise<void> {
  try {
    await getOrCreatePopupWindow()
  } catch (err) {
    console.error('[mini] 预创建右键菜单窗口失败:', err)
  }
}

/** 退出 mini 模式时收起常驻弹窗（窗口保留，下次进入 mini 可继续复用） */
export async function hideMiniPopup(): Promise<void> {
  if (!popupWindow || !popupReady) return
  await popupWindow.hide().catch(() => {})
}

function handlePopupAction(action: MiniPopupAction, options: MiniPopupMenuOptions): void {
  switch (action.type) {
    case 'toggle-lyrics':
      toggleMiniLyricsPanel()
      break
    case 'toggle-queue':
      toggleMiniQueuePanel()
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
    case 'switch-playlist':
      if (action.kind === 'playlist') {
        void switchMiniPlaylist({
          kind: 'playlist',
          playlistId: action.playlistId,
          playlistName: action.playlistName,
        })
      } else {
        void switchMiniPlaylist({ kind: action.kind })
      }
      break
    case 'new-playlist':
      useSongMenuStore.getState().close()
      // 等常驻弹窗先隐藏再把焦点交回 Mini，随后在 Mini 内打开「新建歌单」表单
      window.setTimeout(() => {
        void getCurrentWindow()
          .setFocus()
          .catch(() => {})
          .then(() => {
            openAddSongsDialog([action.path], anchorFromPoint(options.x, options.y), true)
          })
      }, 60)
      break
    case 'select-folder':
      window.setTimeout(() => {
        void getCurrentWindow()
          .setFocus()
          .catch(() => {})
          .then(() => selectMiniMusicFolder())
      }, 60)
      break
  }
}

async function addLikedSong(path: string): Promise<void> {
  try {
    if (useLibraryStore.getState().likedPaths.has(path)) {
      toast('这首歌已在「我喜欢」中', { duration: 1800 })
      return
    }
    await setSongsLiked([path], true, { silent: true })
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
    const added = await addSongsToPlaylist(playlistId, [path])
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
    const { added } = await createPlaylistAndAddSongs(name, [path])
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

/** 与主界面 `.main-bg-theme-shell` 下 `--surface-2` / `--surface-3` 的透明度口径对齐 */
function overlaySurfaceColor(name: string, fallback: string, transparencyPercent: number): string {
  const base = readRootCssVar(name, fallback)
  return `color-mix(in srgb, ${base} ${transparencyPercent}%, transparent)`
}

/**
 * Windows mini 右键菜单：使用一个预创建的隐藏无边框小窗口承载软件内样式菜单，
 * 右键时只更新数据并显示，不再每次新建窗口 / 装载 WebView2；
 * 点击「加入歌单」后在同一个弹窗内切换为更大的歌单选择面板。
 */
export async function showMiniPopupSongMenu(
  song: Song | null,
  options: MiniPopupMenuOptions
): Promise<void> {
  const mainWindow = getCurrentWindow()
  const popupPromise = getOrCreatePopupWindow()
  const [outer, scale, monitor] = await Promise.all([
    mainWindow.outerPosition(),
    mainWindow.scaleFactor(),
    currentMonitor().catch(() => null),
    ensureActionListener(),
    popupPromise,
  ])
  const popup = await popupPromise
  const anchorX = outer.x / scale + options.x
  const anchorY = outer.y / scale + options.y
  const monitorScale = monitor?.scaleFactor || scale
  const workArea = monitor
    ? {
        x: monitor.workArea.position.x / monitorScale,
        y: monitor.workArea.position.y / monitorScale,
        width: monitor.workArea.size.width / monitorScale,
        height: monitor.workArea.size.height / monitorScale,
      }
    : null

  const payload: MiniPopupPayload = {
    song,
    variant: options.variant ?? 'standard',
    ...(options.versionLabel ? { versionLabel: options.versionLabel } : {}),
    liked: song ? useLibraryStore.getState().likedPaths.has(song.path) : false,
    canMinimize: Boolean(options.onMinimize),
    canBackToMain: Boolean(options.onBackToMain),
    lyricsOpen: useMiniLyricsStore.getState().open,
    queueOpen: useMiniQueueStore.getState().open,
    primaryColor: getPrimaryColor(),
    // 独立透明弹窗里无法采样桌面做 backdrop-filter，也不启用会铺满整窗的 DWM Acrylic；
    // 与 Windows mini 队列面板同口径使用高不透明度的主题表面色，保证文字对比度与玻璃质感
    surfaceColor: overlaySurfaceColor('--theme-surface-2', '#17171b', 88),
    surfaceRaised: overlaySurfaceColor('--theme-surface-3', '#1e1e23', 92),
    hairlineColor: readRootCssVar('--hairline', 'rgba(255, 255, 255, 0.08)'),
    anchorX,
    anchorY,
    workArea,
  }

  actionHandler = (action) => handlePopupAction(action, options)
  try {
    await emitTo(MINI_POPUP_LABEL, MINI_POPUP_UPDATE_EVENT, payload)
  } catch (err) {
    console.error('[mini-popup] 更新常驻弹窗失败，重建后重试:', err)
    popupWindow = null
    popupReady = false
    await popup.close().catch(() => {})
    await wait(60)
    await getOrCreatePopupWindow()
    await emitTo(MINI_POPUP_LABEL, MINI_POPUP_UPDATE_EVENT, payload)
  }
}
