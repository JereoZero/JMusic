import { useEffect } from 'react'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { writePrimaryColorToRoot } from '../utils/themeRootWriter'

export function useTheme() {
  const currentThemeId = useThemeStore((s) => s.currentThemeId)
  const setTheme = useThemeStore((s) => s.setTheme)
  const customColor = useThemeStore((s) => s.customColor)
  const setCustomColor = useThemeStore((s) => s.setCustomColor)
  const primaryColor = useThemeStore(selectPrimaryColor)

  useEffect(() => {
    writePrimaryColorToRoot(document.documentElement, primaryColor)
  }, [primaryColor])

  return {
    currentThemeId,
    setTheme,
    customColor,
    setCustomColor,
    primaryColor,
  }
}
