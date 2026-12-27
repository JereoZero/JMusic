import { useEffect } from 'react'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { setPrimaryColorTarget } from './primaryColorChannel'

export function useTheme() {
  const currentThemeId = useThemeStore((s) => s.currentThemeId)
  const setTheme = useThemeStore((s) => s.setTheme)
  const customColor = useThemeStore((s) => s.customColor)
  const setCustomColor = useThemeStore((s) => s.setCustomColor)
  const primaryColor = useThemeStore(selectPrimaryColor)

  useEffect(() => {
    // 主色切换走全局单例 rAF（320ms，与背景 / 表面过渡同节奏）；首次挂载直接落值
    setPrimaryColorTarget(primaryColor)
  }, [primaryColor])

  useEffect(() => {
    // 主窗口从隐藏 / 后台（如 macOS 原生 Mini）恢复时，rAF 过渡可能已停摆：
    // 重新聚焦或恢复可见时把根变量直接同步到 store 中的最新主色，避免底栏按钮停在旧色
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

  return {
    currentThemeId,
    setTheme,
    customColor,
    setCustomColor,
    primaryColor,
  }
}
