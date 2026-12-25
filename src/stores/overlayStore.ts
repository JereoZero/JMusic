import { useEffect, useId } from 'react'
import { create } from 'zustand'

interface OverlayState {
  /** 当前打开的阻塞型浮层集合（id -> true）；数量 > 0 时全局热键暂停 */
  blockers: Record<string, true>
  setBlocker: (id: string, active: boolean) => void
}

export const useOverlayStore = create<OverlayState>((set) => ({
  blockers: {},
  setBlocker: (id, active) =>
    set((state) => {
      if (active) {
        if (state.blockers[id]) return state
        return { blockers: { ...state.blockers, [id]: true } }
      }
      if (!state.blockers[id]) return state
      const blockers = { ...state.blockers }
      delete blockers[id]
      return { blockers }
    }),
}))

/** 组件挂载且 active 为 true 时登记阻塞浮层；关闭或卸载自动注销（支持多层叠加计数） */
export function useBlockingOverlay(active: boolean) {
  const id = useId()
  const setBlocker = useOverlayStore((s) => s.setBlocker)

  useEffect(() => {
    if (!active) return
    setBlocker(id, true)
    return () => setBlocker(id, false)
  }, [active, id, setBlocker])
}

/** 非响应式检查（鼠标侧键 / 事件回调内使用） */
export function hasBlockingOverlay(): boolean {
  return Object.keys(useOverlayStore.getState().blockers).length > 0
}

/** 响应式订阅：任意阻塞浮层打开时为 true，供全局热键 enabled 门控 */
export function useHasBlockingOverlay(): boolean {
  return useOverlayStore((s) => Object.keys(s.blockers).length > 0)
}
