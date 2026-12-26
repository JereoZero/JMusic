import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import Tooltip from '../Tooltip'
import {
  HOVER_HINT_SHOW_DELAY_MS,
  HOVER_HINT_DESCRIPTION_DELAY_MS,
  resolveTooltipSide,
} from '../hoverHintShared'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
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

describe('Tooltip 时序常量', () => {
  it('悬停延迟与第二行延迟使用统一常量', () => {
    expect(HOVER_HINT_SHOW_DELAY_MS).toBe(350)
    expect(HOVER_HINT_DESCRIPTION_DELAY_MS).toBe(600)
  })
})

describe('Tooltip', () => {
  it('通过 Portal 挂到 body，fixed 定位、最高层级与统一样式', () => {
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
    expect(tip.className).toContain('py-2')
    expect(tip.className).toContain('opacity-0')
    expect(tip.textContent).toBe('随专辑 · 主色跟着当前歌曲封面的主色变')
  })

  it('鼠标悬停 350ms 后才显示，提前离开则取消', () => {
    vi.useFakeTimers()
    mockAnchorRect({ left: 200, top: 100, right: 240, bottom: 136, width: 40, height: 36 })
    render(
      <Tooltip label="提示文字" side="top" align="center">
        <button>按钮</button>
      </Tooltip>
    )

    const tip = screen.getByRole('tooltip')
    const btn = screen.getByRole('button')
    fireEvent.mouseEnter(btn)
    // 未到 350ms 不显示
    act(() => {
      vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS - 1)
    })
    expect(tip.className).toContain('opacity-0')

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(tip.className).toContain('opacity-100')

    // 再次悬停后立刻离开：未到延迟时间不得显示
    fireEvent.mouseLeave(btn)
    fireEvent.mouseEnter(btn)
    fireEvent.mouseLeave(btn)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(tip.className).toContain('opacity-0')
  })

  it('键盘聚焦立即显示，失焦隐藏', () => {
    mockAnchorRect({ left: 10, top: 20, right: 50, bottom: 56, width: 40, height: 36 })
    render(
      <Tooltip label="键盘可达" side="bottom" align="left">
        <button>按钮</button>
      </Tooltip>
    )

    const tip = screen.getByRole('tooltip')
    const btn = screen.getByRole('button')
    fireEvent.focus(btn)
    // 聚焦不等悬停延迟，立即可见
    expect(tip.className).toContain('opacity-100')
    expect(tip.style.transform).toMatch(/^translate\(0(px)?(, 0(px)?)?\)$/)

    fireEvent.blur(btn)
    expect(tip.className).toContain('opacity-0')
  })

  it('第二行说明在主提示显示后再停留 600ms 才出现，移出立即取消', () => {
    vi.useFakeTimers()
    render(
      <Tooltip label="随机热播" description="增加高播放次数歌曲的权重">
        <button>模式</button>
      </Tooltip>
    )
    const button = screen.getByRole('button', { name: '模式' })
    const tip = screen.getByRole('tooltip')
    fireEvent.mouseEnter(button)

    // 先等悬停延迟，主提示出现
    act(() => {
      vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS)
    })
    expect(tip.textContent).toBe('随机热播')

    act(() => {
      vi.advanceTimersByTime(HOVER_HINT_DESCRIPTION_DELAY_MS - 1)
    })
    expect(tip.textContent).toBe('随机热播')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(tip.textContent).toBe('随机热播增加高播放次数歌曲的权重')

    fireEvent.mouseLeave(button)
    expect(tip.textContent).toBe('随机热播')
  })

  it('支持 bottom/right/left 对齐定位', () => {
    vi.useFakeTimers()
    mockAnchorRect({ left: 300, top: 50, right: 336, bottom: 86, width: 36, height: 36 })
    render(
      <Tooltip label="关闭" side="bottom" align="right">
        <button>关闭</button>
      </Tooltip>
    )
    const tip = screen.getByRole('tooltip')
    fireEvent.mouseEnter(screen.getByRole('button'))
    act(() => {
      vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS)
    })
    expect(tip.style.left).toBe('336px')
    expect(tip.style.top).toBe('92px')
    expect(tip.style.transform).toMatch(/^translate\(-100%(, 0(px)?)?\)$/)
  })

  it('顶部空间不足时自动翻到下方，底部空间不足时翻到上方（#242）', () => {
    const topButton = {
      left: 200,
      right: 320,
      top: 8,
      bottom: 52,
      width: 120,
      height: 44,
    } as DOMRect
    expect(resolveTooltipSide('top', topButton, 160, 32, 1024, 768)).toBe('bottom')
    expect(resolveTooltipSide('top', topButton, 160, 32, 1024, 768)).not.toBe('top')

    const bottomButton = {
      left: 200,
      right: 300,
      top: 712,
      bottom: 752,
      width: 100,
      height: 40,
    } as DOMRect
    expect(resolveTooltipSide('bottom', bottomButton, 100, 32, 1024, 768)).toBe('top')

    const middleButton = {
      left: 200,
      right: 300,
      top: 300,
      bottom: 340,
      width: 100,
      height: 40,
    } as DOMRect
    expect(resolveTooltipSide('top', middleButton, 100, 32, 1024, 768)).toBe('top')
    // 尺寸未测量时沿用调用方指定方向（兼容 jsdom / 首帧）
    expect(resolveTooltipSide('top', topButton, 0, 0, 1024, 768)).toBe('top')
  })

  it('side="right" 垂直居中锚定在控件右侧', () => {
    vi.useFakeTimers()
    mockAnchorRect({ left: 10, top: 200, right: 78, bottom: 600, width: 68, height: 400 })
    render(
      <Tooltip label="右键切换菜单栏状态" side="right" align="center">
        <span>空白区</span>
      </Tooltip>
    )
    const tip = screen.getByRole('tooltip')
    fireEvent.mouseEnter(screen.getByText('空白区'))
    act(() => {
      vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS)
    })
    expect(tip.style.left).toBe('84px')
    expect(tip.style.top).toBe('400px')
    expect(tip.style.transform).toMatch(/^translate\(0(px)?, -50%\)$/)
    expect(tip.className).toContain('opacity-100')
  })

  it('side="left" 垂直居中锚定在控件左侧', () => {
    vi.useFakeTimers()
    mockAnchorRect({ left: 900, top: 400, right: 924, bottom: 424, width: 24, height: 24 })
    render(
      <Tooltip label="样式1" side="left" align="center">
        <button>圆点</button>
      </Tooltip>
    )
    const tip = screen.getByRole('tooltip')
    fireEvent.mouseEnter(screen.getByRole('button'))
    act(() => {
      vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS)
    })
    expect(tip.style.left).toBe('894px')
    expect(tip.style.top).toBe('412px')
    expect(tip.style.transform).toBe('translate(-100%, -50%)')
  })

  // 打开期间的统一隐藏时机
  const hideCases: Array<[string, () => void]> = [
    ['pointerdown', () => fireEvent.pointerDown(document.body)],
    ['wheel', () => fireEvent.wheel(document.body)],
    ['scroll', () => fireEvent.scroll(window)],
    ['resize', () => fireEvent.resize(window)],
    ['contextmenu', () => fireEvent.contextMenu(document.body)],
    ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
    ['窗口失焦', () => window.dispatchEvent(new Event('blur'))],
  ]

  hideCases.forEach(([name, trigger]) => {
    it(`打开时 ${name} 立即隐藏`, () => {
      vi.useFakeTimers()
      mockAnchorRect({ left: 10, top: 20, right: 50, bottom: 56, width: 40, height: 36 })
      render(
        <Tooltip label="滚动就收">
          <button>按钮</button>
        </Tooltip>
      )
      const tip = screen.getByRole('tooltip')
      fireEvent.mouseEnter(screen.getByRole('button'))
      act(() => {
        vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS)
      })
      expect(tip.className).toContain('opacity-100')

      act(() => {
        trigger()
      })
      expect(tip.className).toContain('opacity-0')
    })
  })

  it('同一时间只显示一个悬停提示：第二个提示出现时旧提示立即关闭', () => {
    vi.useFakeTimers()
    render(
      <>
        <Tooltip label="提示甲">
          <button>甲</button>
        </Tooltip>
        <Tooltip label="提示乙">
          <button>乙</button>
        </Tooltip>
      </>
    )
    const tips = screen.getAllByRole('tooltip')
    expect(tips).toHaveLength(2)

    fireEvent.mouseEnter(screen.getByRole('button', { name: '甲' }))
    act(() => {
      vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS)
    })
    expect(tips[0].className).toContain('opacity-100')
    expect(tips[1].className).toContain('opacity-0')

    fireEvent.mouseEnter(screen.getByRole('button', { name: '乙' }))
    act(() => {
      vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS)
    })
    expect(tips[1].className).toContain('opacity-100')
    // 旧提示被全局单实例注册立即关闭
    expect(tips[0].className).toContain('opacity-0')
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

