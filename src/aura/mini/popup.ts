import { getCurrentWindow } from '@tauri-apps/api/window'
import { EDITION_PROFILE } from '@edition-profile'
import { useLibraryStore } from '../../stores/libraryStore'
import { toggleMiniLyricsPanel, toggleMiniQueuePanel } from '../../stores/miniPanels'
import { useMiniLyricsStore } from '../../stores/miniLyricsStore'
import { useMiniQueueStore } from '../../stores/miniQueueStore'
import type { Song } from '../../types'
import {
  createMiniPopupHost,
  readMiniPopupSurfaceTokens,
  resolveMiniPopupPlacement,
} from '../../utils/miniPopupHost'
import {
  resolveMiniPopupCapabilities,
  type MiniPopupAction,
  type MiniPopupMenuOptions,
  type MiniPopupPayload,
} from '../../utils/miniPopupProtocol'
import {
  addLikedSongWithToast,
  addSongToPlaylistByIdWithToast,
} from '../../utils/miniPopupSharedActions'
import { anchorFromPoint } from '../../utils/anchor'
import { openAddSongsDialog } from '../../utils/songActions'
import { switchMiniPlaylist, selectMiniMusicFolder } from './actions'
import { useAuraFallbackMenuStore } from './fallbackMenuStore'

/** Aura (Beta) 独立的常驻右键弹窗宿主；协议/菜单数据源与共享弹窗视图统一。 */
const auraPopupHost = createMiniPopupHost<MiniPopupPayload, MiniPopupAction>()

function handleAuraPopupAction(action: MiniPopupAction, options: MiniPopupMenuOptions): void {
  switch (action.type) {
    case 'toggle-lyrics':
      toggleMiniLyricsPanel()
      break
    case 'toggle-queue':
      toggleMiniQueuePanel()
      break
    case 'add-liked':
      void addLikedSongWithToast(action.path)
      break
    case 'add-to-playlist':
      void addSongToPlaylistByIdWithToast(action.path, action.playlistId, action.playlistName)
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
      useAuraFallbackMenuStore.getState().close()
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
    default:
      break
  }
}

export async function prewarmAuraMiniPopup(): Promise<void> {
  await auraPopupHost.prewarm()
}

export async function hideAuraMiniPopup(): Promise<void> {
  await auraPopupHost.hide()
}

/** Aura Windows Mini 右键菜单：预创建隐藏弹窗 + 事件更新；协议/菜单数据源由共享层提供。 */
export async function showAuraMiniPopupSongMenu(
  song: Song | null,
  options: MiniPopupMenuOptions
): Promise<void> {
  const placement = await resolveMiniPopupPlacement(options.x, options.y)
  const payload: MiniPopupPayload = {
    song,
    liked: song ? useLibraryStore.getState().likedPaths.has(song.path) : false,
    // 阶段1：Aura 使用统一菜单视图，旧标准/Pro 兼容字段固定关闭
    canMinimize: false,
    canBackToMain: false,
    lyricsOpen: useMiniLyricsStore.getState().open,
    queueOpen: useMiniQueueStore.getState().open,
    capabilities: resolveMiniPopupCapabilities(EDITION_PROFILE.capabilities.mini),
    ...readMiniPopupSurfaceTokens(),
    ...placement,
  }
  await auraPopupHost.show(payload, (action) => handleAuraPopupAction(action, options))
}
