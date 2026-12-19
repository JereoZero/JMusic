/**
 * 未聚焦窗口的 hover 合成（macOS）。
 *
 * WKWebView 在窗口不是 key window 时不派发 mousemove / mouseover（Apple FB9961727，
 * 无开关可关），于是「必须先点一下软件，按钮才有反应」。后端 `hover_probe.rs` 在
 * 应用非激活期间按 ~30Hz 推送光标位置（`cursor-probe` 事件），这里做两件事：
 *
 * 1. **镜像样式表**：把文档里所有含 `:hover` 的选择器复制一份，把 `:hover` 换成
 *    `.js-hover`，追加到文档末尾（相同特异性下后插入者胜出）。这样只要给元素加
 *    `.js-hover` 类，纯 CSS 的 hover 样式就生效，不需要改任何组件。
 * 2. **合成事件**：向 `elementFromPoint` 命中的元素派发 pointerover / pointerout /
 *    pointermove 等事件，让 React（onMouseEnter / onPointerLeave）和 Radix Tooltip
 *    这类依赖事件的交互也能响应。
 *
 * 应用一旦激活（或窗口收到真实鼠标事件），立即清空所有合成状态，交回原生处理。
 */
import { useEffect } from 'react'
import { listen } from '@tauri-apps/api/event'
import { isWindows } from '../utils/platform'

const EVENT_NAME = 'cursor-probe'
const HOVER_CLASS = 'js-hover'
const MIRROR_STYLE_ID = 'js-hover-mirror'
const REBUILD_DEBOUNCE_MS = 300

interface CursorProbePayload {
  /** 光标在 webview 内的坐标（AppKit point，未除以页面缩放） */
  x: number
  y: number
  /** 光标是否落在 webview 内 */
  inside: boolean
  /** 应用是否处于激活状态；为 true 时必须清空合成状态 */
  active: boolean
  /** webview 矩形尺寸（AppKit point），用于换算页面缩放 */
  view_width: number
  view_height: number
}

/** `:hover` 后面不能紧跟标识符字符，避免误伤不存在的 `:hoverxyz` */
const HOVER_SELECTOR_RE = /:hover(?![\w-])/g

/** at-rule 前缀；返回 null 表示这类分组规则不支持镜像（跳过） */
function atRulePrefix(rule: CSSRule): string | null {
  if (rule instanceof CSSMediaRule) return `@media ${rule.conditionText}`
  if (rule instanceof CSSSupportsRule) return `@supports ${rule.conditionText}`
  if (typeof CSSLayerBlockRule !== 'undefined' && rule instanceof CSSLayerBlockRule) {
    const name = (rule as CSSLayerBlockRule).name
    return name ? `@layer ${name}` : '@layer'
  }
  return null
}

/**
 * 从一组 CSSRule 生成 `:hover` → `.js-hover` 的镜像 CSS。
 * 暴露成纯函数方便单测，不依赖 document。
 */
export function buildMirrorCss(rules: CSSRuleList | CSSRule[]): string {
  const out: string[] = []
  collectMirror(rules, out, 0)
  return out.join('\n')
}

function collectMirror(rules: CSSRuleList | CSSRule[], out: string[], depth: number): void {
  // 防御异常深的嵌套（理论上不会有）
  if (depth > 8) return

  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSStyleRule) {
      if (!rule.selectorText.includes(':hover')) continue
      // 选择器列表里只保留含 :hover 的分支：直接整体替换会让
      // `.a:hover, .b` 里的 `.b` 变成无条件生效
      const mapped = rule.selectorText
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.includes(':hover'))
        .map((part) => part.replace(HOVER_SELECTOR_RE, `.${HOVER_CLASS}`))
        .join(', ')
      if (mapped) out.push(`${mapped}{${rule.style.cssText}}`)
      continue
    }

    const group = rule as CSSGroupingRule
    if (!('cssRules' in group) || !group.cssRules) continue

    const prefix = atRulePrefix(rule)
    if (!prefix) continue

    const inner: string[] = []
    collectMirror(group.cssRules, inner, depth + 1)
    if (inner.length > 0) out.push(`${prefix}{${inner.join('\n')}}`)
  }
}

function installMirrorStyle(): void {
  const chunks: string[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      chunks.push(buildMirrorCss(sheet.cssRules))
    } catch {
      // 跨域样式表读不到 cssRules，跳过即可
    }
  }

  let style = document.getElementById(MIRROR_STYLE_ID) as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = MIRROR_STYLE_ID
    document.head.appendChild(style)
  }
  style.textContent = chunks.filter(Boolean).join('\n')
}

// ---- hover 链与合成事件 ----------------------------------------------------

/** 当前合成 hover 链（自外向内，不含 <html>） */
let chain: Element[] = []
/** 当前合成 hover 的最内层元素 */
let target: Element | null = null

function collectChain(el: Element): Element[] {
  const result: Element[] = []
  let node: Element | null = el
  while (node && node !== document.documentElement) {
    result.unshift(node)
    node = node.parentElement
  }
  return result
}

/** jsdom 等环境没有 PointerEvent：退化成 MouseEvent（type 仍是 pointer*） */
const PointerEventCtor = typeof PointerEvent === 'undefined' ? null : PointerEvent

