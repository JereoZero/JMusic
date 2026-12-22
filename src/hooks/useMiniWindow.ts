import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { LogicalSize } from '@tauri-apps/api/dpi'
import { isWindows } from '../utils/platform'

/** mini 模式窗口边长（逻辑像素）：一整张专辑图的大小 */
export const MINI_WINDOW_SIZE = 320

/** mini 模式窗口最小边长：要容纳底部 5 个悬浮按钮（随机 / 上一首 / 播放 / 下一首 / 喜欢） */
export const MINI_MIN_WINDOW_SIZE = 240

/** mini 模式窗口最大边长：超过后封面会撑得过大且容易和系统全屏/最大化混淆，统一封顶 */
export const MINI_MAX_WINDOW_SIZE = 1000

/** 记住用户上次调整后的 mini 正方形边长（逻辑像素），下次进入 mini 直接沿用 */
export const MINI_SIZE_STORAGE_KEY = 'jlocal:mini-window-size'

export function readSavedMiniSize(): number {
  try {
    const raw = localStorage.getItem(MINI_SIZE_STORAGE_KEY)
    if (!raw) return MINI_WINDOW_SIZE
    const value = Number(raw)
    if (!Number.isFinite(value) || value <= 0) return MINI_WINDOW_SIZE
    return Math.min(MINI_MAX_WINDOW_SIZE, Math.max(MINI_MIN_WINDOW_SIZE, Math.round(value)))
  } catch {
    return MINI_WINDOW_SIZE
  }
}

export function saveMiniSize(side: number): void {
  if (!Number.isFinite(side) || side <= 0) return
  try {
    localStorage.setItem(
      MINI_SIZE_STORAGE_KEY,
      String(Math.min(MINI_MAX_WINDOW_SIZE, Math.max(MINI_MIN_WINDOW_SIZE, Math.round(side))))
    )
  } catch {
    // localStorage 不可用时忽略，仅影响下次进入 mini 的默认边长
  }
}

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
 * 进入 mini 前让 Rust 侧退出系统全屏 / 最大化并等待窗口 frame 稳定。
 *
 * macOS 原生全屏退出带 Space 切换动画，Windows 最大化状态下 setSize 也可能不生效；
 * 如果不等这一步就立刻缩小窗口，会出现 mini 尺寸错乱 / 残影。失败只记录日志，
 * 不阻塞进入 mini（窗口仍可手动退出 mini 恢复）。
 */
async function prepareWindowForMini(): Promise<void> {
  try {
    await invoke<boolean>('prepare_mini_window')
  } catch (e) {
    console.error('进入 mini 前退出全屏/最大化失败:', e)
  }
}

/**
 * 查询窗口是否处于系统全屏 / 最大化。
 * mini 模式不支持全屏：Windows 点击全屏 / 最大化后前端据此自动切回主模式。
 */
