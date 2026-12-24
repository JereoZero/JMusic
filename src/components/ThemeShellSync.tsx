import { useLayoutEffect } from 'react'
import { useBackgroundStore } from '../stores/backgroundStore'
import { useCoverStore } from '../stores/coverStore'
import {
  getBackgroundTone,
  getMainBackgroundKind,
  NO_COVER_BACKGROUND_ACCENT,
} from '../utils/mainBackground'

/**
 * 把 6 档主题与液态玻璃开关同步到 <html>：
 * 侧栏 / 底栏 / 设置页仍可通过后代选择器命中，同时让挂到 body 的 portal 弹窗、
 * 搜索面板、播放队列、右键菜单也能继承同一套 --surface-* 与毛玻璃样式。
 */
export default function ThemeShellSync() {
  const mode = useBackgroundStore((s) => s.mode)
  const glass = useBackgroundStore((s) => s.glass)
  const coverAccent = useCoverStore((s) => s.colors.accent)
  const kind = getMainBackgroundKind(mode)
  const isThemeBackground = kind !== 'plane'
  const tone = getBackgroundTone(coverAccent ?? NO_COVER_BACKGROUND_ACCENT)

  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.toggle('main-bg-theme-shell', isThemeBackground)
    root.classList.toggle('main-bg-glass-shell', glass)
    root.dataset.mainBackgroundKind = kind
    root.dataset.mainBackgroundMode = mode
    if (isThemeBackground) {
      root.dataset.mainBgTone = tone
    } else {
      delete root.dataset.mainBgTone
    }
    return () => {
      root.classList.remove('main-bg-theme-shell', 'main-bg-glass-shell')
      delete root.dataset.mainBackgroundKind
      delete root.dataset.mainBackgroundMode
      delete root.dataset.mainBgTone
    }
  }, [isThemeBackground, glass, kind, mode, tone])

  return null
}
