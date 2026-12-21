import { create } from 'zustand'
import type { Artist } from '../utils/artists'

interface ArtistCoverDialogStore {
  artist: Artist | null
  open: (artist: Artist) => void
  close: () => void
}

/** 全局歌手头像封面选择弹窗：从歌手卡右键菜单或歌手详情头像右键唤起 */
export const useArtistCoverDialogStore = create<ArtistCoverDialogStore>((set) => ({
  artist: null,
  open: (artist) => set({ artist }),
  close: () => set({ artist: null }),
}))
