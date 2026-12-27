import { useSyncExternalStore } from 'react'
import { isLowPerformanceDevice } from '../utils/performance'
import {
  getReducedMotionPreference,
  getReducedTransparencyPreference,
  subscribeReducedMotion,
  subscribeReducedTransparency,
} from '../utils/accessibilityPreferences'

/** 系统「减少动态效果」的响应式订阅：运行中切换媒体查询会触发组件重渲染 */
export function useReducedMotionPreference(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, getReducedMotionPreference)
}

/** 系统「降低透明度」的响应式订阅 */
export function useReducedTransparencyPreference(): boolean {
  return useSyncExternalStore(subscribeReducedTransparency, getReducedTransparencyPreference)
}

/** 低性能 / 降低透明度降载开关：运行中切换「降低透明度」时同步触发订阅组件重渲染 */
export function useLowPerformanceMode(): boolean {
  useReducedTransparencyPreference()
  return isLowPerformanceDevice()
}
