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

  async function settleWheelFrames(ms = 800) {
    await act(async () => {
      vi.advanceTimersByTime(ms)
      await Promise.resolve()
      await Promise.resolve()
    })
  }

  it('滚轮连续调节先移动预览并带轻微惯性，滑行结束停顿后只 seek 一次', async () => {
    const onSeek = vi.fn((t: number) => {
      playerState.currentTime = t
    })
    render(<ProgressBar duration={100} onSeek={onSeek} />)
    const slider = screen.getByRole('slider', { name: '播放进度' })

    // 每次向上滚 +0.5s；事件当下先落基础步长
    dispatchWheel(slider, -100)
    dispatchWheel(slider, -100)
    expect(onSeek).not.toHaveBeenCalled()
    expect(slider).toHaveAttribute('aria-valuenow', '11')

    // 150ms 内不会触发 seek；滑行惯性让预览继续向前一点
    await settleWheelFrames(150)
    expect(onSeek).not.toHaveBeenCalled()
    const previewAfterFirstBurst = Number(slider.getAttribute('aria-valuenow'))
    expect(previewAfterFirstBurst).toBeGreaterThanOrEqual(11)

    // 再次滚动会继续累加并重置结算防抖
    dispatchWheel(slider, -100)
    await settleWheelFrames(150)
    expect(onSeek).not.toHaveBeenCalled()

    await settleWheelFrames(700)
    expect(onSeek).toHaveBeenCalledTimes(1)
    const committed = onSeek.mock.calls[0][0] as number
    // 惯性额外滑行：最终落点超过纯基础步长 11.5，但被上限约束不会冲到整首歌
    expect(committed).toBeGreaterThan(11.5)
    expect(committed).toBeLessThan(13.5)
    expect(Number(slider.getAttribute('aria-valuenow'))).toBe(Math.floor(committed))
  })

  it('滚轮越快滑行越远：快速连滚的滑行距离大于单次慢滚', async () => {
    const targets: number[] = []
    const onSeek = vi.fn((t: number) => {
      playerState.currentTime = t
      targets.push(t)
    })
    render(<ProgressBar duration={100} onSeek={onSeek} />)
    const slider = screen.getByRole('slider', { name: '播放进度' })

    // 单次慢滚
    dispatchWheel(slider, -100)
    await settleWheelFrames(700)
    const slowTarget = targets[0]

    // 重置并快滚 4 次
    cleanup()
    playerState.currentTime = 10
    targets.length = 0
    render(<ProgressBar duration={100} onSeek={onSeek} />)
    const slider2 = screen.getByRole('slider', { name: '播放进度' })
    dispatchWheel(slider2, -100)
    dispatchWheel(slider2, -100)
    dispatchWheel(slider2, -100)
    dispatchWheel(slider2, -100)
    await settleWheelFrames(900)
    const fastTarget = targets[0]
    expect(slowTarget).toBeGreaterThan(10.5)
    expect(fastTarget).toBeGreaterThan(slowTarget + 1.5)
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

    // 第一次滚轮：惯性滑行结束并停顿后发起 seek，Promise 挂起
    dispatchWheel(slider, -100)
    await settleWheelFrames(800)
    expect(onSeek).toHaveBeenCalledTimes(1)
    const firstTarget = onSeek.mock.calls[0][0] as number
    expect(firstTarget).toBeGreaterThan(10.5)

    // 旧 seek 未结算时再次滚动：预览在新的步长与惯性上继续推进，并开启新一轮请求
    dispatchWheel(slider, -100)
    await settleWheelFrames(32)
    const previewBeforeResolve = Number(slider.getAttribute('aria-valuenow'))
    expect(previewBeforeResolve).toBeGreaterThanOrEqual(Math.floor(firstTarget + 0.5))

    // 旧 Promise 此时才结算：不得解锁 pending，也不得把预览拽回旧值
    await act(async () => {
      resolveFirst()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(Number(slider.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(
      previewBeforeResolve
    )

    // 新一轮滑行 + 200ms 防抖仍正常提交最新目标，只 seek 一次
    await settleWheelFrames(800)
    expect(onSeek).toHaveBeenCalledTimes(2)
    const secondTarget = onSeek.mock.calls[1][0] as number
    expect(secondTarget).toBeGreaterThan(firstTarget + 0.5)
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

  function mockSliderRect(slider: HTMLElement) {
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
  }

  function emitPlayerState() {
    act(() => {
      listeners.forEach((fn) => fn(playerState))
    })
  }

  it('拖拽松手 seek 未落定前忽略旧 store/进度回写，不出现回弹虚影（#S4-16）', async () => {
    let resolveSeek!: () => void
    const onSeek = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSeek = resolve
        })
    )
    render(<ProgressBar duration={100} onSeek={onSeek} />)
    const slider = screen.getByRole('slider', { name: '播放进度' })
    mockSliderRect(slider)

    fireEvent.mouseDown(slider, { clientX: 50 })
    expect(slider).toHaveAttribute('aria-valuenow', '50')

    fireEvent.mouseMove(document, { clientX: 70 })
    act(() => {
      vi.advanceTimersByTime(20)
    })
    expect(slider).toHaveAttribute('aria-valuenow', '70')

    fireEvent.mouseUp(document)
    expect(onSeek).toHaveBeenCalledWith(70)
    expect(slider).toHaveAttribute('aria-valuenow', '70')

    // 松手后、后端 seek 尚未返回时，旧的 currentTime=10 不能把进度条拉回去
    expect(slider).toHaveAttribute('aria-valuenow', '70')
    playerState.currentTime = 10.4
    emitPlayerState()
    expect(slider).toHaveAttribute('aria-valuenow', '70')

    // seek 落定且 store 更新到目标位置后才同步
    playerState.currentTime = 70
    await act(async () => {
      resolveSeek()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(slider).toHaveAttribute('aria-valuenow', '70')
  })

  it('拖拽在进度条外松手后，不会残留 skip 标记吞掉下一次点击（#S4-18）', () => {
    const onSeek = vi.fn((t: number) => {
      playerState.currentTime = t
    })
    render(<ProgressBar duration={100} onSeek={onSeek} />)
    const slider = screen.getByRole('slider', { name: '播放进度' })
    mockSliderRect(slider)

    fireEvent.mouseDown(slider, { clientX: 50 })
    fireEvent.mouseMove(document, { clientX: 70 })
    act(() => {
      vi.advanceTimersByTime(20)
    })
    // 松手发生在进度条外：mouseup 已提交 70s，但不会有紧随其后的 click 来消费 skip 标记
    fireEvent.mouseUp(document)
    expect(onSeek).toHaveBeenCalledTimes(1)
    expect(onSeek).toHaveBeenCalledWith(70)

    onSeek.mockClear()
    fireEvent.click(slider, { clientX: 25 })
    expect(onSeek).toHaveBeenCalledTimes(1)
    expect(onSeek).toHaveBeenCalledWith(25)
    expect(slider).toHaveAttribute('aria-valuenow', '25')
  })

  it('拖拽在进度条内松手只跳过紧随其后的那一次 click，事件循环结束后恢复正常点击（#S4-18）', () => {
    const onSeek = vi.fn((t: number) => {
      playerState.currentTime = t
    })
    render(<ProgressBar duration={100} onSeek={onSeek} />)
    const slider = screen.getByRole('slider', { name: '播放进度' })
    mockSliderRect(slider)

    fireEvent.mouseDown(slider, { clientX: 50 })
    fireEvent.mouseUp(slider)
    expect(onSeek).toHaveBeenCalledTimes(1)
    expect(onSeek).toHaveBeenCalledWith(50)

    // 浏览器在 mouseup 后补发的同一次交互 click 不应重复 seek
    fireEvent.click(slider, { clientX: 20 })
    expect(onSeek).toHaveBeenCalledTimes(1)

    // 即使没有补发 click，跳过窗口也会在下一个事件循环自动失效，不吞后续点击
    act(() => {
      vi.advanceTimersByTime(0)
    })
    fireEvent.click(slider, { clientX: 30 })
    expect(onSeek).toHaveBeenCalledTimes(2)
    expect(onSeek).toHaveBeenNthCalledWith(2, 30)
  })

  it('即时 seek 失败/回滚时回到 store 真实进度，旧 seek 晚到不覆盖新点击', async () => {
    let resolveFirst!: () => void
    let rejectSecond!: (error: Error) => void
    const onSeek = vi
      .fn()
      .mockReturnValueOnce(
        new Promise<void>((resolve) => {
          resolveFirst = resolve
        })
      )
      .mockReturnValueOnce(
        new Promise<void>((_, reject) => {
          rejectSecond = reject
        })
      )
    render(<ProgressBar duration={100} onSeek={onSeek} />)
    const slider = screen.getByRole('slider', { name: '播放进度' })
    mockSliderRect(slider)

    fireEvent.click(slider, { clientX: 40 })
    expect(slider).toHaveAttribute('aria-valuenow', '40')
    fireEvent.click(slider, { clientX: 80 })
    expect(onSeek).toHaveBeenNthCalledWith(2, 80)
    expect(slider).toHaveAttribute('aria-valuenow', '80')

    // 第一次 seek 的 Promise 晚到且 store 仍是旧值：不得覆盖第二次点击预览
    await act(async () => {
      resolveFirst()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(slider).toHaveAttribute('aria-valuenow', '80')

    // 第二次 seek 失败（Promise reject）→ 回到 store 里真实位置 10
    await act(async () => {
      rejectSecond(new Error('seek failed'))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(slider).toHaveAttribute('aria-valuenow', '10')
  })

  it('即时 seek 待结算或拖拽中切歌：立即对齐新歌进度，旧 seek 落定不得写回', async () => {
    let resolveSeek!: () => void
    const onSeek = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSeek = resolve
        })
    )
    render(<ProgressBar duration={100} onSeek={onSeek} />)
    const slider = screen.getByRole('slider', { name: '播放进度' })
    mockSliderRect(slider)

    fireEvent.click(slider, { clientX: 50 })
    expect(slider).toHaveAttribute('aria-valuenow', '50')

    playerState.currentSong = { path: '/song-b.mp3' }
    playerState.currentTime = 5
    emitPlayerState()
    expect(slider).toHaveAttribute('aria-valuenow', '5')

    await act(async () => {
      resolveSeek()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(slider).toHaveAttribute('aria-valuenow', '5')
  })

  it('进度条末端不渲染多余的小圆点（正常界面 / 各歌词样式统一）', () => {
    const { container, rerender } = render(
      <ProgressBar duration={100} onSeek={vi.fn()} tone="light" />
    )
    expect(container.querySelector('[data-progress-end-indicator]')).toBeNull()
    rerender(<ProgressBar duration={100} onSeek={vi.fn()} tone="light" thumbGlow />)
    expect(container.querySelector('[data-progress-end-indicator]')).toBeNull()
  })

  it('极低进度时填充保留至少条高的最小宽度，左端不会被压成方形', () => {
    playerState.currentTime = 0
    const { container, rerender } = render(<ProgressBar duration={100} onSeek={vi.fn()} />)
    const fill = container.querySelector('.lyrics-progress-fill') as HTMLElement
    expect(fill.style.width).toBe('0%')
    expect(fill.style.minWidth).toBe('0px')

    playerState.currentTime = 0.1
    emitPlayerState()
    expect(fill.style.width).toBe('0.1%')
    expect(fill.style.minWidth).toBe('6px')

    rerender(<ProgressBar duration={100} onSeek={vi.fn()} variant="minimal" />)
    const minimalFill = container.querySelector('.lyrics-progress-fill') as HTMLElement
    expect(minimalFill.style.minWidth).toBe('2px')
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

    rerender(<ProgressBar duration={100} onSeek={vi.fn()} tone="light" thumbGlow />)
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
      <ProgressBar duration={100} onSeek={vi.fn()} tone="light" thumbGlow accentColor="#f97316" />
    )
    const hexGlowThumb = container.querySelector('[data-progress-thumb="glow"]') as HTMLElement
    expect(hexGlowThumb.style.boxShadow).toContain('rgba(249, 115, 22')
  })

  it('歌词一 P4 的 classic-console 变体：3px 细轨、常显滑块、时间置于轨道下方两端', () => {
    playerState.currentTime = 31
    const { container } = render(
      <ProgressBar duration={125} onSeek={vi.fn()} tone="light" variant="classic-console" />
    )
    const stacked = container.querySelector('.lyrics-progress-stacked')
    expect(stacked).toBeInTheDocument()
    const times = Array.from(container.querySelectorAll('[data-progress-time]')) as HTMLElement[]
    expect(times.map((el) => el.getAttribute('data-progress-time'))).toEqual([
      'elapsed',
      'duration',
    ])
    expect(times[0]).toHaveTextContent('0:31')
    expect(times[1]).toHaveTextContent('2:05')

    const track = container.querySelector('.lyrics-progress-track') as HTMLElement
    expect(track.className).toContain('h-[3px]')
    expect(track.className).toContain('group-hover:h-[5px]')
    const thumb = container.querySelector('[data-progress-thumb="solid"]') as HTMLElement
    expect(thumb.className).toContain('w-[10px]')
    expect(thumb.className).toContain('opacity-100')
    expect(thumb.className).not.toContain('opacity-0')
    expect(container.querySelector('[role="slider"][aria-label="播放进度"]')).toBeInTheDocument()
  })
})
