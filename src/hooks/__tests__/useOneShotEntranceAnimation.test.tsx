import { Activity, StrictMode, act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '../../test/utils'
import { useOneShotEntranceAnimation } from '../useOneShotEntranceAnimation'

function EntranceProbe() {
  const { ref, className } = useOneShotEntranceAnimation<HTMLDivElement>()
  return (
    <div ref={ref} data-testid="entrance-card" className={className}>
      入场卡片
    </div>
  )
}

function ActivityHarness({ active }: { active: boolean }) {
  return (
    <Activity mode={active ? 'visible' : 'hidden'}>
      <EntranceProbe />
    </Activity>
  )
}

function waitForFrame() {
  return act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
}

describe('useOneShotEntranceAnimation', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('首次显示保留入场动画，首帧后 Activity 隐藏中断再恢复不重播', async () => {
    const { rerender } = render(<ActivityHarness active />)
    const card = screen.getByTestId('entrance-card')
    expect(card).toHaveClass('animate-card-in')

    await waitForFrame()
    rerender(<ActivityHarness active={false} />)
    expect(screen.getByTestId('entrance-card')).not.toBeVisible()

    rerender(<ActivityHarness active />)
    expect(screen.getByTestId('entrance-card')).toBeVisible()
    expect(screen.getByTestId('entrance-card')).not.toHaveClass('animate-card-in')
  })

  it('动画正常结束后移除动画类，随后 Activity 隐藏再显示不重播', () => {
    const { rerender } = render(<ActivityHarness active />)
    const card = screen.getByTestId('entrance-card')
    expect(card).toHaveClass('animate-card-in')

    fireEvent.animationStart(card)
    fireEvent.animationEnd(card)
    expect(card).not.toHaveClass('animate-card-in')

    rerender(<ActivityHarness active={false} />)
    rerender(<ActivityHarness active />)
    expect(screen.getByTestId('entrance-card')).not.toHaveClass('animate-card-in')
  })

  it('StrictMode 挂载-清理-重挂不误伤首次入场动画', async () => {
    render(
      <StrictMode>
        <ActivityHarness active />
      </StrictMode>
    )
    const card = screen.getByTestId('entrance-card')
    expect(card).toHaveClass('animate-card-in')

    await waitForFrame()
    expect(screen.getByTestId('entrance-card')).toHaveClass('animate-card-in')
  })

  it('减少动态效果等无动画事件场景由兜底定时器移除动画类', () => {
    vi.useFakeTimers()
    render(<ActivityHarness active />)
    const card = screen.getByTestId('entrance-card')
    expect(card).toHaveClass('animate-card-in')

    act(() => {
      vi.advanceTimersByTime(500)
    })
    expect(card).not.toHaveClass('animate-card-in')
  })
})
