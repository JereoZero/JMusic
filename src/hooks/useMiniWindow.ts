import { useEffect, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { LogicalSize } from '@tauri-apps/api/dpi'

/** mini 模式窗口边长（逻辑像素）：一整张专辑图的大小 */
export const MINI_WINDOW_SIZE = 320

/** mini 模式窗口最小边长：要容纳底部 5 个悬浮按钮（随机 / 上一首 / 播放 / 下一首 / 喜欢） */
export const MINI_MIN_WINDOW_SIZE = 240

/** 正常模式的最小尺寸，需与 tauri.conf.json 保持一致 */
const NORMAL_MIN_SIZE = { width: 900, height: 600 }

/** 退出 mini 时的兜底尺寸（与 tauri.conf.json 的默认窗口一致），仅在进入前尺寸读取异常时使用 */
const FALLBACK_RESTORE_SIZE = { width: 1200, height: 750 }

/** 强制拉回 1:1 后留给系统消化 resize 事件的静默期（ms），避免和拖拽反馈循环打架 */
const SQUARE_ENFORCE_QUIET_MS = 60

function isValidSize(width: number, height: number): boolean {
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
}

/**
 * 让 Rust 侧检查并修复 macOS 的 NSWindow.resizeIncrements。
 *
 * 背景：macOS 27.3 上若窗口的 resizeIncrements 被 AppKit 置为 (0, 0)
 * （旧版 setContentAspectRatio 锁定/解除后会遗留这个状态），拖拽窗口边缘时
 * 计算出的 frame 为 NaN，NSWindow 抛异常，表现为窗口再也无法放大缩小、只能重启。
 * 现在已不再调用宽高比 API；这里在启动与每次 mini 切换后自检一次作为兜底，
 * 发现损坏时恢复 (1, 1)。其他平台命令为空操作。
 */
async function ensureWindowResizable(): Promise<void> {
  try {
    await invoke<boolean>('ensure_window_resizable_state')
  } catch (e) {
    console.error('窗口缩放状态自检失败:', e)
  }
}

/**
 * mini 模式下的窗口形态切换：
 * - 窗口缩成一张专辑图的大小，并把最小尺寸限制放宽（否则 900×600 的下限会挡住缩小）
 * - 给 <html> 挂 `mini-mode` 类，让页面背景变透明 —— 透明窗口 + 内容圆角才能做出
 *   网易云那种「悬浮的专辑图」，否则圆角外会露出窗口底色
 * - 全平台统一监听 resize 把窗口拉回 1:1 正方形（包括 macOS）
 *
 * 注意：不要改用 NSWindow.setAspectRatio / setContentAspectRatio。
 * macOS 27.3 上只要调用过这两个 API（即使随后用 NSZeroSize 解除锁定），AppKit 在退出
 * 原生全屏时就会把窗口 frame 算成 {width, nan}，抛 NSInternalInconsistencyException 崩溃
 * （[NSWindow _reallySetFrame:] 拒收 NaN frame）。因此这里只用 resize + setSize 兜底。
 *
 * 退出时恢复进入前的尺寸（只恢复一次，避免启动时就改窗口）。
 */
export function useMiniWindow(miniMode: boolean): void {
  const restoreRef = useRef<{ width: number; height: number } | null>(null)

  useEffect(() => {
    document.documentElement.classList.toggle('mini-mode', miniMode)
  }, [miniMode])

  // 启动自检一次：即使历史版本曾把窗口 resizeIncrements 弄坏，也能在打开时直接修复
  useEffect(() => {
    void ensureWindowResizable()
  }, [])

  useEffect(() => {
    const win = getCurrentWindow()
    let cancelled = false
    let cleanupResize: (() => void) | null = null

    if (miniMode) {
      void (async () => {
        try {
          // 先记下当前尺寸，退出 mini 时恢复（innerSize 是物理像素，除以缩放得到逻辑像素）
          const [size, factor] = await Promise.all([win.innerSize(), win.scaleFactor()])
          if (cancelled) return
          // 任何非有限 / 非正数都绝不能传给 setSize，否则会把窗口 frame 算成 NaN
          const logicalWidth = factor > 0 ? size.width / factor : NaN
          const logicalHeight = factor > 0 ? size.height / factor : NaN
          restoreRef.current = isValidSize(logicalWidth, logicalHeight)
            ? { width: Math.round(logicalWidth), height: Math.round(logicalHeight) }
            : { ...FALLBACK_RESTORE_SIZE }
          await win.setMinSize(new LogicalSize(MINI_MIN_WINDOW_SIZE, MINI_MIN_WINDOW_SIZE))
          // 若等待期间已退出 mini，交给退出分支恢复，绝不能再用旧尺寸覆盖
          if (cancelled) return
          await win.setSize(new LogicalSize(MINI_WINDOW_SIZE, MINI_WINDOW_SIZE))
          if (cancelled) return
          void ensureWindowResizable()

          if (typeof win.onResized !== 'function') return
          let enforcing = false
          let lastPayload: { width: number; height: number } | null = null
          let quietTimer: number | null = null

          const applySquare = async (payload: { width: number; height: number }) => {
            if (cancelled || enforcing || !isValidSize(payload.width, payload.height)) return
            // 当前这次 resize 已开始处理，清空排队值；静默期里新到的 resize 会重新写入 lastPayload
            lastPayload = null
            enforcing = true
            try {
              const scale = await win.scaleFactor()
              if (cancelled || !(scale > 0) || !Number.isFinite(scale)) return
              const w = payload.width / scale
              const h = payload.height / scale
              if (!isValidSize(w, h)) return
              if (Math.abs(w - h) >= 1) {
                const side = Math.round(Math.max(w, h, MINI_MIN_WINDOW_SIZE))
                if (!isValidSize(side, side)) return
                await win.setSize(new LogicalSize(side, side))
              }
            } catch (e) {
              console.error('mini 模式保持正方形窗口失败:', e)
            } finally {
              if (!cancelled) {
                // 拉回后留一小段静默期，期间到达的最新 resize 值排队到静默期结束再处理，
                // 既不会陷入「setSize → resize → 再 setSize」的抖动，也不会丢掉最后一次拖拽
                quietTimer = window.setTimeout(() => {
                  quietTimer = null
                  enforcing = false
                  const next = lastPayload
                  lastPayload = null
                  if (!cancelled && next) void applySquare(next)
                }, SQUARE_ENFORCE_QUIET_MS)
              } else {
                enforcing = false
              }
            }
          }

          const unlisten = await win.onResized((event) => {
            lastPayload = event.payload
            void applySquare(event.payload)
          })
          if (cancelled) {
            void unlisten()
            return
          }
          cleanupResize = () => {
            if (quietTimer !== null) {
              window.clearTimeout(quietTimer)
              quietTimer = null
            }
            lastPayload = null
            enforcing = false
            void unlisten()
          }
        } catch (e) {
          console.error('进入 mini 模式调整窗口失败:', e)
        }
      })()
      return () => {
        cancelled = true
        cleanupResize?.()
      }
    }

    const restore = restoreRef.current
    if (!restore) return
    restoreRef.current = null
    const safeRestore = isValidSize(restore.width, restore.height) ? restore : FALLBACK_RESTORE_SIZE

    void (async () => {
      try {
        await win.setMinSize(new LogicalSize(NORMAL_MIN_SIZE.width, NORMAL_MIN_SIZE.height))
      } catch (e) {
        console.error('退出 mini 模式恢复最小窗口尺寸失败:', e)
      }
      try {
        await win.setSize(
          new LogicalSize(Math.round(safeRestore.width), Math.round(safeRestore.height))
        )
      } catch (e) {
        console.error('退出 mini 模式恢复窗口失败:', e)
      } finally {
        // 退出 mini 后自检一次，确保窗口能继续自由缩放（macOS 上修复 resizeIncrements）
        void ensureWindowResizable()
      }
    })()

    return () => {
      cancelled = true
    }
  }, [miniMode])
}
