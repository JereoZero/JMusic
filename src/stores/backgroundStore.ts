import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DEFAULT_MAIN_BACKGROUND_MODE, type MainBackgroundMode } from '../utils/mainBackground'
import {
  MAIN_BACKGROUND_STORAGE_KEY,
  MAIN_BACKGROUND_STORAGE_VERSION,
  DEFAULT_MAIN_BACKGROUND_GLASS,
  DEFAULT_LOGO_FOLLOW_THEME,
  resolveLegacyBackgroundMode,
  resolveValidatedBackgroundMode,
  resolvePersistedBackgroundGlass,
} from '../utils/themeBootstrap'

// 常量与持久化裁决统一在 themeBootstrap，这里保持 store 侧既有导出兼容
export {
  MAIN_BACKGROUND_STORAGE_KEY,
  MAIN_BACKGROUND_STORAGE_VERSION,
  DEFAULT_MAIN_BACKGROUND_GLASS,
  DEFAULT_LOGO_FOLLOW_THEME,
}

export type HiddenFeatureId = 'plane-1' | 'plane-2' | 'native-material' | 'native-mini'

export const HIDDEN_FEATURE_OPTIONS: ReadonlyArray<{
  id: HiddenFeatureId
  label: string
  description: string
  /** 仅 macOS 有意义的隐藏功能在 Windows 设置页不显示 */
  macOSOnly?: boolean
}> = [
  { id: 'plane-1', label: '平面 1 主题', description: '专辑底色纯色平面，默认隐藏' },
  { id: 'plane-2', label: '平面 2 主题', description: '比平面 1 略亮，右上压暗，默认隐藏' },
  {
    id: 'native-material',
    label: 'macOS 原生材质',
    description: 'Mac 液态玻璃主题在 macOS 使用系统原生毛玻璃材质；关闭后该主题回退 CSS 背景',
    macOSOnly: true,
  },
  {
    id: 'native-mini',
    label: 'macOS 原生 Mini 播放器（SwiftUI）',
    description:
      'macOS 的 Mini 模式使用 SwiftUI 原生窗口；关闭后回退现有 React Mini。Windows 端不可用。',
  },
]

export const DEFAULT_HIDDEN_FEATURES: Record<HiddenFeatureId, boolean> = {
  'plane-1': false,
  'plane-2': false,
  // 隐藏功能子开关独立持久化，默认开启；开发者模式只控制开关区域的显示/隐藏
  'native-material': true,
  // macOS 原生 SwiftUI Mini：默认开启；Windows 上设置页显示但禁用并标注不可用
  'native-mini': true,
}

interface BackgroundState {
  mode: MainBackgroundMode
  /** 液态玻璃质感：独立于 6 档主题，控制按钮 / 侧栏 / 底栏 / 卡片是否使用半透明玻璃高光 */
  glass: boolean
  /** Logo 跟随主题色：默认开启；开启后仅把 Logo 的非白色主色区域替换为当前主题色 */
  logoFollowTheme: boolean
  /** 开发者模式里的隐藏功能小开关：平面 1 / 平面 2 主题显示、macOS 原生材质、macOS 原生 Mini */
  hiddenFeatures: Record<HiddenFeatureId, boolean>
  setMode: (mode: MainBackgroundMode) => void
  setGlass: (glass: boolean) => void
  setLogoFollowTheme: (logoFollowTheme: boolean) => void
  setHiddenFeature: (feature: HiddenFeatureId, enabled: boolean) => void
}

function normalizeHiddenFeatures(
  saved: Partial<Record<HiddenFeatureId, boolean>> | undefined,
  fallback: Record<HiddenFeatureId, boolean>
): Record<HiddenFeatureId, boolean> {
  return {
    'plane-1': typeof saved?.['plane-1'] === 'boolean' ? saved['plane-1'] : fallback['plane-1'],
    'plane-2': typeof saved?.['plane-2'] === 'boolean' ? saved['plane-2'] : fallback['plane-2'],
    'native-material':
      typeof saved?.['native-material'] === 'boolean'
        ? saved['native-material']
        : fallback['native-material'],
    'native-mini':
      typeof saved?.['native-mini'] === 'boolean' ? saved['native-mini'] : fallback['native-mini'],
  }
}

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
        const saved = (persisted ?? {}) as {
          mode?: unknown
          glass?: unknown
          logoFollowTheme?: unknown
          hiddenFeatures?: Partial<Record<HiddenFeatureId, boolean>>
        }
        // 与原实现一致：migrate 始终走旧档映射（含旧 default/渐变/封面档位收拢）
        const mode = resolveLegacyBackgroundMode(saved.mode)
        const glass = resolvePersistedBackgroundGlass(saved, version, DEFAULT_MAIN_BACKGROUND_GLASS)
        return {
          mode,
          glass,
          logoFollowTheme:
            typeof saved.logoFollowTheme === 'boolean'
              ? saved.logoFollowTheme
              : DEFAULT_LOGO_FOLLOW_THEME,
          hiddenFeatures: normalizeHiddenFeatures(saved.hiddenFeatures, DEFAULT_HIDDEN_FEATURES),
        }
      },
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as {
          mode?: unknown
          glass?: unknown
          logoFollowTheme?: unknown
          hiddenFeatures?: Partial<Record<HiddenFeatureId, boolean>>
        }
        return {
          ...current,
          mode: resolveValidatedBackgroundMode(saved.mode),
          glass: typeof saved.glass === 'boolean' ? saved.glass : current.glass,
          logoFollowTheme:
            typeof saved.logoFollowTheme === 'boolean'
              ? saved.logoFollowTheme
              : current.logoFollowTheme,
          hiddenFeatures: normalizeHiddenFeatures(saved.hiddenFeatures, current.hiddenFeatures),
        }
      },
    }
  )
)
