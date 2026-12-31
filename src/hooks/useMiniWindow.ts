import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { invokeRaw } from '../api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { LogicalSize, PhysicalPosition } from '@tauri-apps/api/dpi'
import { useMiniQueueStore } from '../stores/miniQueueStore'
import {
  MINI_MIN_WINDOW_SIZE,
  MINI_MAX_WINDOW_SIZE,
  MINI_QUEUE_EXTENT,
  getMiniWindowHeight,
  readSavedMiniPosition,
  saveMiniPosition,
  type MiniWindowPosition,
  type WorkAreaRect,
} from '../utils/miniWindowGeometry'
import { computeMiniExitMotion, type MiniExitMotion } from '../utils/miniTransitionMotion'
import {
  isValidSize,
  isValidPosition,
  toLogicalSize,
  classifyMiniResize,
  buildRestoreRecord,
  selectSafeRestore,
  FALLBACK_RESTORE_SIZE,
  deriveQueueResizeTarget,
  computeExpandedShift,
  shouldRestoreAfterCollapse,
  clampSavedPosition,
  computeInitialMiniPosition,
  deriveReadyFlags,
  MINI_SQUARE_QUIET_MS,
  MINI_MOVE_SAVE_THROTTLE_MS,
  createResizeEnforcerState,
  requestResizeEnforcement,
  releaseResizeEnforcer,
  resetResizeEnforcerState,
  createMoveSaveState,
  queueMovedPosition,
  flushMovedPosition,
  resetMoveSaveState,
  type RestoreRecord,
  type MiniResizePayload,
} from '../utils/miniWindowState'

/** 正常模式的最小尺寸，需与 tauri.conf.json 保持一致 */
const NORMAL_MIN_SIZE = { width: 1080, height: 700 }
/** 隐藏/未显示窗口（尤其 macOS WKWebView）不会触发 rAF，等待两帧需带超时兜底 */
const FRAME_SETTLE_TIMEOUT_MS = 80

function waitForTwoFramesOrTimeout(timeoutMs = FRAME_SETTLE_TIMEOUT_MS): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    let timer = 0
    const finish = () => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      resolve()
    }
    timer = window.setTimeout(finish, timeoutMs)
    if (typeof requestAnimationFrame !== 'function') {
      finish()
      return
    }
    requestAnimationFrame(() => requestAnimationFrame(finish))
  })
}

async function readMonitorWorkAreas(): Promise<WorkAreaRect[]> {
  try {
    const mod = (await import('@tauri-apps/api/window')) as unknown as {
      availableMonitors?: () => Promise<Array<{ workArea?: WorkAreaRect; scaleFactor?: number }>>
    }
    if (typeof mod.availableMonitors !== 'function') return []
    const monitors = await mod.availableMonitors()
    return (monitors ?? [])
      .map((monitor): WorkAreaRect | null => {
        const area = monitor?.workArea
        if (
          !area ||
          !Number.isFinite(area.position?.x) ||
          !Number.isFinite(area.position?.y) ||
          !Number.isFinite(area.size?.width) ||
          !Number.isFinite(area.size?.height)
        ) {
          return null
        }
        const scaleFactor = Number((monitor as { scaleFactor?: unknown })?.scaleFactor)
        return {
          position: { x: area.position.x, y: area.position.y },
          size: { width: area.size.width, height: area.size.height },
          ...(Number.isFinite(scaleFactor) && scaleFactor > 0 ? { scaleFactor } : {}),
        }
      })
      .filter((area): area is WorkAreaRect => Boolean(area))
  } catch {
    return []
  }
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
    await invokeRaw<boolean>('ensure_window_resizable_state')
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
    await invokeRaw<boolean>('prepare_mini_window')
  } catch (e) {
    console.error('进入 mini 前退出全屏/最大化失败:', e)
  }
}

