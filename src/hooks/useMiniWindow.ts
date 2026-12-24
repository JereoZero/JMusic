import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { LogicalSize, PhysicalPosition } from '@tauri-apps/api/dpi'
import { useMiniQueueStore } from '../stores/miniQueueStore'

/** mini 模式窗口边长（逻辑像素）：一整张专辑图的大小 */
export const MINI_WINDOW_SIZE = 320

/** mini 模式窗口最小边长：要容纳底部 5 个悬浮按钮（随机 / 上一首 / 播放 / 下一首 / 喜欢） */
export const MINI_MIN_WINDOW_SIZE = 240

/** mini 模式窗口最大边长：超过后封面会撑得过大且容易和系统全屏/最大化混淆，统一封顶 */
export const MINI_MAX_WINDOW_SIZE = 800

/** 记住用户上次调整后的 mini 正方形边长（逻辑像素），下次进入 mini 直接沿用 */
export const MINI_SIZE_STORAGE_KEY = 'jlocal:mini-window-size'

/** mini「正在播放」列表面板固定在专辑框下方：面板高 260 + 间距 8 = 窗口额外高度 268（逻辑像素） */
export const MINI_QUEUE_PANEL_HEIGHT = 260
export const MINI_QUEUE_GAP = 8
export const MINI_QUEUE_EXTENT = MINI_QUEUE_PANEL_HEIGHT + MINI_QUEUE_GAP

/** 队列打开时窗口不是正方形，而是「正方形专辑框 + 下方列表面板」 */
export function getMiniWindowHeight(side: number, queueOpen: boolean): number {
  return side + (queueOpen ? MINI_QUEUE_EXTENT : 0)
}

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

/** 记住 mini 窗口上次停靠的左上角（物理像素，跨显示器/DPI 用物理坐标更准确） */
export const MINI_POSITION_STORAGE_KEY = 'jlocal:mini-window-position'

export interface MiniWindowPosition {
  x: number
  y: number
}

