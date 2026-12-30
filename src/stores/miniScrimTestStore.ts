import { create } from 'zustand'
import {
  DEFAULT_MINI_SCRIM_LEVEL_INDEX,
  MINI_SCRIM_CUSTOM_INDEX,
  MINI_SCRIM_LEVELS,
  clampMiniScrimPeak,
} from '../utils/miniScrim'

interface MiniScrimTestStore {
  /** 临时遮挡测试开关；关闭时按生产默认档 L3 渲染 */
  enabled: boolean
  levelIndex: number
  coverIndex: number
  customTopPeak: number
  customBottomPeak: number
  customLyricsPeak: number
  setEnabled: (enabled: boolean) => void
  setLevelIndex: (levelIndex: number) => void
  stepLevel: (delta: number) => void
  setCustomPeak: (key: 'top' | 'bottom' | 'lyrics', value: number) => void
  setCoverIndex: (coverIndex: number) => void
  stepCover: (delta: number, total: number) => void
  reset: () => void
}

const MAX_LEVEL_INDEX = MINI_SCRIM_CUSTOM_INDEX

function wrapLevel(index: number): number {
  const total = MAX_LEVEL_INDEX + 1
  return ((index % total) + total) % total
}

export const useMiniScrimTestStore = create<MiniScrimTestStore>((set) => ({
  enabled: false,
  levelIndex: DEFAULT_MINI_SCRIM_LEVEL_INDEX,
  coverIndex: 0,
  customTopPeak: MINI_SCRIM_LEVELS[DEFAULT_MINI_SCRIM_LEVEL_INDEX].topPeak,
  customBottomPeak: MINI_SCRIM_LEVELS[DEFAULT_MINI_SCRIM_LEVEL_INDEX].bottomPeak,
  customLyricsPeak: MINI_SCRIM_LEVELS[DEFAULT_MINI_SCRIM_LEVEL_INDEX].lyricsPeak,
  setEnabled: (enabled) => set({ enabled }),
  setLevelIndex: (levelIndex) =>
    set({ levelIndex: Math.max(0, Math.min(MAX_LEVEL_INDEX, levelIndex)) }),
  stepLevel: (delta) => set((state) => ({ levelIndex: wrapLevel(state.levelIndex + delta) })),
  setCustomPeak: (key, value) => {
    const clamped = clampMiniScrimPeak(value)
    if (key === 'top') set({ customTopPeak: clamped })
    else if (key === 'bottom') set({ customBottomPeak: clamped })
    else set({ customLyricsPeak: clamped })
  },
  setCoverIndex: (coverIndex) => set({ coverIndex: Math.max(0, coverIndex) }),
  stepCover: (delta, total) =>
    set((state) => {
      if (total <= 0) return { coverIndex: 0 }
      return { coverIndex: (((state.coverIndex + delta) % total) + total) % total }
    }),
  reset: () =>
    set({
      enabled: false,
      levelIndex: DEFAULT_MINI_SCRIM_LEVEL_INDEX,
      coverIndex: 0,
      customTopPeak: MINI_SCRIM_LEVELS[DEFAULT_MINI_SCRIM_LEVEL_INDEX].topPeak,
      customBottomPeak: MINI_SCRIM_LEVELS[DEFAULT_MINI_SCRIM_LEVEL_INDEX].bottomPeak,
      customLyricsPeak: MINI_SCRIM_LEVELS[DEFAULT_MINI_SCRIM_LEVEL_INDEX].lyricsPeak,
    }),
}))
