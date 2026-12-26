/**
 * macOS 原生按钮玻璃覆盖层几何采集与快照构造。
 *
 * 只采集固定控件（底栏主播放键、侧栏当前激活项）的视口矩形和圆角，
 * 交给 SwiftUI 透明覆盖层绘制玻璃高光/描边；控件被弹层/遮罩挡住时跳过该帧项，
 * 避免原生高光浮在弹窗遮罩上方。
 */

export type NativeGlassKind = 'accent-circle' | 'accent-pill'

export interface NativeGlassRectSource {
  id: string
  kind: NativeGlassKind
  x: number
  y: number
  width: number
  height: number
  radius?: number
}

export interface NativeGlassItem {
  id: string
  kind: NativeGlassKind
  x: number
  y: number
  width: number
  height: number
  radius: number
}

export interface NativeGlassSnapshot {
  viewport: { width: number; height: number }
  items: NativeGlassItem[]
}

interface NativeGlassTarget {
  id: string
  kind: NativeGlassKind
  selector: string
}

export const NATIVE_GLASS_TARGETS: readonly NativeGlassTarget[] = [
  { id: 'play-button', kind: 'accent-circle', selector: '.pb-btn-play' },
  { id: 'sidebar-active', kind: 'accent-pill', selector: '.sidebar-nav-item[aria-current="page"]' },
]

const MIN_TARGET_SIZE = 8

function isFiniteNumber(value: number): boolean {
  return typeof value === 'number' && Number.isFinite(value)
}

function roundHalf(value: number): number {
  return Math.round(value * 2) / 2
}

export function buildNativeGlassSnapshot(
  sources: readonly NativeGlassRectSource[],
  viewportWidth: number,
  viewportHeight: number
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
    items.push({
      id: source.id,
      kind: source.kind,
      x: roundHalf(source.x),
      y: roundHalf(source.y),
      width: roundHalf(source.width),
      height: roundHalf(source.height),
      radius: roundHalf(radius),
    })
  }

  return { viewport: { width, height }, items }
}

function isCenterCovered(doc: Document, el: Element, rect: DOMRect): boolean {
  if (typeof doc.elementFromPoint !== 'function') return false
  const top = doc.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
  if (!top) return false
  return top !== el && !el.contains(top) && !top.contains(el)
}

export function collectNativeGlassItemInputs(doc: Document = document): NativeGlassRectSource[] {
  const result: NativeGlassRectSource[] = []
  for (const target of NATIVE_GLASS_TARGETS) {
    const el = doc.querySelector(target.selector)
    if (!el) continue
    const rect = el.getBoundingClientRect()
    if (rect.width < MIN_TARGET_SIZE || rect.height < MIN_TARGET_SIZE) continue
    if (isCenterCovered(doc, el, rect)) continue
    const style = doc.defaultView?.getComputedStyle(el)
    const parsedRadius = style ? Number.parseFloat(style.borderTopLeftRadius) : Number.NaN
    result.push({
      id: target.id,
      kind: target.kind,
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
      radius: Number.isFinite(parsedRadius) ? parsedRadius : undefined,
    })
  }
  return result
}
