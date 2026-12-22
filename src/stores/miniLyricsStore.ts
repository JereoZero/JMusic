import { create } from 'zustand'

/**
 * mini 模式专辑底部歌词的开关。
 *
 * 运行时的 `open` 只表示当前 mini 里是否显示；用户的选择会单独写入 localStorage，
 * 每次进入 mini 时用 `restore()` 恢复，退出 mini 时用 `suspend()` 收起但不覆盖记忆。
 * 这样既不会把状态泄漏到主界面，也能在下次进入 mini 时还原上次的开关。
 */
export const MINI_LYRICS_STORAGE_KEY = 'jlocal:mini-lyrics-open'

export function readMiniLyricsPreference(): boolean {
  try {
    return localStorage.getItem(MINI_LYRICS_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

function writeMiniLyricsPreference(open: boolean): void {
  try {
    localStorage.setItem(MINI_LYRICS_STORAGE_KEY, open ? 'true' : 'false')
  } catch {
    // localStorage 不可用时忽略，仅影响下次进入 mini 的默认开关
  }
}

interface MiniLyricsState {
  open: boolean
  setOpen: (open: boolean) => void
  toggle: () => void
  /** 进入 mini 时恢复上次记住的开关（不改写存储） */
  restore: () => void
  /** 退出 mini 时收起面板，但保留用户记忆（不改写存储） */
  suspend: () => void
}

export const useMiniLyricsStore = create<MiniLyricsState>((set) => ({
  open: false,
  setOpen: (open) => {
    writeMiniLyricsPreference(open)
    set({ open })
  },
  toggle: () =>
    set((state) => {
      const next = !state.open
      writeMiniLyricsPreference(next)
      return { open: next }
    }),
  restore: () => set({ open: readMiniLyricsPreference() }),
  suspend: () => set({ open: false }),
}))
