import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '../../../test/utils'
import QueuePanel from '../QueuePanel'
import { usePlayQueueStore, usePlayerSettingsStore } from '../../../stores/playQueueStore'
import type { Song } from '../../../types'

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
    const state = usePlayQueueStore.getState()
    expect(state.queue.map((s) => s.title)).toEqual(['Song 1', 'Song 2'])
    expect(state.currentIndex).toBe(1)
  })

  it('「仅保留当前播放」只留下当前歌曲', async () => {
    render(<QueuePanel open onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '更多队列操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '仅保留当前播放' }))
    const state = usePlayQueueStore.getState()
    expect(state.queue.map((s) => s.title)).toEqual(['Song 2'])
    expect(state.currentIndex).toBe(0)
  })

  it('队列筛选只显示匹配歌曲，清空筛选后恢复', async () => {
    render(<QueuePanel open onClose={vi.fn()} />)
    const filter = screen.getByRole('textbox', { name: '筛选播放队列' })
    fireEvent.change(filter, { target: { value: 'Song 3' } })
    await waitFor(() => {
      expect(screen.getByText('Song 3')).toBeInTheDocument()
    })
    expect(screen.queryByText('Song 1')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '清空队列筛选' }))
    await waitFor(() => {
      expect(screen.getByText('Song 1')).toBeInTheDocument()
    })
  })
})
