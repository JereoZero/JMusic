import { createRef } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent, act } from '../../../test/utils'
import MiniQueuePanel, { MINI_QUEUE_SCROLLBAR_HIDE_DELAY_MS } from '../MiniQueuePanel'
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

describe('MiniQueuePanel', () => {
  beforeEach(() => {
    useMiniQueueStore.setState({ open: true })
  })

  it('滚动时出现自绘滚动条，停止滚动 0.85s 后淡出', () => {
    vi.useFakeTimers()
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
      Object.defineProperty(list, 'scrollTop', { configurable: true, value: 300 })

      fireEvent.scroll(list)
      const bar = document.querySelector('[data-mini-queue-scrollbar]') as HTMLElement
      expect(bar).not.toBeNull()
      expect(bar).toHaveAttribute('data-visible', 'true')
      const thumb = bar.querySelector('[data-mini-queue-scroll-thumb]') as HTMLElement
      expect(parseFloat(thumb.style.height)).toBeGreaterThanOrEqual(24)
      expect(parseFloat(thumb.style.top)).toBeGreaterThanOrEqual(0)
      // 滑块更透明，并带弹性过渡而非硬切
      expect(thumb.style.background).toContain('rgba(255, 255, 255, 0.34)')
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
      vi.useRealTimers()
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

  it('歌曲行与隐藏按钮带按压回弹反馈，空歌名回退为「未知歌曲」', () => {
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
    expect(row).toHaveClass('active:scale-[0.985]')
    expect(row).toHaveTextContent('未知歌曲')
    const hideBtn = document.querySelector('[aria-label="隐藏正在播放列表"]') as HTMLElement
    expect(hideBtn).toHaveClass('active:scale-[0.88]')
  })
})
