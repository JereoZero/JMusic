import { create } from 'zustand'

/**
 * mini 模式专辑底部「正在播放」列表的开关。
 * 与 mini 歌词共用同一套持久化语义：进入 mini 时 restore，退出时 suspend（保留记忆）。
 */
export const MINI_QUEUE_STORAGE_KEY = 'jlocal:mini-queue-open'

export function readMiniQueuePreference(): boolean {
  try {
    return localStorage.getItem(MINI_QUEUE_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

function writeMiniQueuePreference(open: boolean): void {
  try {
    localStorage.setItem(MINI_QUEUE_STORAGE_KEY, open ? 'true' : 'false')
  } catch {
    // localStorage 不可用时忽略，仅影响下次进入 mini 的默认开关
  }
}

interface MiniQueueState {
  open: boolean
  setOpen: (open: boolean) => void
  toggle: () => void
  /** 进入 mini 时恢复上次记住的开关（不改写存储） */
  restore: () => void
  /** 退出 mini 时收起面板，但保留用户记忆（不改写存储） */
  suspend: () => void
}

export const useMiniQueueStore = create<MiniQueueState>((set) => ({
  open: false,
  setOpen: (open) => {
    writeMiniQueuePreference(open)
    set({ open })
  },
  toggle: () =>
    set((state) => {
      const next = !state.open
      writeMiniQueuePreference(next)
      return { open: next }
    }),
  restore: () => set({ open: readMiniQueuePreference() }),
  suspend: () => set({ open: false }),
}))
