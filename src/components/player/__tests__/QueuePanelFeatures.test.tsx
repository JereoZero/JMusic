import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '../../../test/utils'
import QueuePanel from '../QueuePanel'
import { usePlayQueueStore, usePlayerSettingsStore } from '../../../stores/playQueueStore'
import type { Song } from '../../../types'

vi.mock('../../../stores/dialogStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../stores/dialogStore')>()
  return { ...actual, confirmDialog: vi.fn().mockResolvedValue(true) }
})

function makeQueue(count: number): Song[] {
  return Array.from({ length: count }, (_, i) => ({
    id: String(i + 1),
    title: `Song ${i + 1}`,
    artist: `Artist ${i + 1}`,
    album: 'Album',
    duration: 180,
    path: `/music/${i + 1}.mp3`,
    created_at: '2026-01-01T00:00:00Z',
  }))
}

describe('QueuePanel 队列增强', () => {
  beforeEach(() => {
    document.querySelectorAll('.queue-row-ghost').forEach((el) => el.remove())
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(384)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 384,
      height: 600,
      top: 0,
      left: 0,
      right: 384,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
    const songs = makeQueue(4)
    usePlayQueueStore.setState({
      queue: songs,
      originalQueue: songs,
      currentIndex: 1,
      queueSource: 'local',
      queueSourceKey: null,
      lastSongPath: songs[1].path,
    })
  })

  it('「清空接下来」保留当前及之前歌曲', async () => {
    render(<QueuePanel open onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '更多队列操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '清空接下来' }))
    expect(screen.getByRole('menu', { name: '队列操作' })).toHaveAttribute('data-state', 'closing')
    const state = usePlayQueueStore.getState()
    expect(state.queue.map((s) => s.title)).toEqual(['Song 1', 'Song 2'])
    expect(state.currentIndex).toBe(1)
    await waitFor(() => {
      expect(screen.queryByRole('menu', { name: '队列操作' })).toBeNull()
    })
  })

  it('「仅保留当前播放」只留下当前歌曲', async () => {
    render(<QueuePanel open onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '更多队列操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '仅保留当前播放' }))
    expect(screen.getByRole('menu', { name: '队列操作' })).toHaveAttribute('data-state', 'closing')
    const state = usePlayQueueStore.getState()
    expect(state.queue.map((s) => s.title)).toEqual(['Song 2'])
    expect(state.currentIndex).toBe(0)
    await waitFor(() => {
      expect(screen.queryByRole('menu', { name: '队列操作' })).toBeNull()
    })
  })

  it('队列筛选只显示匹配歌曲，清空筛选后恢复', async () => {
    render(<QueuePanel open onClose={vi.fn()} />)
    const swapBefore = document.querySelector('.queue-list-swap')
    expect(swapBefore).not.toBeNull()
    const filter = screen.getByRole('textbox', { name: '筛选播放队列' })
    fireEvent.change(filter, { target: { value: 'Song 3' } })
    await waitFor(() => {
      expect(screen.getByText('Song 3')).toBeInTheDocument()
    })
    const swapAfter = document.querySelector('.queue-list-swap')
    expect(swapAfter).not.toBe(swapBefore)
    expect(swapAfter).toHaveClass('queue-list-swap')
    expect(screen.queryByText('Song 1')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '清空队列筛选' }))
    await waitFor(() => {
      expect(screen.getByText('Song 1')).toBeInTheDocument()
    })
  })

  it('从队列移除歌曲时立即更新队列，并用轻量浮层负责退场', async () => {
    render(<QueuePanel open onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Song 2')).toBeInTheDocument())
    const removeButtons = screen.getAllByRole('button', { name: '从队列移除' })
    fireEvent.click(removeButtons[1])
    expect(usePlayQueueStore.getState().queue.map((s) => s.title)).toEqual([
      'Song 1',
      'Song 3',
      'Song 4',
    ])
    const ghost = document.querySelector('.queue-row-ghost')
    expect(ghost).not.toBeNull()
    expect(ghost).toHaveAttribute('aria-hidden', 'true')
    await waitFor(
      () => {
        expect(document.querySelector('.queue-row-ghost')).toBeNull()
      },
      { timeout: 1200 }
    )
  })

  it('剩余可见行用一次性 WAAPI transform 补间到新位置', async () => {
    const animateMock = vi.fn(() => ({
      cancel: vi.fn(),
      addEventListener: vi.fn(),
    }))
    const proto = HTMLElement.prototype as unknown as { animate?: unknown }
    const originalAnimate = proto.animate
    proto.animate = animateMock
    try {
      render(<QueuePanel open onClose={vi.fn()} />)
      await waitFor(() => expect(screen.getByText('Song 4')).toBeInTheDocument())
      const removeButtons = screen.getAllByRole('button', { name: '从队列移除' })
      fireEvent.click(removeButtons[1])
      const calls = animateMock.mock.calls as unknown as Array<
        [{ transform?: string; opacity?: number }[]]
      >
      expect(calls.length).toBeGreaterThan(0)
      expect(
        calls.some(
          ([frames]) =>
            frames[0]?.transform === 'translateY(124px)' &&
            frames[1]?.transform === 'translateY(62px)'
        )
      ).toBe(true)
    } finally {
      if (originalAnimate === undefined) delete proto.animate
      else proto.animate = originalAnimate
    }
  })

  it('「清空接下来」为被移除的可见行生成原位退场浮层', async () => {
    render(<QueuePanel open onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Song 4')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: '更多队列操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '清空接下来' }))

    const ghosts = Array.from(document.querySelectorAll('.queue-row-ghost'))
    expect(ghosts).toHaveLength(2)
    expect(ghosts.map((ghost) => ghost.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Song 3'), expect.stringContaining('Song 4')])
    )
  })

  it('「仅保留当前播放」为其余可见行生成退场浮层', async () => {
    render(<QueuePanel open onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Song 4')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: '更多队列操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '仅保留当前播放' }))

    const ghosts = Array.from(document.querySelectorAll('.queue-row-ghost'))
    expect(ghosts).toHaveLength(3)
    expect(ghosts.some((ghost) => ghost.textContent?.includes('Song 2'))).toBe(false)
  })

  it('「清空队列」批量退场并切换到淡入的空队列引导', async () => {
    render(<QueuePanel open onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Song 4')).toBeInTheDocument())

    const spawnedGhostTexts: string[] = []
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (node instanceof HTMLElement && node.classList.contains('queue-row-ghost')) {
            spawnedGhostTexts.push(node.textContent ?? '')
          }
        })
      })
    })
    observer.observe(document.body, { childList: true })

    try {
      fireEvent.click(screen.getByRole('button', { name: '清空队列' }))
      await waitFor(() => expect(usePlayQueueStore.getState().queue).toHaveLength(0))

      await waitFor(() => expect(spawnedGhostTexts).toHaveLength(4))
      expect(spawnedGhostTexts).toEqual(
        expect.arrayContaining([
          expect.stringContaining('Song 1'),
          expect.stringContaining('Song 2'),
          expect.stringContaining('Song 3'),
          expect.stringContaining('Song 4'),
        ])
      )
      expect(document.querySelector('.queue-empty-state-in')).not.toBeNull()
      expect(screen.getByText('队列为空')).toBeInTheDocument()
      await waitFor(
        () => {
          expect(document.querySelectorAll('.queue-row-ghost')).toHaveLength(0)
        },
        { timeout: 2000 }
      )
    } finally {
      observer.disconnect()
    }
  })
})
