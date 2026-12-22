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
}

interface SongMenuStore {
  menu: SongMenuState | null
  open: (menu: SongMenuState) => void
  close: () => void
}

export const useSongMenuStore = create<SongMenuStore>((set) => ({
  menu: null,
  open: (menu) => {
    // 正常列表菜单必须有歌曲；mini 模式无歌曲时仍可弹出仅含「最小化」的菜单
    if (menu.songs.length === 0 && !menu.onMinimize) return
    set({ menu })
  },
  close: () => set({ menu: null }),
}))
