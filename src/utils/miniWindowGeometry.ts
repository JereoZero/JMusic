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

export interface WorkAreaRect {
  position: { x: number; y: number }
  size: { width: number; height: number }
}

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
