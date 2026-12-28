import { createRef } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent, act } from '../../../test/utils'
import MiniQueuePanel, {
  MINI_QUEUE_SCROLLBAR_HIDE_DELAY_MS,
  MINI_QUEUE_SCROLLBAR_OFFSET_EPSILON,
} from '../MiniQueuePanel'
import { useMiniQueueStore } from '../../../stores/miniQueueStore'
import type { Song } from '../../../types'

function makeSongs(count: number): Song[] {
  return Array.from({ length: count }, (_, index) => ({
    id: String(index + 1),
    title: `歌曲 ${index + 1}`,
    artist: `歌手 ${index + 1}`,
    album: '测试专辑',
    duration: 200,
    path: `/music/${index + 1}.mp3`,
    created_at: '2026-01-01T00:00:00Z',
  }))
}

interface ManualRaf {
  frames: { id: number; cb: FrameRequestCallback }[]
  flushBaseline: () => void
  restore: () => void
}

function installManualRaf(): ManualRaf {
  const originalRaf = window.requestAnimationFrame
  const originalCancel = window.cancelAnimationFrame
  const frames: { id: number; cb: FrameRequestCallback }[] = []
  let nextId = 1
  Object.defineProperty(window, 'requestAnimationFrame', {
    configurable: true,
    writable: true,
    value: (cb: FrameRequestCallback) => {
      const id = nextId++
      frames.push({ id, cb })
      return id
    },
  })
  Object.defineProperty(window, 'cancelAnimationFrame', {
    configurable: true,
    writable: true,
    value: (id: number) => {
      const index = frames.findIndex((frame) => frame.id === id)
      if (index >= 0) frames.splice(index, 1)
    },
  })
  return {
    frames,
    flushBaseline: () => {
      // 挂载后的两帧基线捕获：第一帧调度，第二帧记录 scrollTop 基线
      for (let i = 0; i < 2; i++) {
        const frame = frames.shift()
        if (!frame) break
        act(() => {
          frame.cb(i * 16)
        })
      }
    },
    restore: () => {
      Object.defineProperty(window, 'requestAnimationFrame', {
        configurable: true,
        writable: true,
        value: originalRaf,
      })
      Object.defineProperty(window, 'cancelAnimationFrame', {
        configurable: true,
        writable: true,
        value: originalCancel,
      })
    },
  }
}

function setScrollMetrics(
  list: HTMLDivElement,
  options: { scrollHeight: number; clientHeight: number; scrollTop?: number }
) {
  Object.defineProperty(list, 'scrollHeight', { configurable: true, value: options.scrollHeight })
  Object.defineProperty(list, 'clientHeight', { configurable: true, value: options.clientHeight })
  Object.defineProperty(list, 'scrollTop', {
    configurable: true,
    writable: true,
    value: options.scrollTop ?? 0,
  })
}

