import { useCallback } from 'react'
import { usePointerHint } from '../hooks/usePointerHint'
import { INTERACTIVE_CONTROL_SELECTOR } from './hoverHintShared'
import PointerHint from './PointerHint'

/**
 * 只在会触发「空白处右键趣味提示」的区域显示指针提示：
 * 容器需标记 `data-fun-context-hint`；自带右键菜单的 `[data-context-hint]` 区域、
 * 可编辑元素与按钮等交互控件都排除在外，避免到处提示「试一下右键」。
 * 鼠标停留 350ms 后在指针旁显示，通过 Portal 挂到 body，不挡鼠标事件。
 * 行为与定位复用共享 `usePointerHint`，外观复用 `PointerHint`。
 */
export default function ContextMenuHoverHint() {
  const resolveTarget = useCallback((event: PointerEvent): Element | null => {
    const target = event.target
    if (!(target instanceof Element)) return null
    // 自带右键菜单 / 按钮 / 输入等交互控件：右键结果不是趣味提示，直接排除
    if (target.closest(INTERACTIVE_CONTROL_SELECTOR)) return null
    return target.closest('[data-fun-context-hint]')
  }, [])

  const position = usePointerHint(resolveTarget)

  return <PointerHint position={position} label="试一下右键" />
}
