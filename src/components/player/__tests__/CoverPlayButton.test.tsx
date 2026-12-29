import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen } from '../../../test/utils'
import CoverPlayButton from '../CoverPlayButton'
import { HOVER_HINT_SHOW_DELAY_MS } from '../../Tooltip'

describe('CoverPlayButton', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('渲染封面与毛玻璃播放圆，点击触发播放回调且不再播放外扩色环', () => {
    const onPlay = vi.fn()
    const { container } = render(
      <CoverPlayButton
        tooltipLabel="点击封面播放全部歌曲"
        ariaLabel="播放歌单 通勤（封面）"
        onPlay={onPlay}
      >
        <div data-testid="cover-art" />
      </CoverPlayButton>
    )

    const button = screen.getByRole('button', { name: '播放歌单 通勤（封面）' })
    expect(button).toHaveClass(
      'play-cover-trigger',
      'dock-hover-scale',
      '[--dock-press-scale:0.94]',
      'rounded-[24px]'
    )
    expect(screen.getByTestId('cover-art')).toBeInTheDocument()

    const orb = container.querySelector('.play-cover-orb') as HTMLElement
    expect(orb).not.toBeNull()
    expect(orb).toHaveClass('rounded-full', 'text-white', 'backdrop-blur-xs', 'shadow-lg')
    expect(orb).not.toHaveClass('group-active:scale-[0.88]')
    expect(orb.style.backgroundColor).toBe('')

    expect(button.querySelector('.play-cover-scrim')).not.toBeNull()

    fireEvent.click(button)
    expect(onPlay).toHaveBeenCalledTimes(1)
    expect(orb.className).not.toMatch(/is-flash-/)

    act(() => {
      vi.advanceTimersByTime(480)
    })
    expect(orb.className).not.toMatch(/is-flash-/)
  })

  it('自定义圆角类同时作用于按钮与遮罩', () => {
    render(
      <CoverPlayButton
        tooltipLabel="点击封面随机播放全部歌曲"
        ariaLabel="播放歌手 周杰伦（封面）"
        onPlay={vi.fn()}
        shapeClassName="rounded-full"
      >
        <div data-testid="cover-art" />
      </CoverPlayButton>
    )

    const button = screen.getByRole('button', { name: '播放歌手 周杰伦（封面）' })
    expect(button).toHaveClass('play-cover-trigger', 'rounded-full')
    const overlay = button.querySelector('span[aria-hidden="true"]') as HTMLElement
    expect(overlay).toHaveClass('rounded-full')
  })

  it('禁用态不触发播放；右键菜单与上下文提示透传', () => {
    const onPlay = vi.fn()
    const onContextMenu = vi.fn()
    const { rerender } = render(
      <CoverPlayButton
        tooltipLabel="点击封面随机播放整张专辑"
        ariaLabel="播放专辑 叶惠美（封面）"
        onPlay={onPlay}
        disabled
      >
        <div />
      </CoverPlayButton>
    )

    const disabledButton = screen.getByRole('button', { name: '播放专辑 叶惠美（封面）' })
    expect(disabledButton).toBeDisabled()
    expect(disabledButton).not.toHaveAttribute('data-context-hint')
    fireEvent.click(disabledButton)
    expect(onPlay).not.toHaveBeenCalled()

    rerender(
      <CoverPlayButton
        tooltipLabel="点击封面随机播放整张专辑"
        ariaLabel="播放专辑 叶惠美（封面）"
        onPlay={onPlay}
        onContextMenu={onContextMenu}
      >
        <div />
      </CoverPlayButton>
    )
    const activeButton = screen.getByRole('button', { name: '播放专辑 叶惠美（封面）' })
    expect(activeButton).toHaveAttribute('data-context-hint', 'true')
    fireEvent.contextMenu(activeButton)
    expect(onContextMenu).toHaveBeenCalledTimes(1)
  })

  it('悬停显示传入的工具提示文案', () => {
    render(
      <CoverPlayButton
        tooltipLabel="点击封面随机播放整张专辑"
        ariaLabel="播放专辑 叶惠美（封面）"
        onPlay={vi.fn()}
      >
        <div />
      </CoverPlayButton>
    )

    fireEvent.mouseEnter(screen.getByRole('button', { name: '播放专辑 叶惠美（封面）' }))
    act(() => {
      vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS)
    })
    expect(screen.getByRole('tooltip')).toHaveTextContent('点击封面随机播放整张专辑')
  })
})
