import { create } from 'zustand'

/**
 * mini 模式专辑底部「正在播放」列表的开关。
 *
 * 只表示当前 mini 会话内是否打开；它不是默认面板，也不跨 mini 会话记忆。
 * 每次进入 mini 时由 restore() 强制收起，退出 mini 时由 suspend() 收起。
 */
interface MiniQueueState {
  open: boolean
  setOpen: (open: boolean) => void
  toggle: () => void
  /** 进入 mini 时始终默认收起播放列表 */
  restore: () => void
  /** 退出 mini 时收起面板 */
  suspend: () => void
}

export const useMiniQueueStore = create<MiniQueueState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((state) => ({ open: !state.open })),
  restore: () => set({ open: false }),
  suspend: () => set({ open: false }),
}))