async function isWindowFullscreenOrMaximized(): Promise<boolean> {
  try {
    return await invoke<boolean>('is_window_fullscreen_or_maximized')
  } catch (e) {
    console.error('检测窗口全屏/最大化状态失败:', e)
    return false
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
export interface MiniWindowState {
  /** 窗口已经真正缩成 mini 正方形（setSize 已生效）：此时才挂载 mini 专辑图，避免先显示超大封面 */
  miniReady: boolean
  /** 退出 mini 后窗口已经恢复到正常尺寸：此时才播放入场动画，避免在 320px 小窗里先渲染再被拉大 */
  normalReady: boolean
}

export function useMiniWindow(miniMode: boolean, onAutoExit?: () => void): MiniWindowState {
  const restoreRef = useRef<{ width: number; height: number } | null>(null)
  const autoExitRef = useRef(onAutoExit)
  autoExitRef.current = onAutoExit
  const [miniReady, setMiniReady] = useState(false)
  const [normalReady, setNormalReady] = useState(true)

  // 换态的这一帧就先把就绪标记置回 false（layout effect 在绘制前同步执行），
  // 防止正常界面在窗口还处于 320px / 或 mini 专辑图在旧大窗口里闪一帧
  useLayoutEffect(() => {
    if (miniMode) {
      setMiniReady(false)
    } else {
      setMiniReady(false)
      if (restoreRef.current) {
        setNormalReady(false)
      } else {
        setNormalReady(true)
      }
    }
  }, [miniMode])

  // 透明背景只在 mini 窗口已缩好且 mini 层即将挂载时启用；
  // 缩小 / 恢复过程中的过渡帧保持不透明表面色，避免圆角外提前透出桌面闪烁
  useEffect(() => {
    const active = miniMode && miniReady
    document.documentElement.classList.toggle('mini-mode', active)
    return () => {
      if (active) document.documentElement.classList.remove('mini-mode')
    }
  }, [miniMode, miniReady])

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
          // 全屏 / 最大化时先退出并等窗口稳定，再记录尺寸，避免 mini 直接 setSize 触发平台 bug
          await prepareWindowForMini()
          if (cancelled) return

          // 先记下当前尺寸，退出 mini 时恢复（innerSize 是物理像素，除以缩放得到逻辑像素）
          const [size, factor] = await Promise.all([win.innerSize(), win.scaleFactor()])
          if (cancelled) return
          // 任何非有限 / 非正数都绝不能传给 setSize，否则会把窗口 frame 算成 NaN
          const logicalWidth = factor > 0 ? size.width / factor : NaN
          const logicalHeight = factor > 0 ? size.height / factor : NaN
          restoreRef.current = isValidSize(logicalWidth, logicalHeight)
            ? { width: Math.round(logicalWidth), height: Math.round(logicalHeight) }
            : { ...FALLBACK_RESTORE_SIZE }
          // 关闭系统原生边缘缩放 + 放宽最小尺寸：mini 模式改用视图内的 8 个正方形等比缩放热区，
          // 避免系统拖拽过程中先出现长方形窗口再被拉回 1:1。两项互不依赖，并行发出减少 IPC 等待。
          // Windows 同时去掉原生标题栏：mini 只留专辑图；最小化放进右键菜单，退出 mini 时恢复。
          await Promise.all([
            isWindows
              ? win.setDecorations(false).catch((e) => {
                  console.error('进入 mini 模式隐藏标题栏失败:', e)
                })
              : Promise.resolve(),
            win.setResizable(false).catch((e) => {
              console.error('进入 mini 模式关闭原生窗口缩放失败:', e)
            }),
            win
              .setMinSize(new LogicalSize(MINI_MIN_WINDOW_SIZE, MINI_MIN_WINDOW_SIZE))
              .catch((e) => {
                console.error('进入 mini 模式放宽最小尺寸失败:', e)
              }),
            // 系统层同时封顶 1000×1000：即使平台未遵守 setResizable(false)（例如系统边缘拖拽 /
            // 标题栏缩放），原生 NSWindow / Win32 也会拒绝超过上限的尺寸，前端 onResized 再负责拉回 1:1。
            win
              .setMaxSize(new LogicalSize(MINI_MAX_WINDOW_SIZE, MINI_MAX_WINDOW_SIZE))
              .catch((e) => {
                console.error('进入 mini 模式设置最大尺寸失败:', e)
              }),
          ])
          // 每次 await 后都重新确认没被退出流程取消，避免迟到的旧进入流程覆盖恢复后的窗口约束
          if (cancelled) return
          const miniSize = readSavedMiniSize()
          await win.setSize(new LogicalSize(miniSize, miniSize))
          // 若等待期间已退出 mini，交给退出分支恢复，绝不能再用旧尺寸覆盖
          if (cancelled) return
          // 窗口尺寸真正生效后再标记就绪：App 只在这之后挂载 mini 专辑图
          document.documentElement.classList.add('mini-mode')
          setMiniReady(true)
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
            let autoExited = false
            try {
              const scale = await win.scaleFactor()
              if (cancelled || !(scale > 0) || !Number.isFinite(scale)) return
              const w = payload.width / scale
              const h = payload.height / scale
              if (!isValidSize(w, h)) return
              // 超出上限或变成非正方形都可能是系统全屏/最大化（小屏幕高缩放下宽度可能不到
              // 1000，因此不能只看上限）：mini 不支持全屏，命中后立刻切回主模式
              const mayBeSystemFullscreen =
                Math.max(w, h) > MINI_MAX_WINDOW_SIZE + 0.5 || Math.abs(w - h) >= 1
              if (mayBeSystemFullscreen) {
                const fullscreenOrMaximized = await isWindowFullscreenOrMaximized()
                if (cancelled) return
                if (fullscreenOrMaximized) {
                  autoExited = true
                  lastPayload = null
                  autoExitRef.current?.()
                  return
                }
              }
              const exceedsMax = Math.max(w, h) > MINI_MAX_WINDOW_SIZE + 0.5
              if (Math.abs(w - h) >= 1 || exceedsMax) {
                const side = Math.round(
                  Math.min(MINI_MAX_WINDOW_SIZE, Math.max(w, h, MINI_MIN_WINDOW_SIZE))
                )
                if (!isValidSize(side, side)) return
                await win.setSize(new LogicalSize(side, side))
                if (!cancelled) saveMiniSize(side)
              } else {
                // 已经是正方形且未超上限：记下用户拖到的边长，下次进入 mini 沿用
                saveMiniSize(
                  Math.min(MINI_MAX_WINDOW_SIZE, Math.round(Math.max(w, h, MINI_MIN_WINDOW_SIZE)))
                )
              }
            } catch (e) {
              console.error('mini 模式保持正方形窗口失败:', e)
            } finally {
              if (!cancelled && !autoExited) {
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
          if (!cancelled) console.error('进入 mini 模式调整窗口失败:', e)
        }
      })()
      return () => {
        cancelled = true
        cleanupResize?.()
      }
    }

    const restore = restoreRef.current
    if (!restore) {
      setNormalReady(true)
      return
    }
    restoreRef.current = null
    const safeRestore = isValidSize(restore.width, restore.height) ? restore : FALLBACK_RESTORE_SIZE

    void (async () => {
      try {
        // 如果在 mini 期间被系统最大化/全屏（例如 Windows 标题栏最大化或双击标题栏），
        // 必须先退出全屏/最大化，否则直接 setSize 恢复尺寸不会生效
        await prepareWindowForMini()
        if (cancelled) return
        // Windows 先恢复原生标题栏，再按进入前的尺寸恢复窗口；必须在 setSize 之前，
        // 否则恢复尺寸会按无边框窗口的客户区计算，带标题栏后内容区会变矮一截。
        if (isWindows) {
          await win.setDecorations(true).catch((e) => {
            console.error('退出 mini 模式恢复标题栏失败:', e)
          })
          if (cancelled) return
        }
        // 恢复原生缩放与正常最小尺寸互不依赖，并行发出；各自 catch 避免一项失败阻塞另一项
        await Promise.all([
          win.setResizable(true).catch((e) => {
            console.error('退出 mini 模式恢复原生窗口缩放失败:', e)
          }),
          win
            .setMinSize(new LogicalSize(NORMAL_MIN_SIZE.width, NORMAL_MIN_SIZE.height))
            .catch((e) => {
              console.error('退出 mini 模式恢复最小窗口尺寸失败:', e)
            }),
          win.setMaxSize(null).catch((e) => {
            console.error('退出 mini 模式取消最大尺寸限制失败:', e)
          }),
        ])
        // 若恢复途中用户又点了进入 mini，后续恢复步骤必须让位给新的进入流程
        if (cancelled) return
        try {
          await win.setSize(
            new LogicalSize(Math.round(safeRestore.width), Math.round(safeRestore.height))
          )
        } catch (e) {
          console.error('退出 mini 模式恢复窗口失败:', e)
        }
      } finally {
        // 窗口尺寸恢复完成（或失败）后再放行正常界面入场动画，避免在 320px 小窗里先渲染再被拉大
        if (!cancelled) setNormalReady(true)
        // 退出 mini 后自检一次，确保窗口能继续自由缩放（macOS 上修复 resizeIncrements）
        void ensureWindowResizable()
      }
    })()

    return () => {
      cancelled = true
    }
  }, [miniMode])

  return { miniReady, normalReady }
}
