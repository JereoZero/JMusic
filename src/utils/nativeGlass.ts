/**
 * macOS 原生玻璃覆盖层几何采集与快照构造。
 *
 * 采集主界面关键控件与玻璃面板（主播放键、播放全部、侧栏激活项、底栏控制键、
 * 搜索/正在播放胶囊、设置卡片、弹层）的视口矩形、圆角与悬停态，连同当前主题色
 * 交给 SwiftUI 透明覆盖层绘制光学质感；控件被弹层/遮罩挡住或不可见时跳过该项，
 * 避免原生高光浮在遮罩上方。
 */

export type NativeGlassKind =
  'accent-circle' | 'accent-pill' | 'control-circle' | 'glass-pill' | 'glass-panel'

export interface NativeGlassColor {
  r: number
  g: number
  b: number
}

export const DEFAULT_NATIVE_GLASS_ACCENT: NativeGlassColor = { r: 249, g: 115, b: 22 }

export interface NativeGlassRectSource {
  id: string
  kind: NativeGlassKind
  x: number
  y: number
  width: number
  height: number
  radius?: number
  hovered?: boolean
}

export interface NativeGlassItem {
  id: string
  kind: NativeGlassKind
  x: number
  y: number
  width: number
  height: number
  radius: number
  hovered?: boolean
}

export interface NativeGlassSnapshot {
  viewport: { width: number; height: number }
  accent: NativeGlassColor
  items: NativeGlassItem[]
}

interface NativeGlassTarget {
  id: string
  kind: NativeGlassKind
  selector: string
  maxCount: number
  hoverable?: boolean
}

export const NATIVE_GLASS_TARGETS: readonly NativeGlassTarget[] = [
  {
    id: 'play-button',
    kind: 'accent-circle',
    selector: '.pb-btn-play',
    maxCount: 1,
    hoverable: true,
  },
  {
    id: 'play-all',
    kind: 'accent-pill',
    selector: '.play-all-pill:not(:disabled)',
    maxCount: 2,
    hoverable: true,
  },
  {
    id: 'sidebar-active',
    kind: 'accent-pill',
    selector: '.sidebar-nav-item[aria-current="page"]',
    maxCount: 1,
    hoverable: true,
  },
  {
    id: 'control',
    kind: 'control-circle',
    selector: '.pb-btn:not(.pb-btn-play)',
    maxCount: 12,
    hoverable: true,
  },
  {
    id: 'now-playing',
    kind: 'glass-pill',
    selector: '.now-playing-button',
    maxCount: 1,
    hoverable: true,
  },
  {
    id: 'search',
    kind: 'glass-pill',
    selector: '.view-search-surface',
    maxCount: 2,
    hoverable: true,
  },
  {
    id: 'setting-card',
    kind: 'glass-panel',
    selector: '.setting-card',
    maxCount: 8,
  },
  {
    id: 'overlay',
    kind: 'glass-panel',
    selector: '.theme-overlay',
    maxCount: 4,
  },
]

/** 所有原生玻璃目标选择器：用于动画/菜单挂载后触发重新采样 */
export const NATIVE_GLASS_TARGET_SELECTOR = NATIVE_GLASS_TARGETS.map(
  (target) => target.selector
).join(',')

/** 需要触发热态重采样的目标选择器：指针进出这些控件时重新采样 */
export const NATIVE_GLASS_HOVER_SELECTOR = NATIVE_GLASS_TARGETS.filter((target) => target.hoverable)
  .map((target) => target.selector)
  .join(',')

const MIN_TARGET_SIZE = 8

function isFiniteNumber(value: number): boolean {
  return typeof value === 'number' && Number.isFinite(value)
}

function roundHalf(value: number): number {
  return Math.round(value * 2) / 2
}

function clampByte(value: number, fallback: number): number {
  if (!isFiniteNumber(value)) return fallback
  return Math.max(0, Math.min(255, Math.round(value)))
}

function normalizeAccent(color: NativeGlassColor | null | undefined): NativeGlassColor {
  return {
    r: clampByte(color?.r ?? Number.NaN, DEFAULT_NATIVE_GLASS_ACCENT.r),
    g: clampByte(color?.g ?? Number.NaN, DEFAULT_NATIVE_GLASS_ACCENT.g),
    b: clampByte(color?.b ?? Number.NaN, DEFAULT_NATIVE_GLASS_ACCENT.b),
  }
}

function parseHexChannel(value: string): number {
  return Number.parseInt(value, 16)
}

