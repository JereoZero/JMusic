import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent } from '../../test/utils'
import Sidebar from '../Sidebar'
import type { ViewType } from '../../types'
import { useUiStore } from '../../stores/uiStore'

vi.mock('../../utils/platform', () => ({
  isMacOS: true,
  isWindows: false,
  MOD_KEY_LABEL: '⌘',
}))

describe('Sidebar macOS 折叠态交通灯顶区', () => {
  const defaultProps = {
    currentView: 'local' as ViewType,
    onViewChange: vi.fn(),
    onToggleSettings: vi.fn(),
  }

  beforeEach(() => {
    useUiStore.setState({ sidebarCollapsed: false })
  })

  it('展开态保持完整右边框，不渲染交通灯顶区', () => {
    const { container } = render(<Sidebar {...defaultProps} />)
    const root = container.firstElementChild as HTMLElement
    expect(root.className).toContain('border-r')
    expect(container.querySelector('[data-mac-traffic-zone]')).toBeNull()
  })

  it('折叠态给交通灯留出独立顶区：右侧竖线从 40px 以下开始，不再与绿色按钮重叠', () => {
    const { container } = render(<Sidebar {...defaultProps} />)
    const root = container.firstElementChild as HTMLElement

    fireEvent.contextMenu(root)

    expect(root).toHaveAttribute('data-sidebar-collapsed', 'true')
    expect(root.className).toContain('w-[68px]')
    // 根节点不再画贯穿全高的右边框，改由内部竖线从交通灯顶区下方开始
    expect(root.className).not.toContain('border-r ')

    const zone = container.querySelector('[data-mac-traffic-zone]') as HTMLElement
    expect(zone).not.toBeNull()
    expect(zone).toHaveClass('h-10', 'border-b')

    const divider = container.querySelector('[data-mac-traffic-zone-divider]') as HTMLElement
    expect(divider).not.toBeNull()
    expect(divider).toHaveClass('top-10', 'right-0', 'bottom-0', 'w-px')
  })
})
