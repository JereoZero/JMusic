import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {
  CUSTOM_THEME_ID,
  ADAPTIVE_THEME_ID,
  DEFAULT_CUSTOM_COLOR,
  normalizeHex,
} from '../config/themes'
import type { ThemeSelection } from '../config/themes'
import {
  THEME_STORAGE_KEY,
  resolvePersistedThemeState,
  resolveBasePrimaryColor,
  resolvePrimaryColor,
  type PrimaryColorInput,
} from '../utils/themeBootstrap'

// 主色裁决与持久化状态解析统一在 themeBootstrap，这里保持 store 侧薄封装与既有导出兼容
export { resolveBasePrimaryColor, resolvePrimaryColor }

interface ThemeState {
  /** 当前选中的主题：预设 id / 'custom' / 'adaptive' */
  currentThemeId: ThemeSelection
  /** 自定义色（仅在 currentThemeId === 'custom' 时生效） */
  customColor: string
  /**
   * 当前封面的「亮而纯」强调色（仅在 currentThemeId === 'adaptive' 时生效）。
   * 由 coverStore 提取封面主色后写入，不持久化 —— 每次启动都要重新从封面取。
   */
  adaptiveColor: string | null
  setTheme: (id: ThemeSelection) => void
  /** 选一个自定义色并立即应用 */
  setCustomColor: (hex: string) => void
  /** coverStore 提取到新的封面色时调用；null 表示当前没有可用封面主色 */
  setAdaptiveColor: (hex: string | null) => void
  getPrimaryColor: () => string
}

/** 组件里统一用这个选择器订阅主色 */
export const selectPrimaryColor = (state: ThemeState): string => resolvePrimaryColor(state)

export const useThemeStore = create<ThemeState>()(
  persist(
    (set, get) => ({
      // 新用户默认「随专辑」：主题色跟着封面走，没有封面时 resolvePrimaryColor 会回退蓝色
      currentThemeId: ADAPTIVE_THEME_ID,
      customColor: DEFAULT_CUSTOM_COLOR,
      adaptiveColor: null,
      setTheme: (id: ThemeSelection) => set({ currentThemeId: id }),
      setCustomColor: (hex: string) => {
        const normalized = normalizeHex(hex)
        if (!normalized) return
        set({ customColor: normalized, currentThemeId: CUSTOM_THEME_ID })
      },
      setAdaptiveColor: (hex: string | null) => set({ adaptiveColor: normalizeHex(hex) }),
      getPrimaryColor: () => resolvePrimaryColor(get()),
    }),
    {
      name: THEME_STORAGE_KEY,
      // adaptiveColor 是运行时从封面提取的，持久化没有意义（启动时必然过期）
      partialize: (state) => ({
        currentThemeId: state.currentThemeId,
        customColor: state.customColor,
      }),
      // 旧版本可能存了已下线的预设 id（卡其色 / 雾霾蓝 / 橄榄绿）。
      // 用 merge 而不是 migrate：migrate 只在持久化 version 变化时才跑，
      // 而旧数据根本没有 version 字段，兜底必须放在每次 rehydrate 都会走的 merge 里。
      merge: (persisted, current) => {
        const { currentThemeId, customColor } = resolvePersistedThemeState(persisted)
        // 只恢复已知字段：旧版本持久化的 themeBrightness 等废弃字段不再进入状态
        return {
          ...current,
          currentThemeId,
          customColor,
          adaptiveColor: current.adaptiveColor,
        }
      },
    }
  )
)

export function getPrimaryColor(): string {
  return resolvePrimaryColor(useThemeStore.getState())
}

// 保留类型导出，兼容既有引用
export type { PrimaryColorInput }