/**
 * Windows mini 窗口透明表面切换。
 *
 * Windows 无边框窗口开启原生阴影时，系统会在自绘内容外再套一层 1px 外框 + 系统圆角；
 * 进入 mini 先关闭阴影并开启透明表面，让专辑框自身的 16px 圆角成为唯一外边缘；
 * 退出时恢复系统阴影与不透明底色。macOS / Linux 该命令为空操作。
 *
 * 必须在 setSize 之前切换：关闭阴影会去掉隐藏边框，若在 setSize 之后切换，
 * 窗口客户区会突然扩张 8px/边，破坏 mini 的 1:1 尺寸与位置。
 */
async function setWindowsMiniSurface(active: boolean): Promise<void> {
  try {
    await invokeRaw<void>('set_windows_mini_surface', { active })
  } catch (e) {
    console.error(active ? '进入 mini 开启透明表面失败:' : '退出 mini 恢复窗口表面失败:', e)
  }
}

/**
 * 查询窗口是否处于系统全屏 / 最大化。
 * mini 模式不支持全屏：Windows 点击全屏 / 最大化后前端据此自动切回主模式。
 */
async function isWindowFullscreenOrMaximized(): Promise<boolean> {
  try {
    return await invokeRaw<boolean>('is_window_fullscreen_or_maximized')
  } catch (e) {
    console.error('检测窗口全屏/最大化状态失败:', e)
    return false
  }
}

/**
 * mini 模式下的窗口形态切换：
 * - 窗口缩成一张专辑图的大小，并把最小尺寸限制放宽（否则 1080×700 的下限会挡住缩小）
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
 * 几何/状态判定见 `utils/miniWindowGeometry.ts` 与 `utils/miniWindowState.ts`。
 */
export interface MiniWindowState {
  /** 窗口已经真正缩成 mini 正方形（setSize 已生效）：此时才挂载 mini 专辑图，避免先显示超大封面 */
  miniReady: boolean
  /** 退出 mini 后窗口已经恢复到正常尺寸：此时才播放入场动画，避免在 320px 小窗里先渲染再被拉大 */
  normalReady: boolean
  /** 启动即 Mini：隐藏创建的窗口已完成读取保存尺寸/位置并落位（调用方可以安全 show，不会在中间闪现再跳走） */
  initialMiniFrameReady: boolean
}

