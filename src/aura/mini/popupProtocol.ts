import type { Song } from '../../types'
import type { MiniPopupBasePayload } from '../../utils/miniPopupHost'

/** Aura 二级子菜单宽度：歌单列表 / 设置单项；面板内边距与主菜单一致 */
export const AURA_MINI_POPUP_SUBMENU_WIDTH = 224
export const AURA_MINI_POPUP_SETTINGS_SUBMENU_WIDTH = 172
export const AURA_MINI_POPUP_SUBMENU_PADDING = 6
/** 二级菜单贴住主菜单：与主面板边缘重叠 2px，视觉上不悬空 */
export const AURA_MINI_POPUP_SUBMENU_OVERLAP = 2

/** Aura Mini 右键入口参数：仅窗口内锚点；不提供最小化 / 返回主界面。 */
export interface AuraMiniMenuOptions {
  x: number
  y: number
}

export type AuraMiniPopupSubmenuKind = 'switch-playlist' | 'add-to-playlist' | 'settings'

export interface AuraMiniPopupPayload extends MiniPopupBasePayload {
  song: Song | null
  /** 当前歌曲是否已在「我喜欢」收藏中（用于第一歌单的勾选/已加入状态） */
  liked: boolean
  lyricsOpen: boolean
  queueOpen: boolean
}

export type AuraMiniPopupAction =
  | { type: 'toggle-lyrics' }
  | { type: 'toggle-queue' }
  | { type: 'add-liked'; path: string }
  | { type: 'add-to-playlist'; path: string; playlistId: string; playlistName: string }
  | { type: 'switch-playlist'; kind: 'liked' | 'local' }
  | { type: 'switch-playlist'; kind: 'playlist'; playlistId: string; playlistName: string }
  | { type: 'new-playlist'; path: string }
  | { type: 'select-folder' }
