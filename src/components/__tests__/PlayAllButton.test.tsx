import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import PlayAllButton from '../PlayAllButton'

describe('PlayAllButton', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('顶部按钮的悬停提示默认显示在下方，不盖住按钮文字（#242）', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.getAttribute('role') === 'tooltip') {
        return {
          x: 0,
          y: 0,
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
          toJSON: () => ({}),
        } as DOMRect
      }
      return {
        x: 100,
        y: 24,
        top: 24,
        left: 100,
        right: 220,
        bottom: 68,
        width: 120,
        height: 44,
        toJSON: () => ({}),
      } as DOMRect
    })
    render(<PlayAllButton onPlayAll={vi.fn()} />)
    fireEvent.focus(screen.getByRole('button', { name: '播放全部' }))
    const tip = screen.getByRole('tooltip')
    expect(tip.style.top).toBe('74px')
    expect(tip.style.transform).toBe('translate(-50%, 0)')
  })

  it('是单个按钮：没有下拉菜单按钮，点击只触发一次 onPlayAll', () => {
    const onPlayAll = vi.fn()
    render(<PlayAllButton onPlayAll={onPlayAll} />)

    expect(screen.queryByRole('button', { name: '更多播放方式' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '播放全部' }))
    expect(onPlayAll).toHaveBeenCalledTimes(1)
  })

  it('Shift + 点击不再切换为从头播放，仍走同一回调', () => {
    const onPlayAll = vi.fn()
    render(<PlayAllButton onPlayAll={onPlayAll} />)

    fireEvent.click(screen.getByRole('button', { name: '播放全部' }), { shiftKey: true })
    expect(onPlayAll).toHaveBeenCalledTimes(1)
  })

  it('点击触发脉冲反馈，并采用均衡外阴影与更柔和的文字阴影', () => {
    const onPlayAll = vi.fn()
    render(<PlayAllButton onPlayAll={onPlayAll} />)
    const button = screen.getByRole('button', { name: '播放全部' })
    expect(button.style.boxShadow).toContain('0 14px 30px -18px')
    expect(button.style.boxShadow).not.toContain('0 10px 24px -12px')
    expect(button.style.textShadow).toContain('0 5px 14px')
    expect(button.style.textShadow).not.toContain('0 1px 2px')
    fireEvent.click(button)
    expect(button.className).toMatch(/is-flash-[ab]/)
    expect(onPlayAll).toHaveBeenCalledTimes(1)
  })

  it('保持常亮主题色主按钮样式，禁用时仍可正确禁用', () => {
    const onPlayAll = vi.fn()
    const { rerender } = render(<PlayAllButton onPlayAll={onPlayAll} />)
    const button = screen.getByRole('button', { name: '播放全部' })
    expect(button.style.backgroundColor).toBe('var(--primary-color)')
    expect(button.textContent).toBe('播放全部')

    rerender(<PlayAllButton onPlayAll={onPlayAll} disabled />)
    expect(screen.getByRole('button', { name: '播放全部' })).toBeDisabled()
  })
})