describe('MiniQueuePanel', () => {
  beforeEach(() => {
    useMiniQueueStore.setState({ open: true })
  })

  it('滚动位移超过阈值才出现自绘滚动条，停止滚动 0.85s 后淡出', () => {
    vi.useFakeTimers()
    const raf = installManualRaf()
    try {
      const queue = makeSongs(24)
      const listRef = createRef<HTMLDivElement>()
      render(
        <MiniQueuePanel
          queue={queue}
          queueIndex={0}
          currentSong={queue[0]}
          primaryColor="var(--primary-color)"
          macWindowInactive={false}
          listRef={listRef}
          onPlayIndex={() => {}}
        />
      )
      const list = listRef.current as HTMLDivElement
      setScrollMetrics(list, { scrollHeight: 1200, clientHeight: 224, scrollTop: 0 })
      raf.flushBaseline()

      list.scrollTop = 300
      act(() => {
        fireEvent.scroll(list)
      })
      const bar = document.querySelector('[data-mini-queue-scrollbar]') as HTMLElement
      expect(bar).not.toBeNull()
      expect(bar).toHaveAttribute('data-visible', 'true')
      const thumb = bar.querySelector('[data-mini-queue-scroll-thumb]') as HTMLElement
      expect(parseFloat(thumb.style.height)).toBeGreaterThanOrEqual(24)
      expect(parseFloat(thumb.style.top)).toBeGreaterThanOrEqual(0)
      // 滑块亮度与 Mac 原生 Mini 一致，并带弹性过渡而非硬切
      expect(thumb.style.background).toContain('rgba(255, 255, 255, 0.64)')
      expect(thumb.style.background).toContain('rgba(255, 255, 255, 0.4)')
      expect(thumb.style.boxShadow).toContain('rgba(0, 0, 0, 0.28)')
      expect(thumb.style.transition).toContain('cubic-bezier(0.22, 1.32, 0.36, 1)')
      expect(bar.style.transition).toContain('cubic-bezier(0.22, 1.35, 0.36, 1)')

      act(() => {
        vi.advanceTimersByTime(MINI_QUEUE_SCROLLBAR_HIDE_DELAY_MS - 1)
      })
      expect(bar).toHaveAttribute('data-visible', 'true')
      act(() => {
        vi.advanceTimersByTime(1)
      })
      expect(bar).toHaveAttribute('data-visible', 'false')
    } finally {
      raf.restore()
      vi.useRealTimers()
    }
  })

  it('列表打开时的自动居中与不超过 0.35px 的微位移不弹出滚动条', () => {
    const raf = installManualRaf()
    try {
      const queue = makeSongs(24)
      const listRef = createRef<HTMLDivElement>()
      render(
        <MiniQueuePanel
          queue={queue}
          queueIndex={3}
          currentSong={queue[3]}
          primaryColor="var(--primary-color)"
          macWindowInactive={false}
          listRef={listRef}
          onPlayIndex={() => {}}
        />
      )
      const list = listRef.current as HTMLDivElement
      setScrollMetrics(list, { scrollHeight: 1200, clientHeight: 224, scrollTop: 0 })
      // 模拟父组件在初始基线建立前把当前行滚到中间
      list.scrollTop = 220
      act(() => {
        fireEvent.scroll(list)
      })
      raf.flushBaseline()
      const bar = document.querySelector('[data-mini-queue-scrollbar]') as HTMLElement
      expect(bar).not.toBeNull()
      expect(bar).toHaveAttribute('data-visible', 'false')

      list.scrollTop = 220 + MINI_QUEUE_SCROLLBAR_OFFSET_EPSILON - 0.05
      act(() => {
        fireEvent.scroll(list)
      })
      expect(bar).toHaveAttribute('data-visible', 'false')

      list.scrollTop = 220 + MINI_QUEUE_SCROLLBAR_OFFSET_EPSILON + 0.4
      act(() => {
        fireEvent.scroll(list)
      })
      // 相对上一次已观察位置（220.30）的位移为 0.45 > 0.35 才弹出
      expect(bar).toHaveAttribute('data-visible', 'true')
    } finally {
      raf.restore()
    }
  })

  it('内容未超出视口时不显示滚动条', () => {
    const queue = makeSongs(2)
    const listRef = createRef<HTMLDivElement>()
    render(
      <MiniQueuePanel
        queue={queue}
        queueIndex={0}
        currentSong={queue[0]}
        primaryColor="var(--primary-color)"
        macWindowInactive={false}
        listRef={listRef}
        onPlayIndex={() => {}}
      />
    )
    const list = listRef.current as HTMLDivElement
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 100 })
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: 224 })
    fireEvent.scroll(list)
    expect(document.querySelector('[data-mini-queue-scrollbar]')).toBeNull()
  })

  it('当前播放行使用主题色 20% 底，序号列/播放中文字为白色', () => {
    const queue = makeSongs(2)
    const listRef = createRef<HTMLDivElement>()
    render(
      <MiniQueuePanel
        queue={queue}
        queueIndex={1}
        currentSong={queue[1]}
        primaryColor="var(--primary-color)"
        macWindowInactive={false}
        listRef={listRef}
        onPlayIndex={() => {}}
      />
    )
    const activeRow = document.querySelector('[data-queue-current="true"]') as HTMLElement
    expect(activeRow).not.toBeNull()
    expect(activeRow.style.backgroundColor).toContain('color-mix')
    expect(activeRow).toHaveTextContent('播放中')
    const playIcon = activeRow.querySelector('svg')
    expect(playIcon).not.toBeNull()
    expect(playIcon).toHaveClass('text-white')
  })

  it('队列面板不叠整块文字投影，保持与 Mac 原生 Mini 一致的清晰文字', () => {
    const queue = makeSongs(2)
    const listRef = createRef<HTMLDivElement>()
    render(
      <MiniQueuePanel
        queue={queue}
        queueIndex={0}
        currentSong={queue[0]}
        primaryColor="var(--primary-color)"
        macWindowInactive={false}
        listRef={listRef}
        onPlayIndex={() => {}}
      />
    )
    const panel = document.querySelector('[data-mini-queue-panel]') as HTMLElement
    expect(panel.style.textShadow).toBe('')
  })

  it('滚轮驱动播放列表：整格增量放大后按真实帧间隔缓动，滚动位移后显示滚动条', () => {
    const raf = installManualRaf()
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000)
    try {
      const queue = makeSongs(24)
      const listRef = createRef<HTMLDivElement>()
      render(
        <MiniQueuePanel
          queue={queue}
          queueIndex={0}
          currentSong={queue[0]}
          primaryColor="var(--primary-color)"
          macWindowInactive={false}
          listRef={listRef}
          onPlayIndex={() => {}}
        />
      )
      const list = listRef.current as HTMLDivElement
      setScrollMetrics(list, { scrollHeight: 1200, clientHeight: 224, scrollTop: 0 })
      raf.flushBaseline()
      nowSpy.mockReturnValue(1000)

      const wheel = new WheelEvent('wheel', {
        deltaY: 100,
        deltaMode: 0,
        bubbles: true,
        cancelable: true,
      })
      act(() => {
        list.dispatchEvent(wheel)
      })
      // 接管滚动；100px 整格按 1.35 倍变成 135px 目标
      expect(wheel.defaultPrevented).toBe(true)
      expect(list.scrollTop).toBe(0)
      expect(raf.frames).toHaveLength(1)

      // 第一帧按真实帧间隔前进一部分，随后逐帧逼近目标，形成惯性滑行而非瞬移
      act(() => {
        raf.frames.shift()?.cb(1016.67)
      })
      expect(list.scrollTop).toBeGreaterThan(20)
      expect(list.scrollTop).toBeLessThan(40)
      expect(raf.frames).toHaveLength(1)
      act(() => {
        fireEvent.scroll(list)
      })
      const bar = document.querySelector('[data-mini-queue-scrollbar]') as HTMLElement
      expect(bar).toHaveAttribute('data-visible', 'true')

      for (const timestamp of [1033.34, 1050.01, 1066.68, 1083.35]) {
        act(() => {
          raf.frames.shift()?.cb(timestamp)
        })
      }
      expect(list.scrollTop).toBeGreaterThan(90)
      expect(list.scrollTop).toBeLessThanOrEqual(135)
      expect(raf.frames).toHaveLength(1)
    } finally {
      nowSpy.mockRestore()
      raf.restore()
    }
  })

  it('设备像素量化（dpr=1.25 的 0.8px 步进）下滚轮缓动仍会收敛并停止 rAF', () => {
    const raf = installManualRaf()
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000)
    try {
      const queue = makeSongs(24)
      const listRef = createRef<HTMLDivElement>()
      render(
        <MiniQueuePanel
          queue={queue}
          queueIndex={0}
          currentSong={queue[0]}
          primaryColor="var(--primary-color)"
          macWindowInactive={false}
          listRef={listRef}
          onPlayIndex={() => {}}
        />
      )
      const list = listRef.current as HTMLDivElement
      Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 1200 })
      Object.defineProperty(list, 'clientHeight', { configurable: true, value: 224 })
      let rawScrollTop = 0
      Object.defineProperty(list, 'scrollTop', {
        configurable: true,
        get() {
          return Math.round(rawScrollTop / 0.8) * 0.8
        },
        set(value: number) {
          rawScrollTop = Number(value)
        },
      })
      raf.flushBaseline()
      nowSpy.mockReturnValue(1000)

      act(() => {
        list.dispatchEvent(
          new WheelEvent('wheel', { deltaY: 100, deltaMode: 0, bubbles: true, cancelable: true })
        )
      })
      let timestamp = 1000
      let framesRun = 0
      while (raf.frames.length > 0 && framesRun < 120) {
        timestamp += 5.56
        const frame = raf.frames.shift()
        act(() => {
          frame?.cb(timestamp)
        })
        framesRun++
      }
      // 旧实现回读被量化卡住的 scrollTop，会在 130.4px 处永久空转 rAF
      expect(raf.frames).toHaveLength(0)
      expect(framesRun).toBeLessThan(110)
      expect(list.scrollTop).toBeCloseTo(135.2, 1)
    } finally {
      nowSpy.mockRestore()
      raf.restore()
    }
  })

  it('触控板细粒度滚轮增量按小倍率平滑累计', () => {
    const raf = installManualRaf()
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000)
    try {
      const queue = makeSongs(24)
      const listRef = createRef<HTMLDivElement>()
      render(
        <MiniQueuePanel
          queue={queue}
          queueIndex={0}
          currentSong={queue[0]}
          primaryColor="var(--primary-color)"
          macWindowInactive={false}
          listRef={listRef}
          onPlayIndex={() => {}}
        />
      )
      const list = listRef.current as HTMLDivElement
      setScrollMetrics(list, { scrollHeight: 1200, clientHeight: 224, scrollTop: 0 })
      raf.flushBaseline()
      nowSpy.mockReturnValue(1000)

      act(() => {
        list.dispatchEvent(
          new WheelEvent('wheel', { deltaY: 20, deltaMode: 0, bubbles: true, cancelable: true })
        )
      })
      act(() => {
        raf.frames.shift()?.cb(1016.67)
      })
      // 20 * 1.12 = 22.4；首帧指数缓动约 4.6px，不是 22.4px 瞬移
      expect(list.scrollTop).toBeGreaterThan(3)
      expect(list.scrollTop).toBeLessThan(8)
    } finally {
      nowSpy.mockRestore()
      raf.restore()
    }
  })

  it('系统开启减少动态效果时滚轮直接落位，不启动 rAF 动画', () => {
    const raf = installManualRaf()
    const originalMatchMedia = window.matchMedia
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) =>
        ({
          matches: query.includes('prefers-reduced-motion'),
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        }) as MediaQueryList,
    })
    try {
      const queue = makeSongs(24)
      const listRef = createRef<HTMLDivElement>()
      render(
        <MiniQueuePanel
          queue={queue}
          queueIndex={0}
          currentSong={queue[0]}
          primaryColor="var(--primary-color)"
          macWindowInactive={false}
          listRef={listRef}
          onPlayIndex={() => {}}
        />
      )
      const list = listRef.current as HTMLDivElement
      setScrollMetrics(list, { scrollHeight: 1200, clientHeight: 224, scrollTop: 0 })
      raf.flushBaseline()
      raf.frames.length = 0

      act(() => {
        list.dispatchEvent(
          new WheelEvent('wheel', { deltaY: 100, deltaMode: 0, bubbles: true, cancelable: true })
        )
      })
      expect(raf.frames).toHaveLength(0)
      expect(list.scrollTop).toBeCloseTo(135, 1)
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      })
      raf.restore()
    }
  })

  it('歌曲行使用整行状态层反馈、隐藏按钮接入 Dock，空歌名回退为「未知歌曲」', () => {
    const queue = [{ ...makeSongs(1)[0], title: '' }]
    const listRef = createRef<HTMLDivElement>()
    render(
      <MiniQueuePanel
        queue={queue}
        queueIndex={-1}
        currentSong={null}
        primaryColor="var(--primary-color)"
        macWindowInactive={false}
        listRef={listRef}
        onPlayIndex={() => {}}
      />
    )
    const row = document.querySelector('[data-mini-queue-row]') as HTMLElement
    expect(row).not.toBeNull()
    expect(row).toHaveClass('m3-state', 'w-full')
    expect(row).not.toHaveClass('active:scale-[0.985]')
    expect(row).toHaveTextContent('未知歌曲')
    const hideBtn = document.querySelector('[aria-label="隐藏正在播放列表"]') as HTMLElement
    expect(hideBtn).toHaveClass(
      'm3-state',
      'dock-hover-scale',
      '[--dock-hover-scale:1.05]',
      '[--dock-press-scale:0.95]'
    )
    expect(hideBtn).not.toHaveClass('active:scale-[0.88]')
  })
})
