import { create } from 'zustand'
import { useOperationLogStore } from './operationLogStore'
import { persist } from 'zustand/middleware'
import { IS_PRO_EDITION } from '../config/edition'
import { DEFAULT_MAIN_BACKGROUND_MODE, type MainBackgroundMode } from '../utils/mainBackground'
import {
  MAIN_BACKGROUND_STORAGE_KEY,
  MAIN_BACKGROUND_STORAGE_VERSION,
  DEFAULT_MAIN_BACKGROUND_GLASS,
  DEFAULT_LOGO_FOLLOW_THEME,
  resolvePersistedBackgroundGlass,
  resolveValidatedBackgroundMode,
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
  { id: 'plane-1', label: '平面 1 主题', description: '纯色平面，默认隐藏' },
  { id: 'plane-2', label: '平面 2 主题', description: '略亮，右上压暗，默认隐藏' },
  {
    id: 'native-material',
    label: 'macOS 原生材质',
    description: '使用原生毛玻璃，关闭回退 CSS 背景',
    macOSOnly: true,
  },
  {
    id: 'native-mini',
    label: 'macOS 原生 Mini 播放器（SwiftUI）',
    description: '使用原生 SwiftUI 窗口，关闭回退 React Mini',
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
  /** 液态玻璃质感（仅 Pro 版）：控制按钮 / 侧栏 / 底栏 / 卡片是否使用半透明玻璃高光 */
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
    (set, get) => ({
      mode: DEFAULT_MAIN_BACKGROUND_MODE,
      glass: DEFAULT_MAIN_BACKGROUND_GLASS,
      logoFollowTheme: DEFAULT_LOGO_FOLLOW_THEME,
      hiddenFeatures: { ...DEFAULT_HIDDEN_FEATURES },
      setMode: (mode) => {
        const previous = get().mode
        set({ mode })
        if (previous !== mode) {
          useOperationLogStore.getState().log('切换背景主题', `${previous} → ${mode}`, undefined, {
            fields: { from: previous, to: mode },
          })
        }
      },
      setGlass: (glass) => {
        // 标准版 / Aura 不再提供液态玻璃质感开关，也不允许旧状态重新激活
        if (!IS_PRO_EDITION) return
        const previous = get().glass
        set({ glass })
        if (previous !== glass) {
          useOperationLogStore
            .getState()
            .log('切换液态玻璃质感', glass ? '开启' : '关闭', undefined, {
              fields: { from: previous, to: glass },
            })
        }
      },
      setLogoFollowTheme: (logoFollowTheme) => {
        const previous = get().logoFollowTheme
        set({ logoFollowTheme })
        if (previous !== logoFollowTheme) {
          useOperationLogStore
            .getState()
            .log('Logo 跟随主题色', logoFollowTheme ? '开启' : '关闭', undefined, {
              fields: { from: previous, to: logoFollowTheme },
            })
        }
      },
      setHiddenFeature: (feature, enabled) => {
        const previous = get().hiddenFeatures[feature]
        set((state) => ({
          hiddenFeatures: { ...state.hiddenFeatures, [feature]: enabled },
        }))
        if (previous !== enabled) {
          useOperationLogStore
            .getState()
            .log('隐藏功能开关', `${feature}: ${previous} → ${enabled}`, undefined, {
              fields: { feature, from: previous, to: enabled },
            })
        }
      },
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
      // v4 → v5：把 gradient-1/2、blur-1/2 与旧版 liquid-glass 迁到保留后的主题
      migrate: (persisted, version) => {
        if (version < 4) {
          return {
            mode: DEFAULT_MAIN_BACKGROUND_MODE,
            glass: DEFAULT_MAIN_BACKGROUND_GLASS,
            logoFollowTheme: DEFAULT_LOGO_FOLLOW_THEME,
            hiddenFeatures: { ...DEFAULT_HIDDEN_FEATURES },
          }
        }
        const saved = (persisted ?? {}) as {
          mode?: unknown
          glass?: unknown
          logoFollowTheme?: unknown
          hiddenFeatures?: Partial<Record<HiddenFeatureId, boolean>>
        }
        return {
          mode: resolveValidatedBackgroundMode(saved.mode),
          glass: resolvePersistedBackgroundGlass(saved, DEFAULT_MAIN_BACKGROUND_GLASS),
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
          glass: resolvePersistedBackgroundGlass(saved, current.glass),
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
