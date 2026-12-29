import { create } from 'zustand'
import type { AutoMixPrewarmProgress } from '../api/modules/automix'

interface AutoMixPrewarmState {
  progress: AutoMixPrewarmProgress | null
  setProgress: (progress: AutoMixPrewarmProgress) => void
}

/**
 * 整库后台预热进度：由 app 生命周期桥接写入，供设置页/诊断 UI 按需订阅。
 * 进度事件按曲目触发，放在独立 store 避免整棵应用树随事件重渲染。
 */
export const useAutoMixPrewarmStore = create<AutoMixPrewarmState>((set) => ({
  progress: null,
  setProgress: (progress) => set({ progress }),
}))