/** 解析 CSS 颜色变量（#rgb / #rrggbb / #rrggbbaa / rgb() / rgba()）为 0-255 RGB */
export function parseNativeGlassColor(raw: string): NativeGlassColor | null {
  const value = raw.trim()
  if (!value) return null

  const hex = value.match(/^#([0-9a-f]{3,8})$/i)
  if (hex) {
    const digits = hex[1]
    if (digits.length === 3 || digits.length === 4) {
      return {
        r: parseHexChannel(digits[0] + digits[0]),
        g: parseHexChannel(digits[1] + digits[1]),
        b: parseHexChannel(digits[2] + digits[2]),
      }
    }
    if (digits.length === 6 || digits.length === 8) {
      return {
        r: parseHexChannel(digits.slice(0, 2)),
        g: parseHexChannel(digits.slice(2, 4)),
        b: parseHexChannel(digits.slice(4, 6)),
      }
    }
    return null
  }

  const rgb = value.match(/^rgba?\((.*)\)$/i)
  if (!rgb) return null
  const tokens = rgb[1]
    .split(/[\s,/]+/)
    .map((token) => token.trim())
    .filter(Boolean)
  if (tokens.length < 3) return null
  const channels: number[] = []
  for (const token of tokens.slice(0, 3)) {
    const percent = token.endsWith('%')
    const numeric = Number.parseFloat(token)
    if (!Number.isFinite(numeric)) return null
    channels.push(Math.max(0, Math.min(255, percent ? (numeric / 100) * 255 : numeric)))
  }
  return { r: Math.round(channels[0]), g: Math.round(channels[1]), b: Math.round(channels[2]) }
}

/** 读取当前主题主色，供原生层做与界面一致的折射色/边缘色 */
export function readNativeGlassAccent(doc: Document = document): NativeGlassColor {
  const root = doc.documentElement
  if (!root || typeof doc.defaultView?.getComputedStyle !== 'function') {
    return DEFAULT_NATIVE_GLASS_ACCENT
  }
  try {
    const raw = doc.defaultView.getComputedStyle(root).getPropertyValue('--primary-color')
    return parseNativeGlassColor(raw) ?? DEFAULT_NATIVE_GLASS_ACCENT
  } catch {
    return DEFAULT_NATIVE_GLASS_ACCENT
  }
}

export function buildNativeGlassSnapshot(
  sources: readonly NativeGlassRectSource[],
  viewportWidth: number,
  viewportHeight: number,
  accent?: NativeGlassColor | null
): NativeGlassSnapshot {
  const width = isFiniteNumber(viewportWidth) && viewportWidth > 0 ? roundHalf(viewportWidth) : 1
  const height =
    isFiniteNumber(viewportHeight) && viewportHeight > 0 ? roundHalf(viewportHeight) : 1
  const seen = new Set<string>()
  const items: NativeGlassItem[] = []

  for (const source of sources) {
    if (!source.id || seen.has(source.id)) continue
    if (!isFiniteNumber(source.x) || !isFiniteNumber(source.y)) continue
    if (
      !isFiniteNumber(source.width) ||
      !isFiniteNumber(source.height) ||
      source.width < MIN_TARGET_SIZE ||
      source.height < MIN_TARGET_SIZE
    ) {
      continue
    }
    const maxRadius = Math.min(source.width, source.height) / 2
    const rawRadius =
      source.radius !== undefined && isFiniteNumber(source.radius) && source.radius >= 0
        ? source.radius
        : maxRadius
    const radius = Math.max(0, Math.min(rawRadius, maxRadius))
    seen.add(source.id)
    const item: NativeGlassItem = {
      id: source.id,
      kind: source.kind,
      x: roundHalf(source.x),
      y: roundHalf(source.y),
      width: roundHalf(source.width),
      height: roundHalf(source.height),
      radius: roundHalf(radius),
    }
    if (source.hovered) item.hovered = true
    items.push(item)
  }

  return { viewport: { width, height }, accent: normalizeAccent(accent), items }
}

function isCenterCovered(doc: Document, el: Element, rect: DOMRect): boolean {
  if (typeof doc.elementFromPoint !== 'function') return false
  const top = doc.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
  if (!top) return false
  return top !== el && !el.contains(top) && !top.contains(el)
}

function isElementHovered(el: Element): boolean {
  try {
    return el.matches(':hover')
  } catch {
    return false
  }
}

function isElementInViewport(doc: Document, rect: DOMRect): boolean {
  const view = doc.defaultView
  const viewportWidth = view?.innerWidth ?? doc.documentElement?.clientWidth ?? 0
  const viewportHeight = view?.innerHeight ?? doc.documentElement?.clientHeight ?? 0
  if (viewportWidth <= 0 || viewportHeight <= 0) return true
  return rect.right > 0 && rect.bottom > 0 && rect.left < viewportWidth && rect.top < viewportHeight
}

function isElementHiddenByStyle(style: CSSStyleDeclaration | undefined): boolean {
  if (!style) return false
  if (
    style.display === 'none' ||
    style.visibility === 'hidden' ||
    style.visibility === 'collapse'
  ) {
    return true
  }
  const opacity = Number.parseFloat(style.opacity)
  return Number.isFinite(opacity) && opacity <= 0.001
}

function parseRadius(style: CSSStyleDeclaration | undefined, rect: DOMRect): number | undefined {
  if (!style) return undefined
  const raw = style.borderTopLeftRadius?.trim() ?? ''
  if (!raw) return undefined
  const parsed = Number.parseFloat(raw)
  if (!Number.isFinite(parsed) || parsed < 0) return undefined
  if (raw.endsWith('%')) {
    return (Math.min(rect.width, rect.height) * parsed) / 100
  }
  return parsed
}

export function collectNativeGlassItemInputs(doc: Document = document): NativeGlassRectSource[] {
  const result: NativeGlassRectSource[] = []
  const seenElements = new Set<Element>()

  for (const target of NATIVE_GLASS_TARGETS) {
    const nodes = doc.querySelectorAll(target.selector)
    let accepted = 0
    for (const el of Array.from(nodes)) {
      if (accepted >= target.maxCount) break
      if (seenElements.has(el)) continue
      const style = doc.defaultView?.getComputedStyle(el)
      if (isElementHiddenByStyle(style)) continue
      const rect = el.getBoundingClientRect()
      if (rect.width < MIN_TARGET_SIZE || rect.height < MIN_TARGET_SIZE) continue
      if (!isElementInViewport(doc, rect)) continue
      if (isCenterCovered(doc, el, rect)) continue
      seenElements.add(el)
      const id = target.maxCount === 1 ? target.id : `${target.id}-${accepted}`
      accepted += 1
      const source: NativeGlassRectSource = {
        id,
        kind: target.kind,
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
        radius: parseRadius(style, rect),
      }
      if (target.hoverable && isElementHovered(el)) source.hovered = true
      result.push(source)
    }
  }
  return result
}
