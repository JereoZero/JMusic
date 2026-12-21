import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import PlayerBar from '../PlayerBar'
import { usePlayerStore } from '../../stores/playerStore'
import { usePlayQueueStore } from '../../stores/playQueueStore'
import type { Song } from '../../types'

const { mockLyricState } = vi.hoisted(() => ({ mockLyricState: { line: '' } }))

vi.mock('../../hooks/useCurrentLyricLine', () => ({
  useCurrentLyricLine: () => mockLyricState.line,
}))

const SONG: Song = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 200,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

describe('PlayerBar · 左下角播放信息与歌词', () => {
  beforeEach(() => {
    mockLyricState.line = ''
    usePlayerStore.setState({ currentSong: SONG, isPlaying: true, duration: 200 })
    usePlayQueueStore.setState({ queue: [SONG], currentIndex: 0 })
  })

  it('整个左下角区域是一个可点击按钮，点击进入歌词', () => {
    const onToggleLyrics = vi.fn()
    render(<PlayerBar onToggleLyrics={onToggleLyrics} />)

    const button = screen.getByRole('button', { name: '打开歌词' })
    expect(button).toHaveAttribute('data-no-drag')
    fireEvent.click(button)
    expect(onToggleLyrics).toHaveBeenCalledTimes(1)
  })

  it('左下角区域带文字提示与封面 hover 遮罩（状态层盖在图片之上）', () => {
    render(<PlayerBar onToggleLyrics={vi.fn()} />)

    const tooltips = screen.getAllByRole('tooltip')
    expect(tooltips.some((t) => t.textContent === '打开歌词')).toBe(true)

    const button = screen.getByRole('button', { name: '打开歌词' })
    const overlay = button.querySelector('span[aria-hidden]')
    expect(overlay).not.toBeNull()
    expect(overlay).toHaveClass('opacity-0')
    expect(overlay).toHaveClass('group-hover:opacity-100')
  })

  it('点击标题、歌手或当前歌词任意位置都会进入歌词页', () => {
    mockLyricState.line = '故事的小黄花，从出生那年就飘着'
    const onToggleLyrics = vi.fn()
    render(<PlayerBar onToggleLyrics={onToggleLyrics} />)

    const button = screen.getByRole('button', { name: '打开歌词' })
    expect(button).toHaveTextContent('晴天')
    expect(button).toHaveTextContent('周杰伦')
    expect(button).toHaveTextContent('故事的小黄花，从出生那年就飘着')

    fireEvent.click(screen.getByText('晴天'))
    fireEvent.click(screen.getByText('周杰伦'))
    fireEvent.click(screen.getByText('故事的小黄花，从出生那年就飘着'))
    expect(onToggleLyrics).toHaveBeenCalledTimes(3)
  })
})
