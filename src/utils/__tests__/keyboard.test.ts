import { describe, it, expect } from 'vitest'
import { isEditableElement, isInteractiveHotkeyTarget } from '../keyboard'

describe('keyboard helpers', () => {
  it('按钮、链接、菜单项及其子元素视为交互控件（Space 热键让路）', () => {
    const button = document.createElement('button')
    const span = document.createElement('span')
    button.appendChild(span)
    const link = document.createElement('a')
    link.href = '#'
    const menuItem = document.createElement('div')
    menuItem.setAttribute('role', 'menuitem')
    expect(isInteractiveHotkeyTarget(button)).toBe(true)
    expect(isInteractiveHotkeyTarget(span)).toBe(true)
    expect(isInteractiveHotkeyTarget(link)).toBe(true)
    expect(isInteractiveHotkeyTarget(menuItem)).toBe(true)
  })

  it('普通容器与 null 不是交互控件', () => {
    expect(isInteractiveHotkeyTarget(null)).toBe(false)
    expect(isInteractiveHotkeyTarget(document.createElement('div'))).toBe(false)
    expect(isInteractiveHotkeyTarget(document.body)).toBe(false)
  })

  it('输入框与 contenteditable 属于可编辑元素', () => {
    const input = document.createElement('input')
    const textarea = document.createElement('textarea')
    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    const child = document.createElement('span')
    editable.appendChild(child)
    const div = document.createElement('div')
    expect(isEditableElement(input)).toBe(true)
    expect(isEditableElement(textarea)).toBe(true)
    expect(isEditableElement(editable)).toBe(true)
    expect(isEditableElement(child)).toBe(true)
    expect(isEditableElement(div)).toBe(false)
    expect(isEditableElement(null)).toBe(false)
  })
})
