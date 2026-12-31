import { useLayoutEffect } from 'react'
import { IS_PRO_EDITION } from '../config/edition'
import { useBackgroundStore } from '../stores/backgroundStore'
import { getBackgroundTone, getMainBackgroundKind } from '../utils/mainBackground'
import { useDisplayCoverColors } from '../hooks/useDisplayCoverColors'
import { clearThemeShellFromRoot, writeThemeShellToRoot } from '../utils/themeRootWriter'

/**
 * 把当前整屏主题与液态玻璃开关同步到 <html>：
 * 侧栏 / 底栏 / 设置页仍可通过后代选择器命中，同时让挂到 body 的 portal 弹窗、
 * 搜索面板、播放队列、右键菜单也能继承同一套 --surface-* 与毛玻璃样式。
 *
 * 实际写入统一走 themeRootWriter，与专辑表面变量的写入收口到同一套入口。
 */
export default function ThemeShellSync() {
  const mode = useBackgroundStore((s) => s.mode)
  const glass = useBackgroundStore((s) => s.glass)
  // 标准版 / Aura 已移除液态玻璃质感开关；即便运行时被写入旧状态也不挂玻璃壳层
  const glassEnabled = IS_PRO_EDITION && glass
  const coverColors = useDisplayCoverColors()
  const kind = getMainBackgroundKind(mode)
  const isThemeBackground = kind !== 'plane'
  const tone = getBackgroundTone({
    mode,
    base: coverColors.main,
    accent: coverColors.accent,
    coverLuma: coverColors.coverLuma,
  })

  useLayoutEffect(() => {
    const root = document.documentElement
    writeThemeShellToRoot(root, { mode, glass: glassEnabled, kind, tone, isThemeBackground })
    return () => clearThemeShellFromRoot(root)
  }, [isThemeBackground, glassEnabled, kind, mode, tone])

  return null
}
