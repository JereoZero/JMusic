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

describe('QueuePanel', () => {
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
  })

  it('渲染超过 200 首的完整队列（虚拟滚动），不截断', async () => {
    const songs = makeQueue(260)
    usePlayQueueStore.setState({
      queue: songs,
      originalQueue: songs,
      currentIndex: 0,
      queueSource: 'local',
      queueSourceKey: null,
      lastSongPath: songs[0].path,
    })
    render(<QueuePanel open onClose={vi.fn()} />)

    expect(screen.getByRole('dialog', { name: '播放队列' })).toBeInTheDocument()
    expect(screen.getByText('260 首')).toBeInTheDocument()
    expect(screen.queryByText('仅显示前 200 首')).toBeNull()

    await waitFor(
      () => {
        expect(screen.getByText('Song 1')).toBeInTheDocument()
      },
      { timeout: 3000 }
    )
    // 滚到队列尾部，仍能渲染最后几首
    const scrollEl = screen.getByTestId('queue-scroll')
    scrollEl.scrollTop = 62 * 250
    fireEvent.scroll(scrollEl)
    await waitFor(
      () => {
        expect(screen.getByText('Song 260')).toBeInTheDocument()
      },
      { timeout: 3000 }
    )
  }, 15_000)

  it('Esc 通过分层栈关闭面板', async () => {
    const songs = makeQueue(2)
    usePlayQueueStore.setState({
      queue: songs,
      originalQueue: songs,
      currentIndex: 0,
      queueSource: 'local',
      queueSourceKey: null,
      lastSongPath: songs[0].path,
    })
    const onClose = vi.fn()
    render(<QueuePanel open onClose={onClose} />)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('空队列给出明确引导文案', async () => {
    usePlayQueueStore.setState({
      queue: [],
      originalQueue: [],
      currentIndex: -1,
      queueSource: 'local',
      queueSourceKey: null,
      lastSongPath: null,
    })
    render(<QueuePanel open onClose={vi.fn()} />)
    expect(screen.getByText('队列为空')).toBeInTheDocument()
    expect(screen.getByText('右键歌曲选择「加入播放队列」或「下一首播放」')).toBeInTheDocument()
    expect(screen.getByText('也可以在歌曲列表使用「加入队列」批量添加')).toBeInTheDocument()
    expect(screen.queryByText(/拖进来|拖到上方/)).toBeNull()
  })

  it('队列行不提供拖动排序或拖入投放', async () => {
    const songs = makeQueue(3)
    usePlayQueueStore.setState({
      queue: songs,
      originalQueue: songs,
      currentIndex: 0,
      queueSource: 'local',
      queueSourceKey: null,
      lastSongPath: songs[0].path,
    })
    const { container } = render(<QueuePanel open onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('Song 1')).toBeInTheDocument())
    expect(container.querySelectorAll('[draggable="true"]')).toHaveLength(0)
    expect(container.querySelector('.cursor-grab')).toBeNull()
    expect(screen.queryByText(/下一首播放.*拖|松开.*下一首播放|拖歌曲到这里/)).toBeNull()
  })
})
