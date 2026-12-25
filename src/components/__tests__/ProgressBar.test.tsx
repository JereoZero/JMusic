import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react'
import ProgressBar from '../player/ProgressBar'

const { playerState, listeners } = vi.hoisted(() => {
  type PlayerState = { currentTime: number; currentSong: { path: string } }
  const state: PlayerState = {
    currentTime: 10,
    currentSong: { path: '/song-a.mp3' },
  }
  return {
    playerState: state,
    listeners: new Set<(next: PlayerState) => void>(),
  }
})

vi.mock('../../stores/playerStore', () => ({
  usePlayerStore: {
    getState: () => playerState,
    subscribe: (fn: (state: typeof playerState) => void) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
  },
}))

vi.mock('../../stores/themeStore', () => ({
  useThemeStore: () => '#f97316',
  selectPrimaryColor: () => '#f97316',
}))

function dispatchWheel(el: Element, deltaY: number) {
  const evt = new Event('wheel', { bubbles: true, cancelable: true })
  Object.defineProperty(evt, 'deltaY', { value: deltaY })
  act(() => {
    el.dispatchEvent(evt)
  })
  return evt
}

describe('ProgressBar', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    playerState.currentTime = 10
    playerState.currentSong = { path: '/song-a.mp3' }
    listeners.clear()
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('滚轮连续调节只移动进度条预览，停下 200ms 后才只 seek 一次', async () => {
    const onSeek = vi.fn((t: number) => {
      playerState.currentTime = t
    })
    render(<ProgressBar duration={100} onSeek={onSeek} />)
    const slider = screen.getByRole('slider', { name: '播放进度' })

    // 每次向上滚 +0.5s：10 → 10.5 → 11
    dispatchWheel(slider, -100)
    dispatchWheel(slider, -100)
    expect(onSeek).not.toHaveBeenCalled()
    expect(slider).toHaveAttribute('aria-valuenow', '11')

    // 150ms 内尚未触发；再滚一次会重置 200ms 防抖
    act(() => {
      vi.advanceTimersByTime(150)
    })
    expect(onSeek).not.toHaveBeenCalled()
    dispatchWheel(slider, -100) // 11.5
    act(() => {
      vi.advanceTimersByTime(150)
    })
    expect(onSeek).not.toHaveBeenCalled()

    await act(async () => {
      vi.advanceTimersByTime(50)
      await Promise.resolve()
    })
    expect(onSeek).toHaveBeenCalledTimes(1)
    expect(onSeek).toHaveBeenCalledWith(11.5)
    expect(slider).toHaveAttribute('aria-valuenow', '11')
  })

  it('旧 seek 的 Promise 晚到结算时不会解锁新滚轮预览或回写旧位置（#249）', async () => {
    let resolveFirst!: () => void
    const firstSeek = new Promise<void>((resolve) => {
      resolveFirst = resolve
    })
    const onSeek = vi
      .fn()
      .mockReturnValueOnce(firstSeek)
      .mockImplementationOnce((t: number) => {
        playerState.currentTime = t
      })

    render(<ProgressBar duration={100} onSeek={onSeek} />)
    const slider = screen.getByRole('slider', { name: '播放进度' })

    // 第一次滚轮：200ms 后发起 seek(10.5)，Promise 挂起
    dispatchWheel(slider, -100)
    await act(async () => {
      vi.advanceTimersByTime(200)
      await Promise.resolve()
    })
    expect(onSeek).toHaveBeenCalledTimes(1)
    expect(onSeek).toHaveBeenNthCalledWith(1, 10.5)

    // 旧 seek 未结算时再次滚动：预览推进到 11，并开启新一轮请求
    dispatchWheel(slider, -100)
    expect(slider).toHaveAttribute('aria-valuenow', '11')

    // 旧 Promise 此时才结算：不得解锁 pending，也不得把预览从 11 拽回旧值
    await act(async () => {
      resolveFirst()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(slider).toHaveAttribute('aria-valuenow', '11')

    // 新的 200ms 定时器仍正常提交最新目标，只 seek 一次
    await act(async () => {
      vi.advanceTimersByTime(200)
      await Promise.resolve()
    })
    expect(onSeek).toHaveBeenCalledTimes(2)
    expect(onSeek).toHaveBeenNthCalledWith(2, 11)
    expect(slider).toHaveAttribute('aria-valuenow', '11')
  })

  it('滚轮后立即点击进度条会取消延迟 seek，只按点击位置 seek 一次', async () => {
    const onSeek = vi.fn((t: number) => {
      playerState.currentTime = t
    })
    render(<ProgressBar duration={100} onSeek={onSeek} />)
    const slider = screen.getByRole('slider', { name: '播放进度' })
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 100,
      bottom: 24,
      width: 100,
      height: 24,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect)

    dispatchWheel(slider, -100) // 预览到 10.5，延迟定时器挂起
    fireEvent.click(slider, { clientX: 50 }) // 点击到 50%

    expect(onSeek).toHaveBeenCalledTimes(1)
    expect(onSeek).toHaveBeenCalledWith(50)

    // 原先挂起的滚轮延迟已被取消，不会再二次 seek
    await act(async () => {
      vi.advanceTimersByTime(400)
      await Promise.resolve()
    })
    expect(onSeek).toHaveBeenCalledTimes(1)
  })

  it('样式 3 可隐藏进度条末端 stop indicator，其余进度条仍保留', () => {
    const { container, rerender } = render(
      <ProgressBar duration={100} onSeek={vi.fn()} tone="light" />
    )
    expect(container.querySelector('[data-progress-end-indicator]')).not.toBeNull()
    rerender(<ProgressBar duration={100} onSeek={vi.fn()} tone="light" hideEndIndicator />)
    expect(container.querySelector('[data-progress-end-indicator]')).toBeNull()
  })

  it('样式 2 开启 thumbGlow 时悬停圆钮带玻璃高光与主题色光晕，其余进度条保持纯色', () => {
    const { container, rerender } = render(
      <ProgressBar duration={100} onSeek={vi.fn()} tone="light" />
    )
    const solidThumb = container.querySelector('[data-progress-thumb="solid"]') as HTMLElement
    expect(solidThumb).not.toBeNull()
    expect(solidThumb.style.backgroundImage).toBe('')
    expect(solidThumb.style.boxShadow).toBe('')
    expect(solidThumb.className).toContain('w-3')

    rerender(
      <ProgressBar duration={100} onSeek={vi.fn()} tone="light" hideEndIndicator thumbGlow />
    )
    const glowThumb = container.querySelector('[data-progress-thumb="glow"]') as HTMLElement
    expect(glowThumb).not.toBeNull()
    expect(glowThumb.style.backgroundImage).toContain('radial-gradient')
    // 主题色走 CSS 变量时用 color-mix 派生光晕，避免为取 hex 反订阅 store
    expect(glowThumb.style.boxShadow).toContain(
      'color-mix(in srgb, var(--primary-color) 60%, transparent)'
    )
    expect(glowThumb.className).toContain('w-3.5')
    expect(glowThumb.className).toContain('group-hover:scale-110')

    // 显式传入 hex 强调色（沉浸歌词播放条）仍计算精确 rgba 光晕
    rerender(
      <ProgressBar
        duration={100}
        onSeek={vi.fn()}
        tone="light"
        hideEndIndicator
        thumbGlow
        accentColor="#f97316"
      />
    )
    const hexGlowThumb = container.querySelector('[data-progress-thumb="glow"]') as HTMLElement
    expect(hexGlowThumb.style.boxShadow).toContain('rgba(249, 115, 22')
  })
})