describe('Tooltip 悬停恢复回归', () => {
  it('指针在按钮内移动不会重置 350ms 倒计时', () => {
    vi.useFakeTimers()
    mockAnchorRect({ left: 200, top: 100, right: 240, bottom: 136, width: 40, height: 36 })
    render(
      <Tooltip label="悬停恢复">
        <button>按钮</button>
      </Tooltip>
    )
    const tip = screen.getByRole('tooltip')
    const btn = screen.getByRole('button')
    fireEvent.mouseEnter(btn)
    act(() => {
      vi.advanceTimersByTime(200)
    })
    fireEvent.mouseMove(btn)
    act(() => {
      vi.advanceTimersByTime(150)
    })
    expect(tip.className).toContain('opacity-100')
  })

  it('提示被瞬时滚动隐藏后，鼠标仍停在按钮上时移动即可恢复', () => {
    vi.useFakeTimers()
    mockAnchorRect({ left: 200, top: 100, right: 240, bottom: 136, width: 40, height: 36 })
    render(
      <Tooltip label="滚动后恢复">
        <button>按钮</button>
      </Tooltip>
    )
    const tip = screen.getByRole('tooltip')
    const btn = screen.getByRole('button')
    fireEvent.mouseEnter(btn)
    act(() => {
      vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS)
    })
    expect(tip.className).toContain('opacity-100')

    // 任意滚动事件会收起提示；指针没有离开按钮
    act(() => {
      window.dispatchEvent(new Event('scroll'))
    })
    expect(tip.className).toContain('opacity-0')

    fireEvent.mouseMove(btn)
    act(() => {
      vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS)
    })
    expect(tip.className).toContain('opacity-100')
  })

  it('禁用解除时若鼠标仍在按钮上，补一次悬停显示调度', () => {
    vi.useFakeTimers()
    mockAnchorRect({ left: 200, top: 100, right: 240, bottom: 136, width: 40, height: 36 })
    const { rerender } = render(
      <Tooltip label="解除禁用恢复" disabled>
        <button>按钮</button>
      </Tooltip>
    )
    const btn = screen.getByRole('button')
    fireEvent.mouseEnter(btn)
    rerender(
      <Tooltip label="解除禁用恢复">
        <button>按钮</button>
      </Tooltip>
    )
    act(() => {
      vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS)
    })
    expect(screen.getByRole('tooltip').className).toContain('opacity-100')
  })
})
