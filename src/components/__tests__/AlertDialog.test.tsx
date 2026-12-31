import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act, render, fireEvent, waitFor } from '../../test/utils'
import AlertDialog from '../AlertDialog'
import { confirmDialog, useDialogStore } from '../../stores/dialogStore'

describe('AlertDialog Enter 确认边界', () => {
  beforeEach(() => {
    useDialogStore.setState({ open: false, options: null, resolver: null, restoreFocus: null })
  })

  afterEach(() => {
    act(() => {
      useDialogStore.setState({ open: false, options: null, resolver: null, restoreFocus: null })
    })
  })

  it('焦点在对话框外输入框时 Enter 不会误确认', async () => {
    render(<AlertDialog />)
    let result!: Promise<boolean>
    act(() => {
      result = confirmDialog({ title: '删除歌曲？', confirmText: '删除' })
    })
    await waitFor(() => expect(document.querySelector('[role="alertdialog"]')).not.toBeNull())

    const outside = document.createElement('input')
    document.body.appendChild(outside)
    fireEvent.keyDown(outside, { key: 'Enter', code: 'Enter' })

    expect(useDialogStore.getState().open).toBe(true)

    // 焦点离开按钮但事件仍在对话框内部：才走 capture 层的 Enter 确认
    const dialog = document.querySelector('[role="alertdialog"]') as HTMLElement
    dialog.focus()
    fireEvent.keyDown(dialog, { key: 'Enter', code: 'Enter' })
    await expect(result).resolves.toBe(true)
    outside.remove()
  })

  it('焦点在取消按钮上时 Enter 交给原生 click，不提前确认', async () => {
    render(<AlertDialog />)
    let result!: Promise<boolean>
    act(() => {
      result = confirmDialog({ title: '清空队列？', cancelText: '取消' })
    })
    await waitFor(() => expect(document.querySelector('[role="alertdialog"]')).not.toBeNull())

    const dialog = document.querySelector('[role="alertdialog"]') as HTMLElement
    const cancel = Array.from(dialog.querySelectorAll('button')).find(
      (button) => button.textContent === '取消'
    ) as HTMLButtonElement
    cancel.focus()
    fireEvent.keyDown(cancel, { key: 'Enter', code: 'Enter' })

    expect(useDialogStore.getState().open).toBe(true)
    fireEvent.click(cancel)
    await expect(result).resolves.toBe(false)
  })

  it('打开后焦点进入对话框、Tab 在内部循环，关闭后恢复到触发按钮', async () => {
    const trigger = document.createElement('button')
    trigger.textContent = '触发确认'
    document.body.appendChild(trigger)
    trigger.focus()
    expect(document.activeElement).toBe(trigger)

    render(<AlertDialog />)
    let result!: Promise<boolean>
    act(() => {
      result = confirmDialog({ title: '退出登录？', cancelText: '取消', confirmText: '退出' })
    })
    await waitFor(() => expect(document.querySelector('[role="alertdialog"]')).not.toBeNull())

    const dialog = document.querySelector('[role="alertdialog"]') as HTMLElement
    const [cancel, confirm] = Array.from(dialog.querySelectorAll('button')) as HTMLButtonElement[]
    await waitFor(() => expect(document.activeElement).toBe(confirm))

    // 焦点在最后一个按钮时 Tab 回到第一个按钮
    fireEvent.keyDown(window, { key: 'Tab', code: 'Tab' })
    expect(document.activeElement).toBe(cancel)

    // 焦点在第一个按钮时 Shift+Tab 回到最后一个按钮
    fireEvent.keyDown(window, { key: 'Tab', code: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(confirm)

    // 外部元素被聚焦时拉回对话框内部
    const outside = document.createElement('button')
    document.body.appendChild(outside)
    outside.focus()
    expect(document.activeElement).toBe(cancel)
    outside.remove()

    fireEvent.click(cancel)
    await expect(result).resolves.toBe(false)
    await waitFor(() => expect(document.activeElement).toBe(trigger))
    trigger.remove()
  })
})
