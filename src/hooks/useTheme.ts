import { useEffect } from 'react'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { setPrimaryColorTarget } from './primaryColorChannel'

export function usePrimaryColorSync() {
  const primaryColor = useThemeStore(selectPrimaryColor)

  useEffect(() => {
    // 主色切换走全局单例 rAF（320ms，与背景 / 表面过渡同节奏）；首次挂载直接落值
    setPrimaryColorTarget(primaryColor)
  }, [primaryColor])

  useEffect(() => {
    // 主窗口从隐藏 / 后台（如 macOS 原生 Mini / 启动即 Mini）恢复时，rAF 过渡可能已停摆：
    // 重新聚焦或恢复可见时把根变量直接同步到 store 中的最新主色，避免按钮 / Logo 停在旧色
    const syncRootColor = () => {
      if (document.visibilityState === 'hidden') return
      setPrimaryColorTarget(useThemeStore.getState().getPrimaryColor(), { immediate: true })
    }
    document.addEventListener('visibilitychange', syncRootColor)
    window.addEventListener('focus', syncRootColor)
    return () => {
      document.removeEventListener('visibilitychange', syncRootColor)
      window.removeEventListener('focus', syncRootColor)
    }
  }, [])
}

/** 独立挂载的主色同步组件：启动即 Mini 阶段不经过 AppContent，也能跟随主题 / 封面色。 */
export function PrimaryColorSync() {
  usePrimaryColorSync()
  return null
}

export function useTheme() {
  const currentThemeId = useThemeStore((s) => s.currentThemeId)
  const setTheme = useThemeStore((s) => s.setTheme)
  const customColor = useThemeStore((s) => s.customColor)
  const setCustomColor = useThemeStore((s) => s.setCustomColor)
  const primaryColor = useThemeStore(selectPrimaryColor)
  usePrimaryColorSync()

  return {
    currentThemeId,
    setTheme,
    customColor,
    setCustomColor,
    primaryColor,
  }
}
