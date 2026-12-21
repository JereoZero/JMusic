import { describe, expect, it } from 'vitest'
import { UI_SCALE_CONFIG, UI_SCALE_ORDER, useUiStore } from '../uiStore'

describe('uiStore 界面缩放档位', () => {
  it('缩放范围限制在 0.7–1.3，且顺序递增', () => {
    const zooms = UI_SCALE_ORDER.map((id) => UI_SCALE_CONFIG[id].zoom)
    expect(zooms[0]).toBe(0.7)
    expect(zooms[zooms.length - 1]).toBe(1.3)
    expect(zooms).toEqual([...zooms].sort((a, b) => a - b))
    expect(zooms).toEqual([0.7, 0.85, 1, 1.15, 1.3])
  })

  it('默认档位保持 1.0×', () => {
    expect(UI_SCALE_CONFIG.medium.zoom).toBe(1)
  })
})

describe('uiStore 侧栏收起状态', () => {
  it('默认展开，可切换为仅图标圆球侧栏并恢复', () => {
    useUiStore.setState({ sidebarCollapsed: false })
    expect(useUiStore.getState().sidebarCollapsed).toBe(false)
    useUiStore.getState().toggleSidebarCollapsed()
    expect(useUiStore.getState().sidebarCollapsed).toBe(true)
    useUiStore.getState().toggleSidebarCollapsed()
    expect(useUiStore.getState().sidebarCollapsed).toBe(false)
    useUiStore.getState().setSidebarCollapsed(true)
    expect(useUiStore.getState().sidebarCollapsed).toBe(true)
    useUiStore.setState({ sidebarCollapsed: false })
  })
})
