import { colord } from 'colord'
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { act, render, screen, fireEvent, waitFor, within } from '../../../test/utils'
import ThemeColorSection from '../ThemeColorSection'
import { useThemeStore, getPrimaryColor } from '../../../stores/themeStore'
import { ensureReadableAccent } from '../../../config/themes'
import { useBackgroundStore } from '../../../stores/backgroundStore'
import { pushEscapeHandler } from '../../../hooks/useEscapeLayer'
import { hasBlockingOverlay, useOverlayStore } from '../../../stores/overlayStore'

describe('ThemeColorSection', () => {
  beforeEach(() => {
    useBackgroundStore.setState({ logoFollowTheme: true })
    useThemeStore.setState({
      currentThemeId: 'adaptive',
      customColor: '#8b5cf6',
      adaptiveColor: null,
    })
  })

  it('渲染主题色色块、Logo 开关，默认不弹取色浮层', () => {
    render(<ThemeColorSection />)

    expect(screen.getByRole('heading', { name: '主题色' })).toBeInTheDocument()
    const labels = ['随专辑变色', '蓝色', '橙色', '青绿', '自定义主题色', '自由选色主题色']
    for (const label of labels) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument()
    }
    const logoSwitch = screen.getByRole('switch', { name: 'Logo 跟随主题变色' })
    expect(logoSwitch).toBeInTheDocument()
    expect(logoSwitch).toHaveAttribute('aria-checked', 'true')
    // 行内说明已收成悬停提示，不再常驻左侧
    expect(
      screen.getByRole('tooltip', { name: /只让 Logo 主色区域跟随主题色/ })
    ).toBeInTheDocument()
    expect(screen.queryByText(/默认关闭/)).toBeNull()

    expect(screen.queryByRole('dialog', { name: '自定义主题色取色' })).toBeNull()
    expect(screen.queryByRole('dialog', { name: '自由选色主题色取色' })).toBeNull()
  })

  it('点击自定义入口弹出色板浮层并切到 custom', () => {
    render(<ThemeColorSection />)

    fireEvent.click(screen.getByRole('button', { name: '自定义主题色' }))

    expect(useThemeStore.getState().currentThemeId).toBe('custom')
    expect(screen.getByRole('dialog', { name: '自定义主题色取色' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: '自由选色主题色取色' })).toBeNull()
  })

  it('点击自由选色入口弹出全色域色盘浮层并切到 custom', () => {
    render(<ThemeColorSection />)

    fireEvent.click(screen.getByRole('button', { name: '自由选色主题色' }))

    expect(useThemeStore.getState().currentThemeId).toBe('custom')
    expect(screen.getByRole('dialog', { name: '自由选色主题色取色' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: '自定义主题色取色' })).toBeNull()
  })
})

