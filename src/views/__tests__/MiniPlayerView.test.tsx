import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import MiniPlayerView from '../MiniPlayerView'
import { usePlayerStore } from '../../stores/playerStore'
import { usePlayQueueStore } from '../../stores/playQueueStore'
import type { Song } from '../../types'

// 封面走 Tauri IPC，与队列展示逻辑无关：桩掉避免异步噪音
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

const SONGS: Song[] = [
  makeSong('1', '晴天', '周杰伦', '叶惠美', '/music/1.mp3'),
  makeSong('2', '稻香', '周杰伦', '魔杰座', '/music/2.mp3'),
  makeSong('3', '倒数', '邓紫棋', '倒数', '/music/3.mp3'),
]

describe('MiniPlayerView', () => {
  beforeEach(() => {
    usePlayQueueStore.setState({ queue: SONGS, currentIndex: 0 })
    usePlayerStore.setState({ currentSong: SONGS[0], isPlaying: true })
  })

  it('展示当前歌曲信息与播放队列', () => {
    render(<MiniPlayerView />)

    expect(screen.getByRole('heading', { name: '晴天' })).toBeInTheDocument()
    expect(screen.getByText('周杰伦 · 叶惠美')).toBeInTheDocument()
    expect(screen.getByText('播放队列')).toBeInTheDocument()
    expect(screen.getByText('3 首')).toBeInTheDocument()

    // 队列三首都可点
    expect(screen.getByRole('button', { name: '播放 晴天' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '播放 稻香' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '播放 倒数' })).toBeInTheDocument()
  })

  it('点击队列项按索引播放（复用现有队列，不重建）', () => {
    const playSongAtIndexSpy = vi
      .spyOn(usePlayerStore.getState(), 'playSongAtIndex')
      .mockResolvedValue(undefined)

    render(<MiniPlayerView />)
    fireEvent.click(screen.getByRole('button', { name: '播放 稻香' }))

    expect(playSongAtIndexSpy).toHaveBeenCalledWith(1)
  })

  it('队列为空时显示空状态', () => {
    usePlayQueueStore.setState({ queue: [] })
    usePlayerStore.setState({ currentSong: null })

    render(<MiniPlayerView />)

    expect(screen.getByText('队列为空')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '未在播放' })).toBeInTheDocument()
  })

  describe('双击专辑封面退出', () => {
    it('传入 onExit 时双击封面触发退出，并显示文字提示', () => {
      const onExit = vi.fn()
      render(<MiniPlayerView onExit={onExit} />)

      expect(screen.getByText('双击专辑封面返回正常模式')).toBeInTheDocument()

      const cover = screen.getByRole('button', { name: '双击专辑封面返回正常模式' })
      fireEvent.doubleClick(cover)
      expect(onExit).toHaveBeenCalledTimes(1)
    })

    it('单击封面不触发退出', () => {
      const onExit = vi.fn()
      render(<MiniPlayerView onExit={onExit} />)

      fireEvent.click(screen.getByRole('button', { name: '双击专辑封面返回正常模式' }))
      expect(onExit).not.toHaveBeenCalled()
    })

    it('不传 onExit 时不显示提示，封面不可点', () => {
      render(<MiniPlayerView />)

      expect(screen.queryByText('双击专辑封面返回正常模式')).not.toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: '双击专辑封面返回正常模式' })
      ).not.toBeInTheDocument()
    })
  })
})
