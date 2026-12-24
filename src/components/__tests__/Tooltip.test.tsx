import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import Tooltip from '../Tooltip'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function mockAnchorRect(rect: Partial<DOMRect>) {
  const full = {
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: 0,
    height: 0,
    toJSON: () => ({}),
    ...rect,
  } as DOMRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(full)
}

describe('Tooltip', () => {
  it('renders tooltip via portal on document.body with fixed positioning and top z-index', () => {
    render(
      <div data-testid="clipped-parent" style={{ overflow: 'hidden' }}>
        <Tooltip label="随专辑 · 主色跟着当前歌曲封面的主色变">
          <button>按钮</button>
        </Tooltip>
      </div>
    )

    const tip = screen.getByRole('tooltip')
    // 挂到 body 下，不再受被 overflow:hidden / 侧栏 stacking context 限制的父容器影响
    expect(tip.parentElement).toBe(document.body)
    expect(tip.className).toContain('fixed')
    expect(tip.className).toContain('z-[9999]')
    // 以 max-content 撑开宽度，避免贴近右边缘时被挤出竖排
    expect(tip.className).toContain('w-max')
    // 保留圆角与内边距，避免出现紧贴文字的细黑条
    expect(tip.className).toContain('rounded-[10px]')
    expect(tip.className).toContain('px-3')
    expect(tip.className).toContain('py-1.5')
    expect(tip.className).toContain('opacity-0')
    expect(tip.textContent).toBe('随专辑 · 主色跟着当前歌曲封面的主色变')
  })

  it('shows above the anchor with fixed coordinates on mouse enter and hides on leave', () => {
    mockAnchorRect({ left: 200, top: 100, right: 240, bottom: 136, width: 40, height: 36 })
    render(
      <Tooltip label="提示文字" side="top" align="center">
        <button>按钮</button>
      </Tooltip>
    )

    const tip = screen.getByRole('tooltip')
    fireEvent.mouseEnter(screen.getByRole('button'))

    expect(tip.className).toContain('opacity-100')
    // 居中对齐：left = 200 + 40/2 = 220；top = 100 - 6 = 94；translate(-50%, -100%)
    expect(tip.style.position).toBe('fixed')
    expect(tip.style.left).toBe('220px')
    expect(tip.style.top).toBe('94px')
    expect(tip.style.transform).toBe('translate(-50%, -100%)')

    fireEvent.mouseLeave(screen.getByRole('button'))
    expect(tip.className).toContain('opacity-0')
  })

  it('supports right/bottom alignment for buttons near the right edge', () => {
    mockAnchorRect({ left: 300, top: 50, right: 336, bottom: 86, width: 36, height: 36 })
    render(
      <Tooltip label="关闭" side="bottom" align="right">
        <button>关闭</button>
      </Tooltip>
    )

    const tip = screen.getByRole('tooltip')
    fireEvent.mouseEnter(screen.getByRole('button'))

    expect(tip.style.left).toBe('336px')
    expect(tip.style.top).toBe('92px')
    expect(tip.style.transform).toBe('translate(-100%, 0)')
  })

  it('supports side="right" vertically centered beside the anchor', () => {
    mockAnchorRect({ left: 10, top: 200, right: 78, bottom: 600, width: 68, height: 400 })
    render(
      <Tooltip label="右键切换菜单栏状态" side="right" align="center">
        <span>空白区</span>
      </Tooltip>
    )

    const tip = screen.getByRole('tooltip')
    fireEvent.mouseEnter(screen.getByText('空白区'))

    // 右侧提示：left = right + 6 = 84；top = 200 + 400/2 = 400；translate(0, -50%)
    expect(tip.style.left).toBe('84px')
    expect(tip.style.top).toBe('400px')
    expect(tip.style.transform).toBe('translate(0, -50%)')
    expect(tip.className).toContain('opacity-100')
  })

  it('opens on keyboard focus and closes on blur', () => {
    mockAnchorRect({ left: 10, top: 20, right: 50, bottom: 56, width: 40, height: 36 })
    render(
      <Tooltip label="键盘可达" side="bottom" align="left">
        <button>按钮</button>
      </Tooltip>
    )

    const tip = screen.getByRole('tooltip')
    const btn = screen.getByRole('button')
    fireEvent.focus(btn)
    expect(tip.className).toContain('opacity-100')
    expect(tip.style.transform).toBe('translate(0, 0)')

    fireEvent.blur(btn)
    expect(tip.className).toContain('opacity-0')
  })

  it('hides when the page scrolls while open', () => {
    mockAnchorRect({ left: 10, top: 20, right: 50, bottom: 56, width: 40, height: 36 })
    render(
      <Tooltip label="滚动就收">
        <button>按钮</button>
      </Tooltip>
    )

    const tip = screen.getByRole('tooltip')
    fireEvent.mouseEnter(screen.getByRole('button'))
    expect(tip.className).toContain('opacity-100')

    fireEvent.scroll(window)
    expect(tip.className).toContain('opacity-0')
  })

  it('description 在悬停超过 descriptionDelay 后才追加显示', () => {
    vi.useFakeTimers()
    try {
      render(
        <Tooltip label="随机热播" description="增加高播放次数歌曲的权重" descriptionDelay={500}>
          <button>模式</button>
        </Tooltip>
      )
      const button = screen.getByRole('button', { name: '模式' })
      const tip = screen.getByRole('tooltip')
      fireEvent.mouseEnter(button)
      expect(tip.textContent).toBe('随机热播')
      act(() => {
        vi.advanceTimersByTime(499)
      })
      expect(tip.textContent).toBe('随机热播')
      act(() => {
        vi.advanceTimersByTime(1)
      })
      expect(tip.textContent).toBe('随机热播增加高播放次数歌曲的权重')
      fireEvent.mouseLeave(button)
      expect(tip.textContent).toBe('随机热播')
    } finally {
      vi.useRealTimers()
    }
  })

  it('supports side="left" vertically centered beside the anchor', () => {
    mockAnchorRect({ left: 900, top: 400, right: 924, bottom: 424, width: 24, height: 24 })
    render(
      <Tooltip label="样式1" side="left" align="center">
        <button>圆点</button>
      </Tooltip>
    )

    const tip = screen.getByRole('tooltip')
    fireEvent.mouseEnter(screen.getByRole('button'))

    expect(tip.style.left).toBe('894px')
    expect(tip.style.top).toBe('412px')
    expect(tip.style.transform).toBe('translate(-100%, -50%)')
  })

  it('waits for the configured delay before showing and cancels on leave', () => {
    vi.useFakeTimers()
    try {
      mockAnchorRect({ left: 300, top: 100, right: 400, bottom: 136, width: 100, height: 36 })
      render(
        <Tooltip label="这么装 你也要学English？" delay={900}>
          <button>English</button>
        </Tooltip>
      )

      const tip = screen.getByRole('tooltip')
      const btn = screen.getByRole('button')
      fireEvent.mouseEnter(btn)
      expect(tip.className).toContain('opacity-0')
      act(() => {
        vi.advanceTimersByTime(899)
      })
      expect(tip.className).toContain('opacity-0')

      act(() => {
        vi.advanceTimersByTime(1)
      })
      expect(tip.className).toContain('opacity-100')

      // 再次悬停后立刻离开：未到延迟时间不得显示
      fireEvent.mouseLeave(btn)
      expect(tip.className).toContain('opacity-0')
      fireEvent.mouseEnter(btn)
      fireEvent.mouseLeave(btn)
      act(() => {
        vi.advanceTimersByTime(1000)
      })
      expect(tip.className).toContain('opacity-0')
    } finally {
      vi.useRealTimers()
    }
  })

  it('disabled 时不渲染提示层，也不会因悬停 / 聚焦显示', () => {
    const { rerender } = render(
      <Tooltip label="展开侧栏" side="right" align="center" disabled>
        <button type="button">展开</button>
      </Tooltip>
    )
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.mouseEnter(screen.getByRole('button'))
    fireEvent.focus(screen.getByRole('button'))
    expect(screen.queryByRole('tooltip')).toBeNull()

    rerender(
      <Tooltip label="展开侧栏" side="right" align="center">
        <button type="button">展开</button>
      </Tooltip>
    )
    expect(screen.getByRole('tooltip')).toBeInTheDocument()
  })
})
