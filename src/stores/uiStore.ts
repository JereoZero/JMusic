import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/**
 * 界面缩放档位：解决不同分辨率/DPI 下 UI 大小适配问题。
 * 实现方式：调用 Tauri webview 原生缩放（`Webview.setZoom`，等价浏览器 Ctrl +/- 缩放），
 * 整个页面——包括 rem 与 px（lucide 图标、封面尺寸、内联 gap）——等比缩放，
 * 无需再逐处维护 px 常量，也不会出现「文字变大、图标不变」的错位。
 */
export type UiScale = 'xsmall' | 'small' | 'medium' | 'large' | 'xlarge'

export interface UiScaleConfig {
  label: string
  description: string
  /** webview 缩放倍率，直接传给 `Webview.setZoom` */
  zoom: number
}

export const UI_SCALE_CONFIG: Record<UiScale, UiScaleConfig> = {
  xsmall: { label: '较小', description: '0.7× 最小', zoom: 0.7 },
  small: { label: '紧凑', description: '0.85× 紧凑', zoom: 0.85 },
  medium: { label: '标准', description: '1.0× 默认', zoom: 1 },
  large: { label: '放大', description: '1.15× 放大', zoom: 1.15 },
  xlarge: { label: '较大', description: '1.3× 最大', zoom: 1.3 },
}

export const UI_SCALE_ORDER: UiScale[] = ['xsmall', 'small', 'medium', 'large', 'xlarge']

interface UiState {
  scale: UiScale
  setScale: (scale: UiScale) => void
  /** 左侧栏是否收起为仅图标 / Logo 的圆球导航栏（右键侧栏切换，持久化） */
  sidebarCollapsed: boolean
  setSidebarCollapsed: (collapsed: boolean) => void
  toggleSidebarCollapsed: () => void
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
      sidebarCollapsed: false,
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      toggleSidebarCollapsed: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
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
      // 只持久化缩放与侧栏状态；队列面板与静音属于运行时界面状态，重开应用应恢复默认
      partialize: (state) => ({
        scale: state.scale,
        sidebarCollapsed: state.sidebarCollapsed,
      }),
    }
  )
)
