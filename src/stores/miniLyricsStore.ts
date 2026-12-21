import { create } from 'zustand'

/**
 * mini 模式专辑底部三行歌词的开关。
 * 独立于 MiniPlayerView 本地 state，供界面按钮与 Agent 控制共用。
 */
interface MiniLyricsState {
  open: boolean
  setOpen: (open: boolean) => void
  toggle: () => void
}

export const useMiniLyricsStore = create<MiniLyricsState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((state) => ({ open: !state.open })),
}))
