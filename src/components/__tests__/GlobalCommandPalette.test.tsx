import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import GlobalCommandPalette from '../GlobalCommandPalette'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlaylistStore } from '../../stores/playlistStore'
import { usePlayerStore } from '../../stores/playerStore'
import { useEntityNavStore } from '../../stores/entityNavStore'
import { useRecentSearchStore } from '../../stores/recentSearchStore'
import type { Song } from '../../types'

const SONGS: Song[] = [
  {
    id: '1',
    title: '七里香',
    artist: '周杰伦',
    album: '七里香',
    duration: 299,
    path: '/music/qilixiang.mp3',
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: '2',
    title: '隐藏歌曲',
    artist: '周杰伦',
    album: '七里香',
    duration: 200,
    path: '/music/hidden.mp3',
    created_at: '2026-01-01T00:00:00Z',
  },
]

describe('GlobalCommandPalette', () => {
  beforeEach(() => {
    useLibraryStore.setState({ songs: SONGS, hiddenPaths: new Set(['/music/hidden.mp3']) })
    usePlaylistStore.setState({
      playlists: [{ id: 'p1', name: '通勤歌单', song_count: 3, cover_path: null }],
      fetchPlaylists: vi.fn().mockResolvedValue(undefined),
    })
    useEntityNavStore.setState({ request: null })
    useRecentSearchStore.setState({ items: [] })
    window.localStorage.clear()
  })

  it('搜索歌曲并回车播放，队列排除隐藏歌曲', () => {
    const playSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue()
    const onClose = vi.fn()
    render(<GlobalCommandPalette open onClose={onClose} />)
    const input = screen.getByRole('textbox', { name: '全局搜索' })
    fireEvent.change(input, { target: { value: '七里香' } })
    expect(screen.getAllByText('七里香').length).toBeGreaterThan(0)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(playSpy).toHaveBeenCalledWith(SONGS[0], [SONGS[0]], 'local')
    expect(onClose).toHaveBeenCalled()
    expect(useRecentSearchStore.getState().items[0]).toBe('七里香')
  })

  it('隐藏歌曲不出现在结果中', () => {
    render(<GlobalCommandPalette open onClose={vi.fn()} />)
    fireEvent.change(screen.getByRole('textbox', { name: '全局搜索' }), {
      target: { value: '隐藏歌曲' },
    })
    expect(screen.getByText('未找到匹配结果')).toBeInTheDocument()
  })

  it('选择歌单触发跨视图跳转请求', () => {
    const onClose = vi.fn()
    render(<GlobalCommandPalette open onClose={onClose} />)
    fireEvent.change(screen.getByRole('textbox', { name: '全局搜索' }), {
      target: { value: '通勤' },
    })
    fireEvent.click(screen.getByRole('option', { name: /通勤歌单/ }))
    expect(useEntityNavStore.getState().request).toEqual({ type: 'playlist', id: 'p1' })
    expect(onClose).toHaveBeenCalled()
  })

  it('空输入展示最近搜索并可回填', () => {
    useRecentSearchStore.setState({ items: ['梁博'] })
    render(<GlobalCommandPalette open onClose={vi.fn()} />)
    expect(screen.getByText('最近搜索')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('option', { name: /梁博/ }))
    expect(screen.getByRole('textbox', { name: '全局搜索' })).toHaveValue('梁博')
  })
})
