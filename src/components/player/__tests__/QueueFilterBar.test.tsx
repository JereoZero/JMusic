import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '../../../test/utils'
import QueueFilterBar from '../QueueFilterBar'

describe('QueueFilterBar 微状态', () => {
  it('筛选输入框焦点边框有过渡，清空按钮挂载/退场带淡入淡出', async () => {
    const onClear = vi.fn()
    const { rerender } = render(
      <QueueFilterBar value="追光" onChange={vi.fn()} onClear={onClear} />
    )
    const input = screen.getByLabelText('筛选播放队列')
    expect(input.className).toContain('transition-[border-color,background-color,box-shadow]')
    expect(input.className).toContain('duration-200')
    expect(input.className).toContain('focus:bg-white/[0.08]')

    const clear = screen.getByLabelText('清空队列筛选')
    expect(clear).toHaveClass('clear-control-pop')
    expect(clear).toHaveAttribute('data-state', 'open')
    fireEvent.click(clear)
    expect(onClear).toHaveBeenCalledTimes(1)

    rerender(<QueueFilterBar value="" onChange={vi.fn()} onClear={onClear} />)
    expect(screen.getByLabelText('清空队列筛选')).toHaveAttribute('data-state', 'closing')
    await waitFor(
      () => {
        expect(screen.queryByLabelText('清空队列筛选')).not.toBeInTheDocument()
      },
      { timeout: 500 }
    )
  })
})
