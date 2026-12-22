import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {
  DEFAULT_MAIN_BACKGROUND_MODE,
  isMainBackgroundMode,
  type MainBackgroundMode,
} from '../utils/mainBackground'

interface BackgroundState {
  mode: MainBackgroundMode
  setMode: (mode: MainBackgroundMode) => void
}

export const MAIN_BACKGROUND_STORAGE_KEY = 'main-background-storage'

export const useBackgroundStore = create<BackgroundState>()(
  persist(
    (set) => ({
      mode: DEFAULT_MAIN_BACKGROUND_MODE,
      setMode: (mode) => set({ mode }),
    }),
    {
      name: MAIN_BACKGROUND_STORAGE_KEY,
      partialize: (state) => ({ mode: state.mode }),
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
