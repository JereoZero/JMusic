import { create } from 'zustand'
import { useOperationLogStore } from './operationLogStore'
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
      setTheme: (id: ThemeSelection) => {
        const previous = get().currentThemeId
        set({ currentThemeId: id })
        if (previous !== id) {
          useOperationLogStore.getState().log('切换主题', `${previous} → ${id}`, undefined, {
            fields: { from: previous, to: id },
          })
        }
      },
      setCustomColor: (hex: string) => {
        const normalized = normalizeHex(hex)
        if (!normalized) return
        const previous = get()
        const themeChanged = previous.currentThemeId !== CUSTOM_THEME_ID
        const colorChanged = previous.customColor !== normalized
        set({ customColor: normalized, currentThemeId: CUSTOM_THEME_ID })
        if (themeChanged || colorChanged) {
          useOperationLogStore
            .getState()
            .log('自定义主题色', `${previous.customColor} → ${normalized}`, undefined, {
              fields: {
                from: previous.customColor,
                to: normalized,
                theme: CUSTOM_THEME_ID,
              },
            })
        }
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
      // 每次 rehydrate 都校验当前字段：未知主题 id 回退「随专辑」。
      merge: (persisted, current) => {
        const { currentThemeId, customColor } = resolvePersistedThemeState(persisted)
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
