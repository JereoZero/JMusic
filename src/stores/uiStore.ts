import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/**
 * 界面缩放档位：解决不同分辨率/DPI 下 UI 大小适配问题。
 * 实现方式：调用 Tauri webview 原生缩放（`Webview.setZoom`，等价浏览器 Ctrl +/- 缩放），
 * 整个页面——包括 rem 与 px（lucide 图标、封面尺寸、内联 gap）——等比缩放，
 * 无需再逐处维护 px 常量，也不会出现「文字变大、图标不变」的错位。
 */
export type UiScale =
  | 'xxsmall'
  | 'xsmall'
  | 'small'
  | 'semismall'
  | 'medium'
  | 'semilarge'
  | 'large'
  | 'xlarge'
  | 'xxlarge'

export interface UiScaleConfig {
  label: string
  description: string
  /** webview 缩放倍率，直接传给 `Webview.setZoom` */
  zoom: number
}

export const UI_SCALE_CONFIG: Record<UiScale, UiScaleConfig> = {
  xxsmall: { label: '最小', description: '0.7× 最小', zoom: 0.7 },
  xsmall: { label: '很小', description: '0.775× 很小', zoom: 0.775 },
  small: { label: '紧凑', description: '0.85× 紧凑', zoom: 0.85 },
  semismall: { label: '稍小', description: '0.925× 稍小', zoom: 0.925 },
  medium: { label: '标准', description: '1.0× 默认', zoom: 1 },
  semilarge: { label: '稍大', description: '1.075× 稍大', zoom: 1.075 },
  large: { label: '放大', description: '1.15× 放大', zoom: 1.15 },
  xlarge: { label: '很大', description: '1.225× 很大', zoom: 1.225 },
  xxlarge: { label: '最大', description: '1.3× 最大', zoom: 1.3 },
}

export const UI_SCALE_ORDER: UiScale[] = [
  'xxsmall',
  'xsmall',
  'small',
  'semismall',
  'medium',
  'semilarge',
  'large',
  'xlarge',
  'xxlarge',
]

/** 旧版 5 档持久化值迁移到新版 9 档：保持原先的缩放倍率不变 */
export function migrateLegacyUiScale(scale: unknown): UiScale {
  if (scale === 'xsmall') return 'xxsmall'
  if (scale === 'xlarge') return 'xxlarge'
  if (typeof scale === 'string' && scale in UI_SCALE_CONFIG) return scale as UiScale
  return 'medium'
}

interface UiState {
  scale: UiScale
  setScale: (scale: UiScale) => void
  /** 左侧栏是否收起为仅图标 / Logo 的圆球导航栏（右键侧栏切换，持久化） */
  sidebarCollapsed: boolean
  setSidebarCollapsed: (collapsed: boolean) => void
  toggleSidebarCollapsed: () => void
  /** 开发者模式：仅显示/隐藏开发者选项与隐藏功能开关，不影响开关状态与效果（默认关闭，持久化） */
  developerMode: boolean
  setDeveloperMode: (developerMode: boolean) => void
  /** 高级开关：隐藏功能子开关的锁定/解锁键，true 为解锁可调、false 为锁定不可调（默认开启，持久化） */
  advancedSwitch: boolean
  setAdvancedSwitch: (advancedSwitch: boolean) => void
  /** 播放队列面板是否打开（仅运行时状态，不持久化） */
  queuePanelOpen: boolean
  setQueuePanelOpen: (open: boolean) => void
  toggleQueuePanelOpen: () => void
  /** 静音状态与静音前音量（仅运行时状态，不持久化） */
  volumeMuted: boolean
  preMuteVolume: number
  setVolumeMuted: (muted: boolean) => void
  setPreMuteVolume: (volume: number) => void
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      scale: 'medium',
      setScale: (scale) => set({ scale }),
      // 首次使用（尚无持久化记录）默认收起侧栏；老用户继续保留各自已保存的侧栏状态
      sidebarCollapsed: true,
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      toggleSidebarCollapsed: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      developerMode: false,
      setDeveloperMode: (developerMode) => set({ developerMode }),
      advancedSwitch: true,
      setAdvancedSwitch: (advancedSwitch) => set({ advancedSwitch }),
      queuePanelOpen: false,
      setQueuePanelOpen: (queuePanelOpen) => set({ queuePanelOpen }),
      toggleQueuePanelOpen: () => set((state) => ({ queuePanelOpen: !state.queuePanelOpen })),
      volumeMuted: false,
      preMuteVolume: 0.5,
      setVolumeMuted: (volumeMuted) => set({ volumeMuted }),
      setPreMuteVolume: (volume) =>
        set({ preMuteVolume: Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0)) }),
    }),
    {
      name: 'ui-scale-storage',
      version: 4,
      migrate: (persisted, version) => {
        const state = (persisted ?? {}) as {
          scale?: unknown
          sidebarCollapsed?: unknown
          developerMode?: unknown
          advancedSwitch?: unknown
        }
        return {
          scale:
            version < 2
              ? migrateLegacyUiScale(state.scale)
              : migrateLegacyUiScale(state.scale ?? 'medium'),
          sidebarCollapsed: Boolean(state.sidebarCollapsed),
          developerMode: version >= 3 ? Boolean(state.developerMode) : false,
          // 高级开关默认开启（解锁）；旧版本无该字段时迁移为默认值
          advancedSwitch: typeof state.advancedSwitch === 'boolean' ? state.advancedSwitch : true,
        }
      },
      // 只持久化缩放、侧栏、开发者模式与高级开关；队列面板与静音属于运行时界面状态，重开应用应恢复默认
      partialize: (state) => ({
        scale: state.scale,
        sidebarCollapsed: state.sidebarCollapsed,
        developerMode: state.developerMode,
        advancedSwitch: state.advancedSwitch,
      }),
    }
  )
)
