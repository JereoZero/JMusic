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

  it('展开态保持完整右边框，交通灯顶区常驻但高度收为 0，避免收起时 Logo 跳动', () => {
    const { container } = render(<Sidebar {...defaultProps} />)
    const root = container.firstElementChild as HTMLElement
    expect(root.className).toContain('border-r')
    const zone = container.querySelector('[data-mac-traffic-zone]') as HTMLElement
    expect(zone).not.toBeNull()
    expect(zone).toHaveClass('h-0', 'mb-0')
    const logoRow = container.querySelector('.sidebar-logo-row') as HTMLElement
    expect(logoRow).toHaveClass('pt-12', 'pb-2')
    expect(container.querySelector('[data-mac-traffic-zone-divider]')).toBeNull()
    expect(container.querySelector('[data-sidebar-lower-surface]')).toBeNull()
  })

  it('折叠态使用整高侧栏表面与连续右边框，不再绘制顶部透明切口和独立竖线', () => {
    const { container } = render(<Sidebar {...defaultProps} />)
    const root = container.firstElementChild as HTMLElement

    fireEvent.contextMenu(root)

    expect(root).toHaveAttribute('data-sidebar-collapsed', 'true')
    expect(root.className).toContain('w-[68px]')
    expect(root.className).toContain('bg-[var(--surface-1)]')
    expect(root.className).toContain('border-r')

    const zone = container.querySelector('[data-mac-traffic-zone]') as HTMLElement
    expect(zone).not.toBeNull()
    // 收起态 Logo 顶部到胶囊下边线 14px，与 68px 窄栏左右 14px 留白对齐
    expect(zone).toHaveClass('h-10', 'mb-0.5')
    const logoRow = container.querySelector('.sidebar-logo-row') as HTMLElement
    expect(logoRow).toHaveClass('py-0')

    expect(container.querySelector('[data-sidebar-lower-surface]')).toBeNull()
    expect(container.querySelector('[data-mac-traffic-zone-divider]')).toBeNull()
    expect(container.querySelector('[data-mac-traffic-hairline]')).toBeNull()
  })
})
