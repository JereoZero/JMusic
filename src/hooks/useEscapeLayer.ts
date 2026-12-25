import { useEffect, useRef } from 'react'
import { isImeComposing } from '../utils/keyboard'

/**
 * 全局 Esc 分层栈。
 *
 * 所有浮层 / 详情页 / 多选状态通过本模块登记一个 Esc 处理器：
 * 后登记的层优先响应（LIFO），最顶层消费后阻止事件继续传给下层和全局热键。
 * 这样「多选 > 右键菜单 / 歌单选择浮层 / 确认框 / 队列面板 > 详情返回 > 歌词 >
 * mini > 设置 > 清空搜索」不依赖组件加载顺序，也不会一次 Esc 触发多个动作。
 */
interface EscapeEntry {
  id: symbol
  handler: () => void
}

const escapeStack: EscapeEntry[] = []
let listenerAttached = false

function ensureListener() {
  if (listenerAttached || typeof window === 'undefined') return
  listenerAttached = true
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || escapeStack.length === 0) return
      // 输入法组合输入中的 Esc 用于取消候选，交给 IME，不关闭浮层
      if (isImeComposing(e)) return
      e.preventDefault()
      // capture 阶段吞掉：阻止后续 window capture / document 冒泡上的全局热键
      e.stopImmediatePropagation()
      const top = escapeStack[escapeStack.length - 1]
      top.handler()
    },
    true
  )
}

// 模块加载即挂载（而不是第一次 push 时才挂）：保证 capture 监听早于 App 的全局热键注册，
// stopImmediatePropagation 才能真正拦住同一 window capture 阶段更早注册的监听器。
ensureListener()

/** 手动登记 Esc 处理器（返回注销函数）；组件内优先使用 useEscapeLayer */
export function pushEscapeHandler(handler: () => void): () => void {
  ensureListener()
  const entry: EscapeEntry = { id: Symbol('escape-layer'), handler }
  escapeStack.push(entry)
  return () => {
    const index = escapeStack.indexOf(entry)
    if (index >= 0) escapeStack.splice(index, 1)
  }
}

/** active 为 true 时把 handler 压入 Esc 栈；handler 始终读取最新闭包 */
export function useEscapeLayer(active: boolean, handler: () => void) {
  const handlerRef = useRef(handler)
  handlerRef.current = handler

  useEffect(() => {
    if (!active) return
    return pushEscapeHandler(() => handlerRef.current())
  }, [active])
}

/** 当前登记的层数（主要供测试断言清理情况） */
export function getEscapeLayerCount(): number {
  return escapeStack.length
}
