import { create } from 'zustand'
import type { Song } from '../../types'

/** Aura 窗口内兜底菜单状态：仅服务于 Aura Mini，与标准版 / Pro 的歌曲右键菜单状态隔离。 */
export interface AuraFallbackMenuState {
  songs: Song[]
  x: number
  y: number
  onShowMiniQueue?: () => void
  onToggleMiniLyrics?: () => void
  miniLyricsOpen?: boolean
  miniQueueOpen?: boolean
}

interface AuraFallbackMenuStore {
  menu: AuraFallbackMenuState | null
  open: (menu: AuraFallbackMenuState) => void
  close: () => void
  propertiesSong: Song | null
  openProperties: (song: Song) => void
  closeProperties: () => void
}

export const useAuraFallbackMenuStore = create<AuraFallbackMenuStore>((set) => ({
  menu: null,
  propertiesSong: null,
  open: (menu) => set({ menu }),
  close: () => set({ menu: null }),
  openProperties: (song) => set({ propertiesSong: song, menu: null }),
  closeProperties: () => set({ propertiesSong: null }),
}))
