import { getCurrentWindow } from '@tauri-apps/api/window'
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
  addLikedSongWithToast,
  addSongToPlaylistByIdWithToast,
} from '../../utils/miniPopupSharedActions'
import { anchorFromPoint } from '../../utils/anchor'
import { openAddSongsDialog } from '../../utils/songActions'
import { switchMiniPlaylist, selectMiniMusicFolder } from './actions'
import { useAuraFallbackMenuStore } from './fallbackMenuStore'
import type {
  AuraMiniMenuOptions,
  AuraMiniPopupAction,
  AuraMiniPopupPayload,
} from './popupProtocol'

/** Aura (Beta) 独立的常驻右键弹窗宿主。 */
const auraPopupHost = createMiniPopupHost<AuraMiniPopupPayload, AuraMiniPopupAction>()

function handleAuraPopupAction(action: AuraMiniPopupAction, options: AuraMiniMenuOptions): void {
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
  }
}

export async function prewarmAuraMiniPopup(): Promise<void> {
  await auraPopupHost.prewarm()
}

export async function hideAuraMiniPopup(): Promise<void> {
  await auraPopupHost.hide()
}

/** Aura Windows Mini 右键菜单：预创建隐藏弹窗 + 事件更新，二级菜单与动作全部归 Aura。 */
export async function showAuraMiniPopupSongMenu(
  song: Song | null,
  options: AuraMiniMenuOptions
): Promise<void> {
  const placement = await resolveMiniPopupPlacement(options.x, options.y)
  const payload: AuraMiniPopupPayload = {
    song,
    liked: song ? useLibraryStore.getState().likedPaths.has(song.path) : false,
    lyricsOpen: useMiniLyricsStore.getState().open,
    queueOpen: useMiniQueueStore.getState().open,
    ...readMiniPopupSurfaceTokens(),
    ...placement,
  }
  await auraPopupHost.show(payload, (action) => handleAuraPopupAction(action, options))
}
