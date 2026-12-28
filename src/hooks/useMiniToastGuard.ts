import { useLayoutEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import { toast } from 'sonner'

/**
 * Mini 模式下的 toast 守卫：
 * - 进入 / 退出 Mini 时清空当前所有提示，避免主界面右下角的提示残留到小窗里；
 * - Mini 期间隐藏 Toaster 容器，小窗内新触发的操作提示不会叠在封面 / 队列上。
 *
 * 返回值直接传给 `<Toaster style={...} />`。
 */
export function useMiniToastGuard(isMiniActive: boolean): CSSProperties | undefined {
  const previousMiniActiveRef = useRef(isMiniActive)

  useLayoutEffect(() => {
    if (previousMiniActiveRef.current === isMiniActive) return
    previousMiniActiveRef.current = isMiniActive
    toast.dismiss()
  }, [isMiniActive])

  return isMiniActive ? { display: 'none' } : undefined
}
