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

  return {
    currentThemeId,
    setTheme,
    customColor,
    setCustomColor,
    primaryColor,
  }
}
