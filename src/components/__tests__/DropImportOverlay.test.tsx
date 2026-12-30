import { describe, it, expect } from 'vitest'
import { render, screen, waitFor } from '../../test/utils'
import DropImportOverlay from '../DropImportOverlay'
import { installMatchMediaMock } from '../../test/mediaQueryMock'

describe('DropImportOverlay 文件拖入遮罩', () => {
  it('拖入时淡入显示，离开后保留 closing 状态 120ms 再卸载', async () => {
    const { container, rerender } = render(<DropImportOverlay active />)
    const overlay = container.querySelector<HTMLElement>('[data-drop-import-overlay]')
    expect(overlay).not.toBeNull()
    expect(overlay).toHaveAttribute('data-state', 'open')
    expect(screen.getByText('松开导入到曲库')).toBeInTheDocument()
    expect(container.querySelector('.drop-import-overlay-card')).not.toBeNull()

    rerender(<DropImportOverlay active={false} />)
    const closing = container.querySelector<HTMLElement>('[data-drop-import-overlay]')
    expect(closing).not.toBeNull()
    expect(closing).toHaveAttribute('data-state', 'closing')

    await waitFor(
      () => {
        expect(container.querySelector('[data-drop-import-overlay]')).toBeNull()
      },
      { timeout: 800 }
    )
  })

  it('减少动态效果时离开立即卸载，不保留退场浮层', () => {
    installMatchMediaMock({ '(prefers-reduced-motion: reduce)': true })
    const { container, rerender } = render(<DropImportOverlay active />)
    expect(container.querySelector('[data-drop-import-overlay]')).not.toBeNull()

    rerender(<DropImportOverlay active={false} />)
    expect(container.querySelector('[data-drop-import-overlay]')).toBeNull()
  })

  it('低性能模式下离开也立即卸载', () => {
    document.documentElement.classList.add('low-performance')
    try {
      const { container, rerender } = render(<DropImportOverlay active />)
      rerender(<DropImportOverlay active={false} />)
      expect(container.querySelector('[data-drop-import-overlay]')).toBeNull()
    } finally {
      document.documentElement.classList.remove('low-performance')
    }
  })
})
