import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '../../test/utils'
import ShortcutsHelp from '../ShortcutsHelp'
import { hasBlockingOverlay, useOverlayStore } from '../../stores/overlayStore'

describe('ShortcutsHelp 焦点约束与热键阻塞（S1-04 / S1-05）', () => {
  it('打开后聚焦关闭按钮、外部焦点拉回，关闭后恢复触发元素并注销阻塞', async () => {
    useOverlayStore.setState({ blockers: {} })
    const trigger = document.createElement('button')
    trigger.textContent = '打开快捷键帮助'
    document.body.appendChild(trigger)
    trigger.focus()

    const onClose = vi.fn()
    const { rerender, unmount } = render(<ShortcutsHelp open onClose={onClose} />)
    const dialog = await screen.findByRole('dialog', { name: '键盘快捷键' })
    const closeButton = screen.getByRole('button', { name: '关闭' })
    await waitFor(() => expect(closeButton).toHaveFocus())
    expect(hasBlockingOverlay()).toBe(true)

    // 只有一个可聚焦按钮时 Tab 仍留在按钮上
    fireEvent.keyDown(window, { key: 'Tab', code: 'Tab' })
    expect(closeButton).toHaveFocus()

    const outside = document.createElement('button')
    document.body.appendChild(outside)
    outside.focus()
    expect(closeButton).toHaveFocus()
    outside.remove()

    // Esc 走统一分层栈关闭
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    rerender(<ShortcutsHelp open={false} onClose={onClose} />)
    await waitFor(() => expect(trigger).toHaveFocus())
    expect(hasBlockingOverlay()).toBe(false)
    expect(dialog).toBeInTheDocument()

    unmount()
    trigger.remove()
  })
})