export function useMiniWindow(
  miniMode: boolean,
  onAutoExit?: () => void,
  options?: {
    nativeMode?: boolean
    initialMini?: boolean
    /** 退出 Mini 恢复主窗前上报方向性入场锚点（窗口 API 不可用 / 兜底居中时传 null） */
    onExitMotion?: (motion: MiniExitMotion | null) => void
  }
): MiniWindowState {
  const nativeMode = options?.nativeMode ?? false
  const initialMini = options?.initialMini ?? false
  const onExitMotionRef = useRef(options?.onExitMotion)
  onExitMotionRef.current = options?.onExitMotion
  const restoreRef = useRef<RestoreRecord | null>(null)
  // 启动即 Mini（窗口配置本身就是小窗）：退出时没有进入前的大窗口记录，
  // 用兜底 1200×750 恢复并在尺寸生效后居中。
  const centerOnRestoreRef = useRef(false)
  const autoExitRef = useRef(onAutoExit)
  autoExitRef.current = onAutoExit
  const [miniReady, setMiniReady] = useState(false)
  const [normalReady, setNormalReady] = useState(true)
  const [initialMiniFrameReady, setInitialMiniFrameReady] = useState(false)
  const queueOpen = useMiniQueueStore((s) => s.open)
  const queueOpenRef = useRef(queueOpen)
  queueOpenRef.current = queueOpen
  const lastQueueOpenRef = useRef<boolean | null>(null)
  const queueAutoShiftRef = useRef<{
    original: MiniWindowPosition
    shifted: MiniWindowPosition
  } | null>(null)

  // 换态的这一帧就先把就绪标记置回 false（layout effect 在绘制前同步执行），
  // 防止正常界面在窗口还处于 320px / 或 mini 专辑图在旧大窗口里闪一帧
  useLayoutEffect(() => {
    if (nativeMode) {
      // 原生 SwiftUI Mini 由独立 NSPanel 展示，主窗口只隐藏/恢复，不做缩窗；两层随时就绪
      setMiniReady(true)
      setNormalReady(true)
      return
    }
    // 启动即 Mini：窗口按配置已经是小窗形态，首帧就可以直接挂载专辑图；
    // 退出时 restoreRef 已存在，仍走正常恢复流程并等待 normalReady 再挂载主界面。
    if (initialMini && miniMode && !restoreRef.current) {
      setMiniReady(true)
      setNormalReady(true)
      return
    }
    const flags = deriveReadyFlags(miniMode, Boolean(restoreRef.current))
    setMiniReady(flags.miniReady)
    setNormalReady(flags.normalReady)
  }, [miniMode, nativeMode, initialMini])

  // 透明背景只在 mini 窗口已缩好且 mini 层即将挂载时启用；
  // 缩小 / 恢复过程中的过渡帧保持不透明表面色，避免圆角外提前透出桌面闪烁
  useEffect(() => {
    const active = !nativeMode && miniMode && miniReady
    document.documentElement.classList.toggle('mini-mode', active)
    return () => {
      if (active) document.documentElement.classList.remove('mini-mode')
    }
  }, [miniMode, miniReady, nativeMode])

  // 启动自检一次：即使历史版本曾把窗口 resizeIncrements 弄坏，也能在打开时直接修复
  useEffect(() => {
    void ensureWindowResizable()
  }, [])

  useEffect(() => {
    const win = getCurrentWindow()
    let cancelled = false
    let cleanupResize: (() => void) | null = null
    let cleanupMoved: (() => void) | null = null

    if (nativeMode) {
      // 原生 SwiftUI Mini：主窗口由 useNativeMiniBridge 隐藏/恢复，不缩主窗口、不改窗口约束
      restoreRef.current = null
      return
    }

    if (miniMode) {
      // 启动即 Mini 时先同步写入恢复记录：即使首帧后立刻触发退出，也不会漏掉退出恢复流程
      if (initialMini) {
        restoreRef.current = { ...FALLBACK_RESTORE_SIZE }
        centerOnRestoreRef.current = true
      }
      void (async () => {
        try {
          let factor = 1
          if (!initialMini) {
            // 全屏 / 最大化时先退出并等窗口稳定，再记录尺寸，避免 mini 直接 setSize 触发平台 bug
            await prepareWindowForMini()
            if (cancelled) return

            // 先记下主界面的位置和尺寸，退出 mini 时原样恢复（innerSize 是物理像素，除以缩放得到逻辑像素）
            // 位置用物理像素保存：按原位置先移动再放大，避免 mini 在右侧时大窗口被系统整体挤到左边
            const [size, factorRaw, mainPos] = await Promise.all([
              win.innerSize(),
              win.scaleFactor(),
              typeof win.outerPosition === 'function'
                ? win.outerPosition().catch(() => null)
                : Promise.resolve(null),
            ])
            if (cancelled) return
            factor = factorRaw
            // 任何非有限 / 非正数都绝不能传给 setSize，否则会把窗口 frame 算成 NaN
            const logicalWidth = factor > 0 ? size.width / factor : NaN
            const logicalHeight = factor > 0 ? size.height / factor : NaN
            restoreRef.current = buildRestoreRecord({
              logicalWidth,
              logicalHeight,
              mainPos: isValidPosition(mainPos)
                ? { x: Number(mainPos?.x), y: Number(mainPos?.y) }
                : null,
            })
          } else {
            // 启动即 Mini 不需要先退出全屏/最大化；只取缩放系数，供恢复 mini 位置时换算工作区使用
            try {
              const scaleFactor = await win.scaleFactor()
              if (Number.isFinite(scaleFactor) && scaleFactor > 0) factor = scaleFactor
            } catch {
              // 读取失败时按 1 处理
            }
            if (cancelled) return
          }
          // 关闭系统原生边缘缩放 + 放宽最小尺寸：mini 模式改用视图内的 8 个正方形等比缩放热区，
          // 避免系统拖拽过程中先出现长方形窗口再被拉回 1:1。几项互不依赖，并行发出减少 IPC 等待。
          await Promise.all([
            win.setResizable(false).catch((e) => {
              console.error('进入 mini 模式关闭原生窗口缩放失败:', e)
            }),
            // macOS：禁用绿键（置灰），Windows：关闭最大化样式，Mini 不提供系统最大化；
            // 退出 Mini 进入歌词时再恢复，避免拖动 Mini 贴边被系统最大化/平铺。
            win.setMaximizable(false).catch((e) => {
              console.error('进入 mini 模式禁用最大化失败:', e)
            }),
            win
              .setMinSize(new LogicalSize(MINI_MIN_WINDOW_SIZE, MINI_MIN_WINDOW_SIZE))
              .catch((e) => {
                console.error('进入 mini 模式放宽最小尺寸失败:', e)
              }),
            // 系统层同时封顶 800×800：即使平台未遵守 setResizable(false)（例如系统边缘拖拽 /
            // 标题栏缩放），原生 NSWindow / Win32 也会拒绝超过上限的尺寸，前端 onResized 再负责拉回 1:1。
            win
              .setMaxSize(
                new LogicalSize(
                  MINI_MAX_WINDOW_SIZE,
                  getMiniWindowHeight(MINI_MAX_WINDOW_SIZE, true)
                )
              )
              .catch((e) => {
                console.error('进入 mini 模式设置最大尺寸失败:', e)
              }),
          ])
          // 每次 await 后都重新确认没被退出流程取消，避免迟到的旧进入流程覆盖恢复后的窗口约束
          if (cancelled) return
          // 先关闭 Windows 原生阴影再缩窗，setSize 才能按无隐藏边框的客户区精确落到 1:1 尺寸
          await setWindowsMiniSurface(true)
          if (cancelled) return
          // 与 macOS 测试10一致：每次进入 mini 都从最小尺寸 240 打开，用户需要更大时自行拖拽放大
          const miniSize = MINI_MIN_WINDOW_SIZE
          const initialQueueOpen = useMiniQueueStore.getState().open
          await win.setSize(
            new LogicalSize(miniSize, getMiniWindowHeight(miniSize, initialQueueOpen))
          )
          // 若等待期间已退出 mini，交给退出分支恢复，绝不能再用旧尺寸覆盖
          if (cancelled) return

          // 恢复上次记住的 mini 位置：与主界面位置解耦，不再受当前主窗口停靠位置影响
          const savedPos = readSavedMiniPosition()
          if (savedPos && typeof win.setPosition === 'function') {
            const areas = await readMonitorWorkAreas()
            const safePos = clampSavedPosition({
              position: savedPos,
              sideLogical: miniSize,
              scaleFactor: Number.isFinite(factor) && factor > 0 ? factor : 1,
              extraHeightLogical: initialQueueOpen ? MINI_QUEUE_EXTENT : 0,
              workAreas: areas,
            })
            if (cancelled) return
            try {
              await win.setPosition(
                new PhysicalPosition(Math.round(safePos.x), Math.round(safePos.y))
              )
            } catch (e) {
              console.error('进入 mini 模式恢复窗口位置失败:', e)
            }
            if (cancelled) return
          } else if (initialMini) {
            // 启动即 Mini 且没有保存过位置：Windows 的隐藏启动窗口按配置先居中创建，
            // 这里反推出「从主界面进入 mini」时的正常落点（居中主窗口的左上角），
            // 再按工作区夹回屏幕内，避免首开小窗固定停在屏幕中央。
            try {
              if (
                typeof win.center === 'function' &&
                typeof win.outerPosition === 'function' &&
                typeof win.setPosition === 'function'
              ) {
                await win.center()
                if (cancelled) return
                const centered = await win.outerPosition()
                if (cancelled) return
                if (isValidPosition(centered)) {
                  const areas = await readMonitorWorkAreas()
                  if (cancelled) return
                  const target = computeInitialMiniPosition({
                    centeredMini: { x: Number(centered.x), y: Number(centered.y) },
                    miniSideLogical: miniSize,
                    mainSizeLogical: FALLBACK_RESTORE_SIZE,
                    scaleFactor: factor,
                    extraHeightLogical: initialQueueOpen ? MINI_QUEUE_EXTENT : 0,
                    workAreas: areas,
                  })
                  await win.setPosition(new PhysicalPosition(target.x, target.y))
                }
              }
            } catch (e) {
              console.error('首次启动定位 mini 窗口失败:', e)
            }
            if (cancelled) return
          }
          // 非启动即 Mini 且无保存位置：保持主窗口原左上角不移动，
          // 与历史「从主界面缩成 mini」的行为一致。

          // 窗口尺寸真正生效后再标记就绪：App 只在这之后挂载 mini 专辑图
          document.documentElement.classList.add('mini-mode')
          setMiniReady(true)
          // 启动即 Mini 的窗口在 native 配置里是隐藏创建的：等尺寸/位置全部落位、
          // 且 WebView 消化完新视口两帧后再通知调用方 show，避免任何中间位置闪现。
          if (initialMini) {
            await waitForTwoFramesOrTimeout()
            if (!cancelled) setInitialMiniFrameReady(true)
          }
          void ensureWindowResizable()

          if (typeof win.onResized !== 'function') return
          let enforcerState = createResizeEnforcerState()
          let quietTimer: number | null = null

          const applySquare = async (payload: MiniResizePayload) => {
            if (cancelled || !isValidSize(payload.width, payload.height)) return
            let autoExited = false
            try {
              const scale = await win.scaleFactor()
              if (cancelled || !(scale > 0) || !Number.isFinite(scale)) return
              const logical = toLogicalSize(payload, scale)
              if (!logical) return
              const decision = classifyMiniResize({
                logicalWidth: logical.width,
                logicalHeight: logical.height,
                queueOpen: queueOpenRef.current,
              })
              // 超出上限或窗口形状不符合「专辑框(+队列面板)」都可能是系统全屏/最大化
              // （小屏幕高缩放下宽度可能不到 800，因此不能只看上限）：mini 不支持全屏，命中后切回主模式
              if (decision.looksFullscreen) {
                const fullscreenOrMaximized = await isWindowFullscreenOrMaximized()
                if (cancelled) return
                if (fullscreenOrMaximized) {
                  autoExited = true
                  enforcerState = resetResizeEnforcerState()
                  autoExitRef.current?.()
                  return
                }
              }
              if (decision.shouldEnforce) {
                if (!isValidSize(decision.targetSide, decision.targetHeight)) return
                await win.setSize(new LogicalSize(decision.targetSide, decision.targetHeight))
              }
            } catch (e) {
              console.error('mini 模式保持正方形窗口失败:', e)
            } finally {
              if (!cancelled && !autoExited) {
                // 拉回后留一小段静默期，期间到达的最新 resize 值排队到静默期结束再处理，
                // 既不会陷入「setSize → resize → 再 setSize」的抖动，也不会丢掉最后一次拖拽
                quietTimer = window.setTimeout(() => {
                  quietTimer = null
                  const released = releaseResizeEnforcer(enforcerState)
                  enforcerState = released.state
                  const next = released.nextPayload
                  if (cancelled || !next) return
                  const transition = requestResizeEnforcement(enforcerState, next)
                  enforcerState = transition.state
                  if (transition.shouldApply) void applySquare(next)
                }, MINI_SQUARE_QUIET_MS)
              } else {
                enforcerState = resetResizeEnforcerState()
              }
            }
          }

          const unlisten = await win.onResized((event) => {
            const transition = requestResizeEnforcement(enforcerState, event.payload)
            enforcerState = transition.state
            if (transition.shouldApply) void applySquare(event.payload)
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
            enforcerState = resetResizeEnforcerState()
            void unlisten()
          }

          // 用户拖动 mini（或边缘缩放带动位置变化）时，把停靠位置记下来，下次进入 mini 延续
          if (typeof win.onMoved === 'function') {
            let moveSaveState = createMoveSaveState()
            let moveSaveTimer: number | null = null
            const flushMoved = () => {
              if (moveSaveTimer !== null) {
                window.clearTimeout(moveSaveTimer)
                moveSaveTimer = null
              }
              const flushed = flushMovedPosition(moveSaveState)
              moveSaveState = flushed.state
              if (flushed.position) saveMiniPosition(flushed.position)
            }
            const unlistenMoved = await win.onMoved((event) => {
              if (cancelled) return
              const queued = queueMovedPosition(moveSaveState, event?.payload)
              moveSaveState = queued.state
              if (!queued.shouldReschedule) return
              if (moveSaveTimer !== null) window.clearTimeout(moveSaveTimer)
              moveSaveTimer = window.setTimeout(flushMoved, MINI_MOVE_SAVE_THROTTLE_MS)
            })
            if (cancelled) {
              void unlistenMoved()
              return
            }
            cleanupMoved = () => {
              flushMoved()
              moveSaveState = resetMoveSaveState()
              void unlistenMoved()
            }
          }
        } catch (e) {
          if (!cancelled) console.error('进入 mini 模式调整窗口失败:', e)
        }
      })()
      return () => {
        cancelled = true
        cleanupResize?.()
        cleanupMoved?.()
      }
    }

    const restore = restoreRef.current
    if (!restore) {
      setNormalReady(true)
      return
    }
    restoreRef.current = null
    const safeRestore = selectSafeRestore(restore)

    void (async () => {
      try {
        // 在窗口还处于 Mini 形态时读取其位置/尺寸，结合进入前记录的主窗几何计算方向性展开锚点；
        // 必须在 setWindowsMiniSurface / setSize 之前读取，否则 Mini 坐标已经被恢复流程改掉。
        let exitMotion: MiniExitMotion | null = null
        try {
          if (
            !centerOnRestoreRef.current &&
            typeof win.outerPosition === 'function' &&
            typeof win.outerSize === 'function'
          ) {
            const rawScale = typeof win.scaleFactor === 'function' ? await win.scaleFactor() : 1
            const scale = Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1
            const [miniPos, miniSize] = await Promise.all([win.outerPosition(), win.outerSize()])
            exitMotion = computeMiniExitMotion({
              mini: {
                x: miniPos.x,
                y: miniPos.y,
                width: miniSize.width,
                height: miniSize.height,
              },
              main: {
                x: Number(safeRestore.x),
                y: Number(safeRestore.y),
                width: Number(safeRestore.width) * scale,
                height: Number(safeRestore.height) * scale,
              },
              // Tauri outerPosition / outerSize 的全局坐标原点在左上角、y 向下
              yAxis: 'down',
            })
          }
        } catch (e) {
          exitMotion = null
          console.warn('读取 Mini 退出过渡几何失败，回退居中入场:', e)
        }
        if (!cancelled) onExitMotionRef.current?.(exitMotion)
        if (cancelled) return
        // 先恢复原生阴影 / 不透明表面，再按正常窗口约束恢复尺寸与位置
        await setWindowsMiniSurface(false)
        if (cancelled) return
        // 如果在 mini 期间窗口被系统最大化 / 全屏（例如在进入 mini 前处于最大化），
        // 必须先退出全屏/最大化，否则直接 setSize 恢复尺寸不会生效
        await prepareWindowForMini()
        if (cancelled) return
        // 恢复原生缩放 / 正常最小尺寸 / 移回主界面原位置互不依赖，并行发出：
        // 先移回再放大（反过来 mini 在右侧时大窗口会被系统挤左），但约束与移动可同一轮完成。
        const restoreConstraints = Promise.all([
          win.setResizable(true).catch((e) => {
            console.error('退出 mini 模式恢复原生窗口缩放失败:', e)
          }),
          win.setMaximizable(true).catch((e) => {
            console.error('退出 mini 模式恢复最大化失败:', e)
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
        const restorePosition =
          isValidPosition({ x: safeRestore.x, y: safeRestore.y }) &&
          typeof win.setPosition === 'function'
            ? win
                .setPosition(
                  new PhysicalPosition(
                    Math.round(Number(safeRestore.x)),
                    Math.round(Number(safeRestore.y))
                  )
                )
                .catch((e) => {
                  console.error('退出 mini 模式恢复窗口位置失败:', e)
                })
            : Promise.resolve()
        await Promise.all([restoreConstraints, restorePosition])
        // 若恢复途中用户又点了进入 mini，后续恢复步骤必须让位给新的进入流程
        if (cancelled) return
        try {
          await win.setSize(
            new LogicalSize(Math.round(safeRestore.width), Math.round(safeRestore.height))
          )
          if (!cancelled && centerOnRestoreRef.current && typeof win.center === 'function') {
            await win.center()
            centerOnRestoreRef.current = false
          }
        } catch (e) {
          console.error('退出 mini 模式恢复窗口失败:', e)
        }
      } finally {
        // 窗口尺寸恢复完成（或失败）后，再等两帧让 WebKit 消化新视口尺寸，然后才放行正常界面入场：
        // 正常层此时已经在 hidden 状态挂载好，避免在 320px 小窗里先布局一帧再被拉大。
        if (!cancelled) {
          await waitForTwoFramesOrTimeout()
          if (!cancelled) setNormalReady(true)
        }
        // 退出 mini 后自检一次，确保窗口能继续自由缩放（macOS 上修复 resizeIncrements）
        void ensureWindowResizable()
      }
    })()

    return () => {
      cancelled = true
    }
  }, [miniMode, nativeMode, initialMini])

  // 运行中打开/关闭「正在播放」列表：只在窗口高度上增减面板区域，宽度（专辑框边长）保持不变。
  // 首次进入 mini 由上面的进入流程直接按当前队列状态计算高度，这里跳过首帧。
  useEffect(() => {
    if (nativeMode || !miniMode || !miniReady) {
      lastQueueOpenRef.current = null
      queueAutoShiftRef.current = null
      return
    }
    if (lastQueueOpenRef.current === null) {
      lastQueueOpenRef.current = queueOpen
      return
    }
    if (lastQueueOpenRef.current === queueOpen) return
    lastQueueOpenRef.current = queueOpen
    let cancelled = false
    void (async () => {
      try {
        const win = getCurrentWindow()
        const [size, scale] = await Promise.all([win.innerSize(), win.scaleFactor()])
        const target = deriveQueueResizeTarget({
          physicalWidth: size.width,
          physicalHeight: size.height,
          scale,
          queueOpen,
        })
        if (!target || cancelled) return
        const { side, targetHeight } = target
        if (queueOpen) {
          // 列表向下展开：若 mini 贴着屏幕底部，先把窗口上移到能完整显示列表的位置
          const areas = await readMonitorWorkAreas()
          const position =
            typeof win.outerPosition === 'function'
              ? await win.outerPosition().catch(() => null)
              : null
          if (cancelled) return
          if (areas.length > 0 && isValidPosition(position)) {
            const original = {
              x: Math.round(Number(position?.x)),
              y: Math.round(Number(position?.y)),
            }
            const shifted = computeExpandedShift({
              original,
              side,
              targetHeight,
              scale,
              workAreas: areas,
            })
            if (shifted && typeof win.setPosition === 'function') {
              await win.setPosition(new PhysicalPosition(shifted.x, shifted.y))
              if (cancelled) return
              queueAutoShiftRef.current = { original, shifted }
            }
          }
          await win.setSize(new LogicalSize(side, targetHeight))
        } else {
          await win.setSize(new LogicalSize(side, targetHeight))
          const shift = queueAutoShiftRef.current
          queueAutoShiftRef.current = null
          if (
            shift &&
            typeof win.outerPosition === 'function' &&
            typeof win.setPosition === 'function'
          ) {
            const current = await win.outerPosition().catch(() => null)
            if (shouldRestoreAfterCollapse({ current, shift })) {
              await win.setPosition(
                new PhysicalPosition(Math.round(shift.original.x), Math.round(shift.original.y))
              )
            }
          }
        }
      } catch (e) {
        console.error('[mini] 调整正在播放列表窗口高度失败:', e)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [queueOpen, miniMode, miniReady, nativeMode])

  if (nativeMode) {
    return { miniReady: true, normalReady: true, initialMiniFrameReady: true }
  }
  const miniWindowState: MiniWindowState = {
    miniReady,
    normalReady,
    initialMiniFrameReady,
  }
  return miniWindowState
}
