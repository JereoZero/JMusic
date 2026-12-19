import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import MiniPlayerView from '../MiniPlayerView'
import { usePlayerStore } from '../../stores/playerStore'
import type { Song } from '../../types'

// 封面走 Tauri IPC，与 mini 模式交互无关：桩掉避免异步噪音
vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
  prefetchCovers: vi.fn(),
}))

function makeSong(id: string, title: string, artist: string, album: string, path: string): Song {
  return {
    id,
    title,
    artist,
    album,
    duration: 200,
    path,
    created_at: '2026-01-01T00:00:00Z',
  }
}

const SONG = makeSong('1', '晴天', '周杰伦', '叶惠美', '/music/1.mp3')

describe('MiniPlayerView', () => {
  beforeEach(() => {
    usePlayerStore.setState({
      currentSong: SONG,
      isPlaying: true,
      currentTime: 50,
      duration: 200,
    })
  })

  it('只展示当前歌曲：标题与歌手，没有队列', () => {
    render(<MiniPlayerView />)

    expect(screen.getByText('晴天')).toBeInTheDocument()
    expect(screen.getByText('周杰伦')).toBeInTheDocument()
    // mini 模式只留专辑图，不再有播放队列
    expect(screen.queryByText('播放队列')).not.toBeInTheDocument()
  })

  it('未在播放时显示占位标题', () => {
    usePlayerStore.setState({ currentSong: null })
    render(<MiniPlayerView />)

    expect(screen.getByText('未在播放')).toBeInTheDocument()
  })

  describe('播放控制', () => {
    it('播放中显示暂停按钮，点击调用 togglePlay', () => {
      const togglePlay = vi.spyOn(usePlayerStore.getState(), 'togglePlay').mockResolvedValue()
      render(<MiniPlayerView />)

      fireEvent.click(screen.getByRole('button', { name: '暂停' }))
      expect(togglePlay).toHaveBeenCalled()
    })

    it('暂停中显示播放按钮', () => {
      usePlayerStore.setState({ isPlaying: false })
      render(<MiniPlayerView />)

      expect(screen.getByRole('button', { name: '播放' })).toBeInTheDocument()
    })

    it('上一首 / 下一首', () => {
      const playPrev = vi.spyOn(usePlayerStore.getState(), 'playPrev').mockResolvedValue()
      const playNext = vi.spyOn(usePlayerStore.getState(), 'playNext').mockResolvedValue()
      render(<MiniPlayerView />)

      fireEvent.click(screen.getByRole('button', { name: '上一首' }))
      fireEvent.click(screen.getByRole('button', { name: '下一首' }))

      expect(playPrev).toHaveBeenCalled()
      expect(playNext).toHaveBeenCalled()
    })
  })

  describe('退出 mini 模式', () => {
    it('双击封面触发退出', () => {
      const onExit = vi.fn()
      render(<MiniPlayerView onExit={onExit} />)

      fireEvent.doubleClick(screen.getByLabelText('双击专辑封面返回正常模式'))
      expect(onExit).toHaveBeenCalledTimes(1)
    })

    it('单击封面不触发退出', () => {
      const onExit = vi.fn()
      render(<MiniPlayerView onExit={onExit} />)

      fireEvent.click(screen.getByLabelText('双击专辑封面返回正常模式'))
      expect(onExit).not.toHaveBeenCalled()
    })

    it('右上角展开按钮也能退出', () => {
      const onExit = vi.fn()
      render(<MiniPlayerView onExit={onExit} />)

      fireEvent.click(screen.getByRole('button', { name: '返回正常模式' }))
      expect(onExit).toHaveBeenCalledTimes(1)
    })

    it('不传 onExit 时没有展开按钮', () => {
      render(<MiniPlayerView />)

      expect(screen.queryByRole('button', { name: '返回正常模式' })).not.toBeInTheDocument()
    })
  })
})
