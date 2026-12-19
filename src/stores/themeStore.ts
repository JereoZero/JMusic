import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {
  THEMES,
  ThemeId,
  ThemeSelection,
  CUSTOM_THEME_ID,
  DEFAULT_THEME_ID,
  DEFAULT_CUSTOM_COLOR,
  isThemeId,
  normalizeHex,
} from '../config/themes'

interface ThemeState {
  /** 当前选中的主题：预设 id 或 'custom' */
  currentThemeId: ThemeSelection
  /** 自定义色（仅在 currentThemeId === 'custom' 时生效） */
  customColor: string
  setTheme: (id: ThemeId) => void
  /** 选一个自定义色并立即应用 */
  setCustomColor: (hex: string) => void
  getPrimaryColor: () => string
}

/**
 * 统一的主色取值：预设走表、自定义走 customColor。
 * 未知 id（旧版本持久化下来的卡其色 / 雾霾蓝 / 橄榄绿）兜底为默认蓝色，避免抛错。
 */
export function resolvePrimaryColor(
  state: Pick<ThemeState, 'currentThemeId' | 'customColor'>
): string {
  if (state.currentThemeId === CUSTOM_THEME_ID) {
    return normalizeHex(state.customColor) ?? DEFAULT_CUSTOM_COLOR
  }
  if (isThemeId(state.currentThemeId)) {
    return THEMES[state.currentThemeId].primary
  }
  return THEMES[DEFAULT_THEME_ID].primary
}

/** 组件里统一用这个选择器订阅主色 */
export const selectPrimaryColor = (state: ThemeState): string => resolvePrimaryColor(state)

export const useThemeStore = create<ThemeState>()(
  persist(
    (set, get) => ({
      currentThemeId: DEFAULT_THEME_ID,
      customColor: DEFAULT_CUSTOM_COLOR,
      setTheme: (id: ThemeId) => set({ currentThemeId: id }),
      setCustomColor: (hex: string) => {
        const normalized = normalizeHex(hex)
        if (!normalized) return
        set({ customColor: normalized, currentThemeId: CUSTOM_THEME_ID })
      },
      getPrimaryColor: () => resolvePrimaryColor(get()),
    }),
    {
      name: 'theme-storage',
      // 旧版本可能存了已下线的预设 id（卡其色 / 雾霾蓝 / 橄榄绿）。
      // 用 merge 而不是 migrate：migrate 只在持久化 version 变化时才跑，
      // 而旧数据根本没有 version 字段，兜底必须放在每次 rehydrate 都会走的 merge 里。
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<ThemeState>
        const currentThemeId: ThemeSelection =
          saved.currentThemeId === CUSTOM_THEME_ID || isThemeId(saved.currentThemeId)
            ? saved.currentThemeId
            : DEFAULT_THEME_ID
        return {
          ...current,
          ...saved,
          currentThemeId,
          customColor: normalizeHex(saved.customColor) ?? DEFAULT_CUSTOM_COLOR,
        }
      },
    }
  )
)

export function getPrimaryColor(): string {
  return resolvePrimaryColor(useThemeStore.getState())
}
