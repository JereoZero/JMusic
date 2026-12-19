import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {
  THEMES,
  ThemeSelection,
  CUSTOM_THEME_ID,
  ADAPTIVE_THEME_ID,
  DEFAULT_THEME_ID,
  DEFAULT_CUSTOM_COLOR,
  isThemeId,
  isThemeSelection,
  normalizeHex,
} from '../config/themes'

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

/**
 * 统一的主色取值：预设走表、自定义走 customColor、随专辑走 adaptiveColor。
 * 未知 id（旧版本持久化下来的卡其色 / 雾霾蓝 / 橄榄绿）兜底为默认蓝色，避免抛错。
 */
export function resolvePrimaryColor(
  state: Pick<ThemeState, 'currentThemeId' | 'customColor'> & { adaptiveColor?: string | null }
): string {
  if (state.currentThemeId === CUSTOM_THEME_ID) {
    return normalizeHex(state.customColor) ?? DEFAULT_CUSTOM_COLOR
  }
  if (state.currentThemeId === ADAPTIVE_THEME_ID) {
    // 没有封面（或封面是灰阶）时回退默认蓝色
    return normalizeHex(state.adaptiveColor) ?? THEMES[DEFAULT_THEME_ID].primary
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
      name: 'theme-storage',
      // adaptiveColor 是运行时从封面提取的，持久化没有意义（启动时必然过期）
      partialize: (state) => ({
        currentThemeId: state.currentThemeId,
        customColor: state.customColor,
      }),
      // 旧版本可能存了已下线的预设 id（卡其色 / 雾霾蓝 / 橄榄绿）。
      // 用 merge 而不是 migrate：migrate 只在持久化 version 变化时才跑，
      // 而旧数据根本没有 version 字段，兜底必须放在每次 rehydrate 都会走的 merge 里。
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<ThemeState>
        const currentThemeId: ThemeSelection = isThemeSelection(saved.currentThemeId)
          ? saved.currentThemeId
          : ADAPTIVE_THEME_ID
        return {
          ...current,
          ...saved,
          currentThemeId,
          customColor: normalizeHex(saved.customColor) ?? DEFAULT_CUSTOM_COLOR,
          // 持久化里没有这一项，merge 不能让它被 saved 覆盖成 undefined
          adaptiveColor: current.adaptiveColor,
        }
      },
    }
  )
)

export function getPrimaryColor(): string {
  return resolvePrimaryColor(useThemeStore.getState())
}