function fire(el: Element, type: string, x: number, y: number, related: EventTarget | null): void {
  const bubbles = !type.endsWith('enter') && !type.endsWith('leave')
  const init: MouseEventInit = {
    bubbles,
    cancelable: true,
    composed: true,
    // 不传 view：部分环境（含 jsdom）会对 view 做严格类型校验，
    // 而 hover 合成不需要它
    clientX: x,
    clientY: y,
    screenX: x,
    screenY: y,
    relatedTarget: related,
    buttons: 0,
    button: -1,
  }
  const event =
    type.startsWith('pointer') && PointerEventCtor
      ? new PointerEventCtor(type, {
          ...init,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          pressure: 0,
        })
      : new MouseEvent(type, init)
  el.dispatchEvent(event)
}

/** 清空所有合成状态，把控制权交回原生 hover */
export function clearSyntheticHover(): void {
  if (chain.length === 0 && !target) return
  if (target) {
    fire(target, 'pointerout', -1, -1, null)
    fire(target, 'mouseout', -1, -1, null)
  }
  for (const node of chain) {
    fire(node, 'pointerleave', -1, -1, null)
    fire(node, 'mouseleave', -1, -1, null)
    node.classList.remove(HOVER_CLASS)
  }
  chain = []
  target = null
}

/** 把合成 hover 移动到 (x, y) 命中的元素上 */
export function moveSyntheticHover(next: Element | null, x: number, y: number): void {
  if (next === target) {
    // 目标没变，只是移动：补一个 move 事件让 Tooltip 之类的计时逻辑继续走
    if (next) {
      fire(next, 'pointermove', x, y, null)
      fire(next, 'mousemove', x, y, null)
    }
    return
  }

  const prevChain = chain
  const prevTarget = target
  const nextChain = next ? collectChain(next) : []

  if (prevTarget) {
    fire(prevTarget, 'pointerout', x, y, next)
    fire(prevTarget, 'mouseout', x, y, next)
    for (const node of prevChain) {
      if (nextChain.includes(node)) continue
      fire(node, 'pointerleave', x, y, next)
      fire(node, 'mouseleave', x, y, next)
      node.classList.remove(HOVER_CLASS)
    }
  }

  for (const node of nextChain) {
    if (prevChain.includes(node)) continue
    node.classList.add(HOVER_CLASS)
    fire(node, 'pointerenter', x, y, prevTarget)
    fire(node, 'mouseenter', x, y, prevTarget)
  }

  if (next) {
    fire(next, 'pointerover', x, y, prevTarget)
    fire(next, 'mouseover', x, y, prevTarget)
    fire(next, 'pointermove', x, y, null)
    fire(next, 'mousemove', x, y, null)
  }

  chain = nextChain
  target = next
}

function handleProbe(payload: CursorProbePayload): void {
  // 应用已激活：原生事件恢复，合成状态必须立刻让位
  if (payload.active) {
    clearSyntheticHover()
    return
  }
  if (!payload.inside) {
    clearSyntheticHover()
    return
  }

  // view_width 是 AppKit point，innerWidth 是页面缩放后的 CSS px
  const zoom =
    payload.view_width > 0 && window.innerWidth > 0
      ? Math.min(Math.max(payload.view_width / window.innerWidth, 0.25), 4)
      : 1
  const x = payload.x / zoom
  const y = payload.y / zoom

  moveSyntheticHover(document.elementFromPoint(x, y), x, y)
}

/**
 * 挂载未聚焦 hover 合成。全局只需调用一次（挂在 App 根上）。
 */
export function useCursorProbe(): void {
  useEffect(() => {
    // 这段合成只针对 macOS WKWebView 非聚焦时不派发 mousemove 的问题；
    // Windows WebView2 原生 hover 正常，跳过镜像样式与监听以省开销
    if (isWindows) return
    installMirrorStyle()

    let disposed = false
    let rebuildTimer: number | null = null
    const observer = new MutationObserver(() => {
      if (rebuildTimer !== null) window.clearTimeout(rebuildTimer)
      rebuildTimer = window.setTimeout(() => {
        rebuildTimer = null
        if (!disposed) installMirrorStyle()
      }, REBUILD_DEBOUNCE_MS)
    })
    observer.observe(document.head, { childList: true })

    const unlisten = listen<CursorProbePayload>(EVENT_NAME, (event) => {
      if (!disposed) handleProbe(event.payload)
    })

    // 窗口重新获得焦点 / 收到真实鼠标事件时，清掉合成状态避免残留
    const onFocus = () => clearSyntheticHover()
    const onRealMouseMove = (event: MouseEvent) => {
      if (event.isTrusted && chain.length > 0) clearSyntheticHover()
    }
    window.addEventListener('focus', onFocus)
    window.addEventListener('mousemove', onRealMouseMove, true)

    return () => {
      disposed = true
      observer.disconnect()
      if (rebuildTimer !== null) window.clearTimeout(rebuildTimer)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('mousemove', onRealMouseMove, true)
      void unlisten.then((fn) => fn()).catch(() => undefined)
      clearSyntheticHover()
    }
  }, [])
}
