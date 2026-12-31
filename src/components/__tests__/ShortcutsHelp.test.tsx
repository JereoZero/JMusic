import { describe, it, expect, vi } from 'vitest'
import type { ReactNode } from 'react'
import { render, screen, fireEvent, waitFor } from '../../test/utils'
import ShortcutsHelp from '../ShortcutsHelp'
import { hasBlockingOverlay, useOverlayStore } from '../../stores/overlayStore'

// 本用例只验证焦点约束/热键阻塞；Tooltip 的悬停计时器由 Tooltip 自身测试覆盖。
vi.mock('../Tooltip', () => ({
  default: ({ children }: { children: ReactNode }) => children,
}))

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

  it('只展示少量常用快捷键，不再列出列表操作与滑块等进阶条目', () => {
    const { unmount } = render(<ShortcutsHelp open onClose={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: '键盘快捷键' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(8)
    expect(screen.getByText('播放 / 暂停')).toBeInTheDocument()
    expect(screen.getByText('上一首 / 下一首')).toBeInTheDocument()
    expect(screen.getByText('全局搜索')).toBeInTheDocument()
    expect(screen.queryByText('滑块（聚焦后）')).toBeNull()
    expect(screen.queryByText('歌曲列表')).toBeNull()
    expect(screen.queryByText('Ctrl 1–6')).toBeNull()
    expect(screen.queryByText('对话框')).toBeNull()
    unmount()
  })
})
