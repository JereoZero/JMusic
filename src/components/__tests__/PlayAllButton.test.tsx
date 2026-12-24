import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import PlayAllButton from '../PlayAllButton'

describe('PlayAllButton', () => {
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

  it('保持常亮主题色主按钮样式，禁用时仍可正确禁用', () => {
    const onPlayAll = vi.fn()
    const { rerender } = render(<PlayAllButton onPlayAll={onPlayAll} />)
    const button = screen.getByRole('button', { name: '播放全部' })
    expect(button.style.backgroundColor).not.toBe('')
    expect(button.textContent).toBe('播放全部')

    rerender(<PlayAllButton onPlayAll={onPlayAll} disabled />)
    expect(screen.getByRole('button', { name: '播放全部' })).toBeDisabled()
  })
})
