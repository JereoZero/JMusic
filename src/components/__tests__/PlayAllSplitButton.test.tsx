import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import PlayAllSplitButton from '../PlayAllSplitButton'

describe('PlayAllSplitButton', () => {
  it('主按钮默认随机起点播放', () => {
    const onRandom = vi.fn()
    const onOrdered = vi.fn()
    render(<PlayAllSplitButton onRandomPlay={onRandom} onOrderedPlay={onOrdered} />)
    fireEvent.click(screen.getByRole('button', { name: '播放全部' }))
    expect(onRandom).toHaveBeenCalledTimes(1)
    expect(onOrdered).not.toHaveBeenCalled()
  })

  it('Shift + 点击主按钮从头按顺序播放', () => {
    const onRandom = vi.fn()
    const onOrdered = vi.fn()
    render(<PlayAllSplitButton onRandomPlay={onRandom} onOrderedPlay={onOrdered} />)
    fireEvent.click(screen.getByRole('button', { name: '播放全部' }), { shiftKey: true })
    expect(onOrdered).toHaveBeenCalledTimes(1)
    expect(onRandom).not.toHaveBeenCalled()
  })

  it('下拉菜单可选择「从头按顺序播放」', () => {
    const onRandom = vi.fn()
    const onOrdered = vi.fn()
    render(<PlayAllSplitButton onRandomPlay={onRandom} onOrderedPlay={onOrdered} />)
    const more = screen.getByRole('button', { name: '更多播放方式' })
    fireEvent.click(more)
    expect(screen.getByRole('menu', { name: '播放方式' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: /从头按顺序播放/ }))
    expect(onOrdered).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu', { name: '播放方式' })).toBeNull()
  })
})
