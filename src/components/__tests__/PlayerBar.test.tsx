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

describe('PlayerBar · 左下角封面与歌词', () => {
  beforeEach(() => {
    mockLyricState.line = ''
    usePlayerStore.setState({ currentSong: SONG, isPlaying: true, duration: 200 })
    usePlayQueueStore.setState({ queue: [SONG], currentIndex: 0 })
  })

  it('封面是一个可点击按钮，点击进入歌词', () => {
    const onToggleLyrics = vi.fn()
    render(<PlayerBar onToggleLyrics={onToggleLyrics} />)

    const cover = screen.getByRole('button', { name: '打开歌词' })
    fireEvent.click(cover)
    expect(onToggleLyrics).toHaveBeenCalledTimes(1)
  })

  it('封面带文字提示与 hover 遮罩（状态层盖在图片之上）', () => {
    render(<PlayerBar onToggleLyrics={vi.fn()} />)

    // Tooltip 文案（底栏有多个 tooltip，取文案匹配的那个）
    const tooltips = screen.getAllByRole('tooltip')
    expect(tooltips.some((t) => t.textContent === '打开歌词')).toBe(true)

    // hover 遮罩存在且默认不可见（opacity-0），盖在 <img> 之上
    const cover = screen.getByRole('button', { name: '打开歌词' })
    const overlay = cover.querySelector('span[aria-hidden]')
    expect(overlay).not.toBeNull()
    expect(overlay).toHaveClass('opacity-0')
    expect(overlay).toHaveClass('group-hover:opacity-100')
  })

  it('左下角单行歌词本身也是按钮，点击进入歌词页', () => {
    mockLyricState.line = '故事的小黄花，从出生那年就飘着'
    const onToggleLyrics = vi.fn()
    render(<PlayerBar onToggleLyrics={onToggleLyrics} />)

    const lyricButton = screen.getByRole('button', { name: /打开歌词：故事的小黄花/ })
    expect(lyricButton).toHaveAttribute('data-no-drag')
    expect(lyricButton).toHaveTextContent('故事的小黄花，从出生那年就飘着')

    fireEvent.click(lyricButton)
    expect(onToggleLyrics).toHaveBeenCalledTimes(1)
  })
})
