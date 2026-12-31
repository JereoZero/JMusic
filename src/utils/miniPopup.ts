import { toast } from 'sonner'
import { EDITION_PROFILE } from '@edition-profile'
import { useLibraryStore } from '../stores/libraryStore'
import { toggleMiniLyricsPanel, toggleMiniQueuePanel } from '../stores/miniPanels'
import { useMiniLyricsStore } from '../stores/miniLyricsStore'
import { useMiniQueueStore } from '../stores/miniQueueStore'
import type { Song } from '../types'
import {
  resolveMiniPopupCapabilities,
  type MiniPopupAction,
  type MiniPopupMenuOptions,
  type MiniPopupPayload,
} from './miniPopupProtocol'
import { createPlaylistAndAddSongs } from './songActions'
import {
  createMiniPopupHost,
  readMiniPopupSurfaceTokens,
  resolveMiniPopupPlacement,
} from './miniPopupHost'
import { addLikedSongWithToast, addSongToPlaylistByIdWithToast } from './miniPopupSharedActions'

/** 标准版 / Pro 常驻右键弹窗宿主；Aura 使用独立的 src/aura/mini/popup.ts 实例（协议与菜单数据源已统一）。 */
const popupHost = createMiniPopupHost<MiniPopupPayload, MiniPopupAction>()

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
      void addLikedSongWithToast(action.path)
      break
    case 'add-to-playlist':
      void addSongToPlaylistByIdWithToast(action.path, action.playlistId, action.playlistName)
      break
    case 'create-playlist-and-add':
      void createPlaylistAndAdd(action.path, action.name)
      break
    default:
      break
  }
}

/** 进入 mini 模式后预创建隐藏弹窗，让第一次右键也走常驻窗口的快速路径 */
export async function prewarmMiniPopup(): Promise<void> {
  await popupHost.prewarm()
}

/** 退出 mini 模式时收起常驻弹窗（窗口保留，下次进入 mini 可继续复用） */
export async function hideMiniPopup(): Promise<void> {
  await popupHost.hide()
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
  const placement = await resolveMiniPopupPlacement(options.x, options.y)
  const payload: MiniPopupPayload = {
    song,
    liked: song ? useLibraryStore.getState().likedPaths.has(song.path) : false,
    canMinimize: Boolean(options.onMinimize),
    canBackToMain: Boolean(options.onBackToMain),
    lyricsOpen: useMiniLyricsStore.getState().open,
    queueOpen: useMiniQueueStore.getState().open,
    capabilities: resolveMiniPopupCapabilities(EDITION_PROFILE.capabilities.mini),
    ...readMiniPopupSurfaceTokens(),
    ...placement,
  }
  await popupHost.show(payload, (action) => handlePopupAction(action, options))
}