describe('ThemeColorSection 自由选色拖动（#200）', () => {
  beforeAll(() => {
    if (typeof window.PointerEvent === 'undefined') {
      class PointerEventPolyfill extends MouseEvent {
        pointerId: number
        constructor(type: string, params: PointerEventInit = {}) {
          super(type, params)
          this.pointerId = params.pointerId ?? 0
        }
      }
      Object.defineProperty(window, 'PointerEvent', {
        value: PointerEventPolyfill,
        configurable: true,
      })
    }
  })

  beforeEach(() => {
    localStorage.clear()
    document.documentElement.style.removeProperty('--primary-color')
    useThemeStore.setState({
      currentThemeId: 'custom',
      customColor: '#8b5cf6',
      adaptiveColor: null,
    })
  })

  async function openFreePicker() {
    render(<ThemeColorSection />)
    fireEvent.click(screen.getByRole('button', { name: '自由选色主题色' }))
    const dialog = screen.getByRole('dialog', { name: '自由选色主题色取色' })
    const area = within(dialog).getByRole('slider', { name: '自由选色饱和度与明度' })
    vi.spyOn(area, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      right: 200,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect)
    Object.defineProperty(area, 'setPointerCapture', {
      value: vi.fn(),
      configurable: true,
    })
    Object.defineProperty(area, 'hasPointerCapture', {
      value: vi.fn(() => true),
      configurable: true,
    })
    localStorage.clear()
    return { dialog, area }
  }

  it('拖动色盘只预览根变量，不写 store/localStorage，松手才提交一次', async () => {
    const { dialog, area } = await openFreePicker()
    const hexInput = within(dialog).getByRole('textbox', {
      name: '自由选色色号',
    }) as HTMLInputElement

    fireEvent.pointerDown(area, { pointerId: 7, clientX: 40, clientY: 30 })
    const previewHex = hexInput.value.toLowerCase()
    expect(previewHex).not.toBe('#8b5cf6')
    expect(useThemeStore.getState().customColor).toBe('#8b5cf6')
    expect(localStorage.getItem('theme-storage')).toBeNull()
    expect(document.documentElement.style.getPropertyValue('--primary-color')).toBe(
      ensureReadableAccent(previewHex)
    )

    fireEvent.pointerMove(area, { pointerId: 7, clientX: 160, clientY: 20 })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    const movedHex = hexInput.value.toLowerCase()
    expect(movedHex).not.toBe(previewHex)
    expect(useThemeStore.getState().customColor).toBe('#8b5cf6')
    expect(localStorage.getItem('theme-storage')).toBeNull()

    fireEvent.pointerUp(area, { pointerId: 7, clientX: 160, clientY: 20 })
    expect(useThemeStore.getState().customColor).toBe(movedHex)
    expect(useThemeStore.getState().currentThemeId).toBe('custom')
    const stored = JSON.parse(localStorage.getItem('theme-storage') || '{}')
    expect(stored.state.customColor).toBe(movedHex)
  })

  it('pointercancel 回退草稿并恢复根变量到已提交色', async () => {
    const { dialog, area } = await openFreePicker()
    const hexInput = within(dialog).getByRole('textbox', {
      name: '自由选色色号',
    }) as HTMLInputElement

    fireEvent.pointerDown(area, { pointerId: 9, clientX: 180, clientY: 80 })
    expect(hexInput.value.toLowerCase()).not.toBe('#8b5cf6')
    fireEvent.pointerCancel(area, { pointerId: 9 })

    expect(useThemeStore.getState().customColor).toBe('#8b5cf6')
    expect(hexInput.value.toLowerCase()).toBe('#8b5cf6')
    expect(document.documentElement.style.getPropertyValue('--primary-color')).toBe(
      getPrimaryColor()
    )
    expect(localStorage.getItem('theme-storage')).toBeNull()
  })

  it('色相滑条拖动按 rAF 合帧预览、只保留最新色相，松手提交', async () => {
    const { dialog } = await openFreePicker()
    const hue = within(dialog).getByRole('slider', { name: '自由选色色相' })
    const hexInput = within(dialog).getByRole('textbox', {
      name: '自由选色色号',
    }) as HTMLInputElement
    const initialPrimary = document.documentElement.style.getPropertyValue('--primary-color')

    fireEvent.pointerDown(hue, { pointerId: 3 })
    fireEvent.change(hue, { target: { value: '60' } })
    fireEvent.change(hue, { target: { value: '120' } })
    fireEvent.change(hue, { target: { value: '200' } })
    // 同一帧内多次 input 只会在下一帧合帧成最终值，不会每个事件都 setState/写根变量
    expect(document.documentElement.style.getPropertyValue('--primary-color')).toBe(initialPrimary)
    expect(hexInput.value.toLowerCase()).toBe('#8b5cf6')

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    const baseHsv = colord('#8b5cf6').toHsv()
    const previewHex = hexInput.value.toLowerCase()
    expect(previewHex).toBe(colord({ h: 200, s: baseHsv.s, v: baseHsv.v }).toHex())
    expect(useThemeStore.getState().customColor).toBe('#8b5cf6')
    expect(localStorage.getItem('theme-storage')).toBeNull()
    expect(document.documentElement.style.getPropertyValue('--primary-color')).toBe(
      ensureReadableAccent(previewHex)
    )

    fireEvent.pointerUp(hue, { pointerId: 3 })
    expect(useThemeStore.getState().customColor).toBe(previewHex)
    expect(JSON.parse(localStorage.getItem('theme-storage') || '{}').state.customColor).toBe(
      previewHex
    )
  })

  it('色相滑条松手时同步提交尚未合帧的最后一个色相值', async () => {
    const { dialog } = await openFreePicker()
    const hue = within(dialog).getByRole('slider', { name: '自由选色色相' })
    const hexInput = within(dialog).getByRole('textbox', {
      name: '自由选色色号',
    }) as HTMLInputElement

    fireEvent.pointerDown(hue, { pointerId: 4 })
    fireEvent.change(hue, { target: { value: '120' } })
    fireEvent.pointerUp(hue, { pointerId: 4 })
    const baseHsv = colord('#8b5cf6').toHsv()
    const expected = colord({ h: 120, s: baseHsv.s, v: baseHsv.v }).toHex()
    expect(hexInput.value.toLowerCase()).toBe(expected)
    expect(useThemeStore.getState().customColor).toBe(expected)
  })
})

describe('ThemeColorSection 取色浮层 Esc 分层栈（#224）', () => {
  beforeEach(() => {
    useOverlayStore.setState({ blockers: {} })
    useThemeStore.setState({
      currentThemeId: 'custom',
      customColor: '#8b5cf6',
      adaptiveColor: null,
    })
  })

  it('按 Esc 关闭自定义色板浮层并把焦点还给入口按钮', async () => {
    render(<ThemeColorSection />)
    const trigger = screen.getByRole('button', { name: '自定义主题色' })
    expect(hasBlockingOverlay()).toBe(false)
    fireEvent.click(trigger)
    expect(screen.getByRole('dialog', { name: '自定义主题色取色' })).toBeInTheDocument()
    expect(hasBlockingOverlay()).toBe(true)

    fireEvent.keyDown(window, { key: 'Escape' })

    expect(screen.getByRole('dialog', { name: '自定义主题色取色' })).toHaveAttribute(
      'data-state',
      'closing'
    )
    expect(hasBlockingOverlay()).toBe(false)
    expect(trigger).toHaveFocus()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '自定义主题色取色' })).toBeNull()
    })
  })

  it('后登记的高层先消费 Esc，顶层关闭后再次 Esc 才关闭取色浮层', async () => {
    render(<ThemeColorSection />)
    const trigger = screen.getByRole('button', { name: '自由选色主题色' })
    fireEvent.click(trigger)
    expect(screen.getByRole('dialog', { name: '自由选色主题色取色' })).toBeInTheDocument()

    const upper = vi.fn()
    const remove = pushEscapeHandler(upper)
    try {
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(upper).toHaveBeenCalledTimes(1)
      expect(screen.getByRole('dialog', { name: '自由选色主题色取色' })).toBeInTheDocument()
    } finally {
      remove()
    }

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: '自由选色主题色取色' })).toHaveAttribute(
      'data-state',
      'closing'
    )
    expect(trigger).toHaveFocus()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '自由选色主题色取色' })).toBeNull()
    })
  })
})
