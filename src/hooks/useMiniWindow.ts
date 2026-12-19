import { useEffect, useRef } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { LogicalSize } from '@tauri-apps/api/dpi'

/** mini 模式窗口边长（逻辑像素）：一整张专辑图的大小 */
export const MINI_WINDOW_SIZE = 320

/** 正常模式的最小尺寸，需与 tauri.conf.json 保持一致 */
const NORMAL_MIN_SIZE = { width: 900, height: 600 }

/**
 * mini 模式下的窗口形态切换：
 * - 窗口缩成一张专辑图的大小，并把最小尺寸限制放宽（否则 900×600 的下限会挡住缩小）
 * - 给 <html> 挂 `mini-mode` 类，让页面背景变透明 —— 透明窗口 + 内容圆角才能做出
 *   网易云那种「悬浮的专辑图」，否则圆角外会露出窗口底色
 *
 * 退出时恢复进入前的尺寸（只恢复一次，避免启动时就改窗口）。
 */
export function useMiniWindow(miniMode: boolean): void {
  const restoreRef = useRef<{ width: number; height: number } | null>(null)

  useEffect(() => {
    document.documentElement.classList.toggle('mini-mode', miniMode)
  }, [miniMode])

  useEffect(() => {
    const win = getCurrentWindow()
    let cancelled = false

    if (miniMode) {
      void (async () => {
        try {
          // 先记下当前尺寸，退出 mini 时恢复（innerSize 是物理像素，除以缩放得到逻辑像素）
          const [size, factor] = await Promise.all([win.innerSize(), win.scaleFactor()])
          if (cancelled) return
          restoreRef.current = {
            width: Math.round(size.width / factor),
            height: Math.round(size.height / factor),
          }
          await win.setMinSize(new LogicalSize(200, 200))
          await win.setSize(new LogicalSize(MINI_WINDOW_SIZE, MINI_WINDOW_SIZE))
        } catch (e) {
          console.error('进入 mini 模式调整窗口失败:', e)
        }
      })()
      return () => {
        cancelled = true
      }
    }

    const restore = restoreRef.current
    if (!restore) return
    restoreRef.current = null

    void (async () => {
      try {
        await win.setMinSize(new LogicalSize(NORMAL_MIN_SIZE.width, NORMAL_MIN_SIZE.height))
        await win.setSize(new LogicalSize(restore.width, restore.height))
      } catch (e) {
        console.error('退出 mini 模式恢复窗口失败:', e)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [miniMode])
}
