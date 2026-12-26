import { create } from 'zustand'
import { useOperationLogStore } from './operationLogStore'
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

export const UI_SCALE_STORAGE_VERSION = 4

/** 当前格式档位校验：未知 / 缺失值回退标准档 */
export function resolveValidatedUiScale(scale: unknown): UiScale {
  return typeof scale === 'string' && scale in UI_SCALE_CONFIG ? (scale as UiScale) : 'medium'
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
    (set, get) => ({
      scale: 'medium',
      setScale: (scale) => {
        const previous = get().scale
        set({ scale })
        if (previous !== scale) {
          useOperationLogStore
            .getState()
            .log(
              '切换界面缩放',
              `${UI_SCALE_CONFIG[previous].label} → ${UI_SCALE_CONFIG[scale].label}`,
              undefined,
              {
                fields: {
                  from: previous,
                  to: scale,
                  zoomFrom: UI_SCALE_CONFIG[previous].zoom,
                  zoomTo: UI_SCALE_CONFIG[scale].zoom,
                },
              }
            )
        }
      },
      // 首次使用（尚无持久化记录）默认收起侧栏；老用户继续保留各自已保存的侧栏状态
      sidebarCollapsed: true,
      setSidebarCollapsed: (sidebarCollapsed) => {
        const previous = get().sidebarCollapsed
        set({ sidebarCollapsed })
        if (previous !== sidebarCollapsed) {
          useOperationLogStore
            .getState()
            .log('切换侧栏展开状态', sidebarCollapsed ? '收起' : '展开', undefined, {
              fields: {
                from: previous ? 'collapsed' : 'expanded',
                to: sidebarCollapsed ? 'collapsed' : 'expanded',
              },
            })
        }
      },
      toggleSidebarCollapsed: () => {
        const next = !get().sidebarCollapsed
        set({ sidebarCollapsed: next })
        useOperationLogStore.getState().log('切换侧栏展开状态', next ? '收起' : '展开', undefined, {
          fields: { from: next ? 'expanded' : 'collapsed', to: next ? 'collapsed' : 'expanded' },
        })
      },
      developerMode: false,
      setDeveloperMode: (developerMode) => {
        const previous = get().developerMode
        set({ developerMode })
        if (previous !== developerMode) {
          useOperationLogStore
            .getState()
            .log('切换开发者模式', developerMode ? '开启' : '关闭', undefined, {
              fields: { from: previous, to: developerMode },
            })
        }
      },
      advancedSwitch: true,
      setAdvancedSwitch: (advancedSwitch) => {
        const previous = get().advancedSwitch
        set({ advancedSwitch })
        if (previous !== advancedSwitch) {
          useOperationLogStore
            .getState()
            .log('切换高级开关', advancedSwitch ? '解锁' : '锁定', undefined, {
              fields: { from: previous, to: advancedSwitch },
            })
        }
      },
      queuePanelOpen: false,
      setQueuePanelOpen: (queuePanelOpen) => {
        const previous = get().queuePanelOpen
        if (previous === queuePanelOpen) return
        set({ queuePanelOpen })
        useOperationLogStore
          .getState()
          .log('切换播放队列面板', queuePanelOpen ? '打开' : '关闭', undefined, {
            fields: { from: previous, to: queuePanelOpen },
          })
      },
      toggleQueuePanelOpen: () => {
        const next = !get().queuePanelOpen
        set({ queuePanelOpen: next })
        useOperationLogStore.getState().log('切换播放队列面板', next ? '打开' : '关闭', undefined, {
          fields: { from: !next, to: next },
        })
      },
      volumeMuted: false,
      preMuteVolume: 0.5,
      setVolumeMuted: (volumeMuted) => set({ volumeMuted }),
      setPreMuteVolume: (volume) =>
        set({ preMuteVolume: Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0)) }),
    }),
    {
      name: 'ui-scale-storage',
      version: UI_SCALE_STORAGE_VERSION,
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as {
          scale?: unknown
          sidebarCollapsed?: unknown
          developerMode?: unknown
          advancedSwitch?: unknown
        }
        return {
          ...current,
          scale: resolveValidatedUiScale(saved.scale ?? current.scale),
          sidebarCollapsed:
            typeof saved.sidebarCollapsed === 'boolean'
              ? saved.sidebarCollapsed
              : current.sidebarCollapsed,
          developerMode:
            typeof saved.developerMode === 'boolean' ? saved.developerMode : current.developerMode,
          advancedSwitch:
            typeof saved.advancedSwitch === 'boolean'
              ? saved.advancedSwitch
              : current.advancedSwitch,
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
