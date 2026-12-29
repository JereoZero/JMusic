import { create } from 'zustand'
import type { Song } from '../types'

/**
 * 歌曲右键菜单的全局状态（挂载一次 `SongContextMenu` 即可在任意列表里唤起）。
 *
 * 菜单按 `songs` 批量生效：在已多选的行上右键，菜单操作作用于整个选区
 * （例如「加入歌单（5 首）」），未选中时只作用于被右键的那一首。
 */
export interface SongMenuState {
  songs: Song[]
  x: number
  y: number
  /** 歌单详情页提供：显示「从歌单移除」 */
  onRemoveFromPlaylist?: (paths: string[]) => void
  /** mini 模式提供：标题栏隐藏后，在右键菜单底部追加「最小化」 */
  onMinimize?: () => void
  /** mini 模式提供：返回主界面 */
  onBackToMain?: () => void
  /** mini 模式提供：显示专辑底部的「正在播放列表」 */
  onShowMiniQueue?: () => void
  /** mini 模式提供：切换专辑底部歌词浮层（显示歌词 / 关闭歌词） */
  onToggleMiniLyrics?: () => void
  /** mini 模式提供：当前歌词浮层是否已展开，用于决定菜单文案 */
  miniLyricsOpen?: boolean
  /** mini 模式提供：当前正在播放列表面板是否已展开，用于决定菜单文案 */
  miniQueueOpen?: boolean
  /** mini 菜单版本：精简版使用“小窗歌词”文案 */
  miniVariant?: 'standard' | 'compact'
  /** mini 菜单底部版本信息（由调用方注入） */
  miniVersionLabel?: string
  /** 隐藏页右键：只保留「恢复」，不显示播放 / 队列 / 歌单 / 喜欢等完整菜单 */
  restoreOnly?: boolean
}

interface SongMenuStore {
  menu: SongMenuState | null
  open: (menu: SongMenuState) => void
  close: () => void
  /** 歌曲属性弹窗独立于菜单存在：原生 mini 右键菜单也能直接唤起 */
  propertiesSong: Song | null
  openProperties: (song: Song) => void
  closeProperties: () => void
}

export const useSongMenuStore = create<SongMenuStore>((set) => ({
  menu: null,
  propertiesSong: null,
  open: (menu) => {
    // 正常列表菜单必须有歌曲；mini 模式无歌曲时仍可弹出仅含「最小化 / 正在播放列表」的菜单
    if (menu.songs.length === 0 && !menu.onMinimize && !menu.onShowMiniQueue && !menu.onBackToMain)
      return
    set({ menu })
  },
  close: () => set({ menu: null }),
  openProperties: (song) => set({ propertiesSong: song, menu: null }),
  closeProperties: () => set({ propertiesSong: null }),
}))