export function readSavedMiniPosition(): MiniWindowPosition | null {
  try {
    const raw = localStorage.getItem(MINI_POSITION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown } | null
    if (!parsed) return null
    const x = Number(parsed.x)
    const y = Number(parsed.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null
    return { x: Math.round(x), y: Math.round(y) }
  } catch {
    return null
  }
}

export function saveMiniPosition(position: MiniWindowPosition): void {
  if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) return
  try {
    localStorage.setItem(
      MINI_POSITION_STORAGE_KEY,
      JSON.stringify({ x: Math.round(position.x), y: Math.round(position.y) })
    )
  } catch {
    // localStorage 不可用时忽略，仅影响下次进入 mini 的初始位置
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

function isValidPosition(position: { x?: unknown; y?: unknown } | null | undefined): boolean {
  return Boolean(
    position && Number.isFinite(Number(position.x)) && Number.isFinite(Number(position.y))
  )
}

interface WorkAreaRect {
  position: { x: number; y: number }
  size: { width: number; height: number }
}

/**
 * 把窗口左上角夹回显示器可用区域（纯函数，便于测试）。
 * 只要窗口与某个显示器工作区仍有足够重叠就保持原位置；完全离屏时移动到最近显示器。
 */
export function clampPositionToWorkAreas(
  position: MiniWindowPosition,
  windowWidth: number,
  windowHeight: number,
  workAreas: WorkAreaRect[]
): MiniWindowPosition {
  if (workAreas.length === 0) return position
  const visible = 48
  const intersects = workAreas.some(
    (area) =>
      position.x + windowWidth > area.position.x + visible &&
      position.x < area.position.x + area.size.width - visible &&
      position.y + windowHeight > area.position.y + visible &&
      position.y < area.position.y + area.size.height - visible
  )
  if (intersects) return position

  const centerX = position.x + windowWidth / 2
  const centerY = position.y + windowHeight / 2
  let nearest = workAreas[0]
  let nearestDistance = Infinity
  for (const area of workAreas) {
    const dx = centerX - (area.position.x + area.size.width / 2)
    const dy = centerY - (area.position.y + area.size.height / 2)
    const distance = dx * dx + dy * dy
    if (distance < nearestDistance) {
      nearestDistance = distance
      nearest = area
    }
  }
  const maxX =
    nearest.position.x + Math.max(0, nearest.size.width - Math.min(windowWidth, nearest.size.width))
  const maxY =
    nearest.position.y +
    Math.max(0, nearest.size.height - Math.min(windowHeight, nearest.size.height))
  return {
    x: Math.round(Math.min(Math.max(position.x, nearest.position.x), maxX)),
    y: Math.round(Math.min(Math.max(position.y, nearest.position.y), maxY)),
  }
}

/**
 * 防止上次保存的 mini 位置落在已拔掉的显示器上：读取当前所有显示器工作区做一次夹取。
 * 使用动态导入，测试里没有 availableMonitors 时直接保持原位置。
 */
async function readMonitorWorkAreas(): Promise<WorkAreaRect[]> {
  try {
    const mod = (await import('@tauri-apps/api/window')) as unknown as {
      availableMonitors?: () => Promise<Array<{ workArea?: WorkAreaRect }>>
    }
    if (typeof mod.availableMonitors !== 'function') return []
    const monitors = await mod.availableMonitors()
    return (monitors ?? [])
      .map((monitor) => monitor?.workArea)
      .filter((area): area is WorkAreaRect =>
        Boolean(
          area &&
          Number.isFinite(area.position?.x) &&
          Number.isFinite(area.position?.y) &&
          Number.isFinite(area.size?.width) &&
          Number.isFinite(area.size?.height)
        )
      )
  } catch {
    return []
  }
}

/**
 * 窗口展开后若探出当前显示器底部，向上夹回可用工作区（纯函数，便于测试）。
 * 例如 mini 窗口停在屏幕右下角，打开下方「正在播放」列表时自动上移。
 */
export function clampExpandedWindowToWorkAreas(
  position: MiniWindowPosition,
  widthPhysical: number,
  heightPhysical: number,
  workAreas: WorkAreaRect[]
): MiniWindowPosition {
  if (workAreas.length === 0) return position
  const area =
    workAreas.find(
      (item) =>
        position.x >= item.position.x &&
        position.x < item.position.x + item.size.width &&
        position.y >= item.position.y &&
        position.y < item.position.y + item.size.height
    ) ?? workAreas[0]
  const maxX = area.position.x + Math.max(0, area.size.width - widthPhysical)
  const maxY = area.position.y + Math.max(0, area.size.height - heightPhysical)
  return {
    x: Math.round(Math.min(Math.max(position.x, area.position.x), maxX)),
    y: Math.round(Math.min(Math.max(position.y, area.position.y), maxY)),
  }
}

async function ensurePositionVisible(
  position: MiniWindowPosition,
  sideLogical: number,
  scaleFactor: number,
  extraHeightLogical = 0
): Promise<MiniWindowPosition> {
  const workAreas = await readMonitorWorkAreas()
  if (workAreas.length === 0) return position
  const scale = scaleFactor > 0 && Number.isFinite(scaleFactor) ? scaleFactor : 1
  const sidePhysical = Math.max(1, Math.round(sideLogical * scale))
  if (extraHeightLogical > 0) {
    const heightPhysical = Math.max(1, Math.round((sideLogical + extraHeightLogical) * scale))
    return clampExpandedWindowToWorkAreas(position, sidePhysical, heightPhysical, workAreas)
  }
  return clampPositionToWorkAreas(position, sidePhysical, sidePhysical, workAreas)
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
  const restoreRef = useRef<{
    width: number
    height: number
    x?: number
    y?: number
  } | null>(null)
  const autoExitRef = useRef(onAutoExit)
  autoExitRef.current = onAutoExit
  const [miniReady, setMiniReady] = useState(false)
  const [normalReady, setNormalReady] = useState(true)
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
    if (miniMode) {
      setMiniReady(false)
      // 进入 mini 时一并把 normalReady 置回 false，退出回到 normal 的首帧就不会误判为已就绪而提前播动画
      setNormalReady(false)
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
    let cleanupMoved: (() => void) | null = null

    if (miniMode) {
      void (async () => {
        try {
          // 全屏 / 最大化时先退出并等窗口稳定，再记录尺寸，避免 mini 直接 setSize 触发平台 bug
          await prepareWindowForMini()
          if (cancelled) return

          // 先记下主界面的位置和尺寸，退出 mini 时原样恢复（innerSize 是物理像素，除以缩放得到逻辑像素）
          // 位置用物理像素保存：按原位置先移动再放大，避免 mini 在右侧时大窗口被系统整体挤到左边
          const [size, factor, mainPos] = await Promise.all([
            win.innerSize(),
            win.scaleFactor(),
            typeof win.outerPosition === 'function'
              ? win.outerPosition().catch(() => null)
              : Promise.resolve(null),
          ])
          if (cancelled) return
          // 任何非有限 / 非正数都绝不能传给 setSize，否则会把窗口 frame 算成 NaN
          const logicalWidth = factor > 0 ? size.width / factor : NaN
          const logicalHeight = factor > 0 ? size.height / factor : NaN
          restoreRef.current = isValidSize(logicalWidth, logicalHeight)
            ? {
                width: Math.round(logicalWidth),
                height: Math.round(logicalHeight),
                ...(isValidPosition(mainPos)
                  ? { x: Math.round(Number(mainPos?.x)), y: Math.round(Number(mainPos?.y)) }
                  : {}),
              }
            : { ...FALLBACK_RESTORE_SIZE }
          // 关闭系统原生边缘缩放 + 放宽最小尺寸：mini 模式改用视图内的 8 个正方形等比缩放热区，
          // 避免系统拖拽过程中先出现长方形窗口再被拉回 1:1。几项互不依赖，并行发出减少 IPC 等待。
          await Promise.all([
            win.setResizable(false).catch((e) => {
              console.error('进入 mini 模式关闭原生窗口缩放失败:', e)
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
          const miniSize = readSavedMiniSize()
          const initialQueueOpen = useMiniQueueStore.getState().open
          await win.setSize(
            new LogicalSize(miniSize, getMiniWindowHeight(miniSize, initialQueueOpen))
          )
          // 若等待期间已退出 mini，交给退出分支恢复，绝不能再用旧尺寸覆盖
          if (cancelled) return

          // 恢复上次记住的 mini 位置：与主界面位置解耦，不再受当前主窗口停靠位置影响
          const savedPos = readSavedMiniPosition()
          if (savedPos && typeof win.setPosition === 'function') {
            const scale = factor > 0 && Number.isFinite(factor) ? factor : 1
            const safePos = await ensurePositionVisible(
              savedPos,
              miniSize,
              scale,
              initialQueueOpen ? MINI_QUEUE_EXTENT : 0
            )
            if (cancelled) return
            try {
              await win.setPosition(
                new PhysicalPosition(Math.round(safePos.x), Math.round(safePos.y))
              )
            } catch (e) {
              console.error('进入 mini 模式恢复窗口位置失败:', e)
            }
            if (cancelled) return
          }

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
              const queueExtent = queueOpenRef.current ? MINI_QUEUE_EXTENT : 0
              const expectedHeight = w + queueExtent
              const maxHeight = MINI_MAX_WINDOW_SIZE + queueExtent
              // 超出上限或窗口形状不符合「专辑框(+队列面板)」都可能是系统全屏/最大化
              // （小屏幕高缩放下宽度可能不到 800，因此不能只看上限）：mini 不支持全屏，命中后切回主模式
              const mayBeSystemFullscreen =
                w > MINI_MAX_WINDOW_SIZE + 0.5 ||
                h > maxHeight + 0.5 ||
                Math.abs(h - expectedHeight) >= 1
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
              const exceedsMax = w > MINI_MAX_WINDOW_SIZE + 0.5 || h > maxHeight + 0.5
              if (Math.abs(h - expectedHeight) >= 1 || exceedsMax) {
                const side = Math.round(
                  Math.min(
                    MINI_MAX_WINDOW_SIZE,
                    Math.max(queueOpenRef.current ? w : Math.max(w, h), MINI_MIN_WINDOW_SIZE)
                  )
                )
                const targetHeight = getMiniWindowHeight(side, queueOpenRef.current)
                if (!isValidSize(side, targetHeight)) return
                await win.setSize(new LogicalSize(side, targetHeight))
                if (!cancelled) saveMiniSize(side)
              } else {
                // 形状正确且未超上限：记下用户拖到的专辑边长，下次进入 mini 沿用
                saveMiniSize(
                  Math.min(MINI_MAX_WINDOW_SIZE, Math.round(Math.max(w, MINI_MIN_WINDOW_SIZE)))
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

          // 用户拖动 mini（或边缘缩放带动位置变化）时，把停靠位置记下来，下次进入 mini 延续
          if (typeof win.onMoved === 'function') {
            let pendingPos: MiniWindowPosition | null = null
            let moveSaveTimer: number | null = null
            const flushMoved = () => {
              if (moveSaveTimer !== null) {
                window.clearTimeout(moveSaveTimer)
                moveSaveTimer = null
              }
              if (!pendingPos) return
              saveMiniPosition(pendingPos)
              pendingPos = null
            }
            const unlistenMoved = await win.onMoved((event) => {
              if (cancelled) return
              const payload = event?.payload
              if (!isValidPosition(payload)) return
              pendingPos = { x: Math.round(Number(payload?.x)), y: Math.round(Number(payload?.y)) }
              if (moveSaveTimer !== null) window.clearTimeout(moveSaveTimer)
              moveSaveTimer = window.setTimeout(flushMoved, 120)
            })
            if (cancelled) {
              void unlistenMoved()
              return
            }
            cleanupMoved = () => {
              flushMoved()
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
    const safeRestore: { width: number; height: number; x?: number; y?: number } = isValidSize(
      restore.width,
      restore.height
    )
      ? restore
      : { ...FALLBACK_RESTORE_SIZE }

    void (async () => {
      try {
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
        } catch (e) {
          console.error('退出 mini 模式恢复窗口失败:', e)
        }
      } finally {
        // 窗口尺寸恢复完成（或失败）后，再等两帧让 WebKit 消化新视口尺寸，然后才放行正常界面入场：
        // 正常层此时已经在 hidden 状态挂载好，避免在 320px 小窗里先布局一帧再被拉大。
        if (!cancelled) {
          await new Promise<void>((resolve) => {
            if (typeof requestAnimationFrame !== 'function') {
              resolve()
              return
            }
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          })
          if (!cancelled) setNormalReady(true)
        }
        // 退出 mini 后自检一次，确保窗口能继续自由缩放（macOS 上修复 resizeIncrements）
        void ensureWindowResizable()
      }
    })()

    return () => {
      cancelled = true
    }
  }, [miniMode])

  // 运行中打开/关闭「正在播放」列表：只在窗口高度上增减面板区域，宽度（专辑框边长）保持不变。
  // 首次进入 mini 由上面的进入流程直接按当前队列状态计算高度，这里跳过首帧。
  useEffect(() => {
    if (!miniMode || !miniReady) {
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
        if (cancelled || !(scale > 0) || !isValidSize(size.width, size.height)) return
        const side = Math.round(
          Math.min(MINI_MAX_WINDOW_SIZE, Math.max(size.width / scale, MINI_MIN_WINDOW_SIZE))
        )
        const targetHeight = getMiniWindowHeight(side, queueOpen)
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
            const shifted = clampExpandedWindowToWorkAreas(
              original,
              Math.round(side * scale),
              Math.round(targetHeight * scale),
              areas
            )
            if (
              (shifted.x !== original.x || shifted.y !== original.y) &&
              typeof win.setPosition === 'function'
            ) {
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
            if (
              current &&
              Math.abs(current.x - shift.shifted.x) <= 2 &&
              Math.abs(current.y - shift.shifted.y) <= 2
            ) {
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
  }, [queueOpen, miniMode, miniReady])

  return { miniReady, normalReady }
}
