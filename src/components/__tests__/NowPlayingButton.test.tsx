import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '../../test/utils'
import NowPlayingButton from '../NowPlayingButton'
import { usePlayerStore } from '../../stores/playerStore'
import { useCoverStore } from '../../stores/coverStore'
import type { Song } from '../../types'

const SONG: Song = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 240,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

describe('NowPlayingButton', () => {
  beforeEach(() => {
    usePlayerStore.setState({ currentSong: null, isPlaying: false })
  })

  it('没有正在播放歌曲时禁用并保留悬停提示', () => {
    const onClick = vi.fn()
    render(<NowPlayingButton onClick={onClick} />)
    const btn = screen.getByRole('button', { name: '正在播放' })
    expect(btn).toBeDisabled()
    expect(screen.getByRole('tooltip')).toHaveTextContent('当前没有正在播放的歌曲')
    fireEvent.click(btn)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('按钮底色跟随底边栏的专辑色深度，而不是固定 surface-2', () => {
    const prevColors = useCoverStore.getState().colors
    act(() => {
      useCoverStore.setState({ colors: { ...prevColors, playerBar: '#1a2b3c' } })
    })
    try {
      usePlayerStore.setState({ currentSong: SONG, isPlaying: true })
      render(<NowPlayingButton onClick={vi.fn()} />)
      const btn = screen.getByRole('button', { name: '正在播放' })
      expect(btn.style.backgroundColor).toMatch(/rgb\(26, 43, 60\)|#1a2b3c/i)
    } finally {
      act(() => {
        useCoverStore.setState({ colors: prevColors })
      })
    }
  })

  it('有正在播放歌曲时可点击定位并显示提示', () => {
    usePlayerStore.setState({ currentSong: SONG, isPlaying: true })
    const onClick = vi.fn()
    render(<NowPlayingButton onClick={onClick} tooltip="定位到正在播放的歌曲" />)
    const btn = screen.getByRole('button', { name: '正在播放' })
    expect(btn).toBeEnabled()
    expect(screen.getByRole('tooltip')).toHaveTextContent('定位到正在播放的歌曲')
    fireEvent.click(btn)
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
