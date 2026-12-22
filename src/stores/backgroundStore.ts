import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {
  DEFAULT_MAIN_BACKGROUND_MODE,
  isMainBackgroundMode,
  migrateLegacyMainBackgroundMode,
  type MainBackgroundMode,
} from '../utils/mainBackground'

interface BackgroundState {
  mode: MainBackgroundMode
  setMode: (mode: MainBackgroundMode) => void
}

export const MAIN_BACKGROUND_STORAGE_KEY = 'main-background-storage'

/** 持久化结构版本：2 起为 3 档渐变 + 4 档封面；旧版本 0 的 5+5 档通过 migrate 收拢 */
export const MAIN_BACKGROUND_STORAGE_VERSION = 2

export const useBackgroundStore = create<BackgroundState>()(
  persist(
    (set) => ({
      mode: DEFAULT_MAIN_BACKGROUND_MODE,
      setMode: (mode) => set({ mode }),
    }),
    {
      name: MAIN_BACKGROUND_STORAGE_KEY,
      version: MAIN_BACKGROUND_STORAGE_VERSION,
      partialize: (state) => ({ mode: state.mode }),
      migrate: (persisted) => {
        const saved = (persisted ?? {}) as Partial<BackgroundState>
        return { mode: migrateLegacyMainBackgroundMode(saved.mode) }
      },
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<BackgroundState>
        return {
          ...current,
          mode: isMainBackgroundMode(saved.mode) ? saved.mode : DEFAULT_MAIN_BACKGROUND_MODE,
        }
      },
    }
  )
)
