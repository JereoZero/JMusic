import { useCallback, useEffect, useState } from 'react'
import { isMacOS } from '../utils/platform'

/** macOS 窗口当前是否处于可交互的前台状态（未被隐藏 / 失焦） */
function isMacWindowActive(): boolean {
  if (typeof document === 'undefined') return true
  if (document.hidden) return false
  if (document.documentElement.dataset.windowInactive === 'true') return false
  return typeof document.hasFocus === 'function' ? document.hasFocus() : true
}

/**
 * macOS 台前调度把 mini 收到侧边缩略图后，WebKit 仍可能把鼠标移动 / hover 派发进来。
 * 此时窗口已经不是 key window；暂停所有悬停反应，等重新激活窗口后再恢复，
 * 避免侧边缩略图里还跟着鼠标亮控制条 / 触发就近模糊，也避免点击缩略图时误点到隐藏按钮。
 * Windows 不涉及台前调度，始终视为活跃。
 */
export function useMacWindowHoverState() {
  const [macWindowInactive, setMacWindowInactive] = useState(
    () => isMacOS && typeof document !== 'undefined' && !isMacWindowActive()
  )

  const syncWindowHoverActive = useCallback(() => {
    if (!isMacOS) return true
    const active = isMacWindowActive()
    setMacWindowInactive((prev) => (prev === !active ? prev : !active))
    return active
  }, [])

  useEffect(() => {
    if (!isMacOS) return
    const sync = () => {
      syncWindowHoverActive()
    }
    sync()
    window.addEventListener('focus', sync)
    window.addEventListener('blur', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      window.removeEventListener('focus', sync)
      window.removeEventListener('blur', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [syncWindowHoverActive])

  return { macWindowInactive, syncWindowHoverActive }
}
