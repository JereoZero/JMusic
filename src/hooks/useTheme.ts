import { useEffect } from 'react'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'

export function useTheme() {
  const currentThemeId = useThemeStore((s) => s.currentThemeId)
  const setTheme = useThemeStore((s) => s.setTheme)
  const customColor = useThemeStore((s) => s.customColor)
  const setCustomColor = useThemeStore((s) => s.setCustomColor)
  const primaryColor = useThemeStore(selectPrimaryColor)

  useEffect(() => {
    // 更新 CSS 变量
    const root = document.documentElement
    root.style.setProperty('--primary-color', primaryColor)
  }, [primaryColor])

  return {
    currentThemeId,
    setTheme,
    customColor,
    setCustomColor,
    primaryColor,
  }
}
