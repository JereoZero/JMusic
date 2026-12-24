import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {
  DEFAULT_MAIN_BACKGROUND_MODE,
  isLegacyGradientBackgroundMode,
  isMainBackgroundMode,
  migrateLegacyMainBackgroundMode,
  type MainBackgroundMode,
} from '../utils/mainBackground'

export type HiddenFeatureId = 'plane-1' | 'plane-2'

export const HIDDEN_FEATURE_OPTIONS: ReadonlyArray<{
  id: HiddenFeatureId
  label: string
  description: string
}> = [
  { id: 'plane-1', label: '平面 1 主题', description: '专辑底色纯色平面，默认隐藏' },
  { id: 'plane-2', label: '平面 2 主题', description: '比平面 1 略亮，右上压暗，默认隐藏' },
]

export const DEFAULT_HIDDEN_FEATURES: Record<HiddenFeatureId, boolean> = {
  'plane-1': false,
  'plane-2': false,
}

interface BackgroundState {
  mode: MainBackgroundMode
  /** 液态玻璃质感：独立于 6 档主题，控制按钮 / 侧栏 / 底栏 / 卡片是否使用半透明玻璃高光 */
  glass: boolean
  /** Logo 跟随主题色：默认开启；开启后仅把 Logo 的非白色主色区域替换为当前主题色 */
  logoFollowTheme: boolean
  /** 开发者模式里的隐藏功能小开关：目前控制平面 1 / 平面 2 主题是否在主题设置中显示 */
  hiddenFeatures: Record<HiddenFeatureId, boolean>
  setMode: (mode: MainBackgroundMode) => void
  setGlass: (glass: boolean) => void
  setLogoFollowTheme: (logoFollowTheme: boolean) => void
  setHiddenFeature: (feature: HiddenFeatureId, enabled: boolean) => void
}

export const MAIN_BACKGROUND_STORAGE_KEY = 'main-background-storage'

/** 持久化结构版本：3 起为 6 档主题（平面 / 渐变 / 模糊各 2 档）+ 独立玻璃开关 */
export const MAIN_BACKGROUND_STORAGE_VERSION = 4

/** 首次使用默认关闭玻璃质感，保持 6 种主题本身的平面 / 渐变 / 模糊区分 */
export const DEFAULT_MAIN_BACKGROUND_GLASS = false

/** Logo 跟随主题色默认开启：Logo 主色跟随当前主题色 */
export const DEFAULT_LOGO_FOLLOW_THEME = true

export const useBackgroundStore = create<BackgroundState>()(
  persist(
    (set) => ({
      mode: DEFAULT_MAIN_BACKGROUND_MODE,
      glass: DEFAULT_MAIN_BACKGROUND_GLASS,
      logoFollowTheme: DEFAULT_LOGO_FOLLOW_THEME,
      hiddenFeatures: { ...DEFAULT_HIDDEN_FEATURES },
      setMode: (mode) => set({ mode }),
      setGlass: (glass) => set({ glass }),
      setLogoFollowTheme: (logoFollowTheme) => set({ logoFollowTheme }),
      setHiddenFeature: (feature, enabled) =>
        set((state) => ({
          hiddenFeatures: { ...state.hiddenFeatures, [feature]: enabled },
        })),
    }),
    {
      name: MAIN_BACKGROUND_STORAGE_KEY,
      version: MAIN_BACKGROUND_STORAGE_VERSION,
      partialize: (state) => ({
        mode: state.mode,
        glass: state.glass,
        logoFollowTheme: state.logoFollowTheme,
        hiddenFeatures: state.hiddenFeatures,
      }),
      migrate: (persisted, version) => {
        const saved = (persisted ?? {}) as Partial<BackgroundState>
        const mode = migrateLegacyMainBackgroundMode(saved.mode)
        // 旧版只有渐变档自动带液态玻璃；迁移时保留原观感，之后由独立开关控制
        const glass =
          typeof saved.glass === 'boolean'
            ? saved.glass
            : version < 3
              ? isLegacyGradientBackgroundMode(saved.mode)
              : DEFAULT_MAIN_BACKGROUND_GLASS
        const savedFeatures = (saved.hiddenFeatures ?? {}) as Partial<
          Record<HiddenFeatureId, boolean>
        >
        return {
          mode,
          glass,
          logoFollowTheme:
            typeof saved.logoFollowTheme === 'boolean'
              ? saved.logoFollowTheme
              : DEFAULT_LOGO_FOLLOW_THEME,
          hiddenFeatures: {
            'plane-1':
              typeof savedFeatures['plane-1'] === 'boolean'
                ? savedFeatures['plane-1']
                : DEFAULT_HIDDEN_FEATURES['plane-1'],
            'plane-2':
              typeof savedFeatures['plane-2'] === 'boolean'
                ? savedFeatures['plane-2']
                : DEFAULT_HIDDEN_FEATURES['plane-2'],
          },
        }
      },
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<BackgroundState>
        const savedFeatures = (saved.hiddenFeatures ?? {}) as Partial<
          Record<HiddenFeatureId, boolean>
        >
        return {
          ...current,
          mode: isMainBackgroundMode(saved.mode) ? saved.mode : DEFAULT_MAIN_BACKGROUND_MODE,
          glass: typeof saved.glass === 'boolean' ? saved.glass : current.glass,
          logoFollowTheme:
            typeof saved.logoFollowTheme === 'boolean'
              ? saved.logoFollowTheme
              : current.logoFollowTheme,
          hiddenFeatures: {
            'plane-1':
              typeof savedFeatures['plane-1'] === 'boolean'
                ? savedFeatures['plane-1']
                : current.hiddenFeatures['plane-1'],
            'plane-2':
              typeof savedFeatures['plane-2'] === 'boolean'
                ? savedFeatures['plane-2']
                : current.hiddenFeatures['plane-2'],
          },
        }
      },
    }
  )
)
