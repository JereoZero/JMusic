import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createSonnerMock } from '../../test/tauriMocks'
import { toast } from 'sonner'
import { usePlayerStore } from '../../stores/playerStore'
import { usePlayerSettingsStore, usePlayQueueStore } from '../../stores/playQueueStore'
import {
  PLAY_MODE_LABELS,
  notifyCollectionPlayAll,
  notifyEntityPlayAll,
  notifyPlaylistPlayAll,
  playNextWithFeedback,
  playPrevWithFeedback,
} from '../playbackFeedback'
import type { Song } from '../../types'

vi.mock('sonner', () => createSonnerMock())

const S1: Song = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 200,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

const S2: Song = {
  id: '2',
  title: '七里香',
  artist: '周杰伦',
  album: '七里香',
  duration: 220,
  path: '/music/2.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

describe('playbackFeedback · 上一首 / 下一首提示', () => {
  beforeEach(() => {
    vi.mocked(toast).mockClear()
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
    usePlayQueueStore.setState({ queue: [S1, S2], originalQueue: [S1, S2], currentIndex: 0 })
    usePlayerStore.setState({ currentSong: S1, currentTime: 10, isPlaying: true })
  })

  it('下一首切歌成功后提示目标歌曲与歌手', async () => {
    vi.spyOn(usePlayerStore.getState(), 'playNext').mockImplementation(async () => {
      usePlayerStore.setState({ currentSong: S2, currentTime: 0 })
      usePlayQueueStore.setState({ currentIndex: 1 })
    })

    await playNextWithFeedback()

    expect(toast).toHaveBeenCalledWith('下一首：七里香 - 周杰伦')
  })

  it('上一首超过 3 秒先回到本曲开头时提示回到开头', async () => {
    usePlayerStore.setState({ currentTime: 30 })
    vi.spyOn(usePlayerStore.getState(), 'playPrev').mockImplementation(async () => {
      usePlayerStore.setState({ currentTime: 0 })
    })

    await playPrevWithFeedback()

    expect(toast).toHaveBeenCalledWith('已回到开头：晴天 - 周杰伦')
  })

  it('上一首切到前一首后提示目标歌曲与歌手', async () => {
    usePlayerStore.setState({ currentSong: S2, currentTime: 1 })
    usePlayQueueStore.setState({ currentIndex: 1 })
    vi.spyOn(usePlayerStore.getState(), 'playPrev').mockImplementation(async () => {
      usePlayerStore.setState({ currentSong: S1, currentTime: 0 })
      usePlayQueueStore.setState({ currentIndex: 0 })
    })

    await playPrevWithFeedback()

    expect(toast).toHaveBeenCalledWith('上一首：晴天 - 周杰伦')
  })

  it('单曲循环按下上一首/下一首重播当前歌曲也给出提示', async () => {
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'loop' } })
    vi.spyOn(usePlayerStore.getState(), 'playNext').mockImplementation(async () => {
      usePlayerStore.setState({ currentTime: 0 })
    })

    await playNextWithFeedback()

    expect(toast).toHaveBeenCalledWith('下一首：晴天 - 周杰伦')
  })

  it('列表模式切歌失败/无变化时不额外报成功提示', async () => {
    vi.spyOn(usePlayerStore.getState(), 'playNext').mockResolvedValue(undefined)

    await playNextWithFeedback()

    expect(toast).not.toHaveBeenCalled()
  })

  it('空队列按下下一首时提示没有下一首', async () => {
    usePlayQueueStore.setState({ queue: [], originalQueue: [], currentIndex: 0 })
    vi.spyOn(usePlayerStore.getState(), 'playNext').mockResolvedValue(undefined)

    await playNextWithFeedback()

    expect(toast).toHaveBeenCalledWith('没有下一首')
  })

  it('四档播放模式提示名称完整，覆盖顺序/单曲循环/随机/随机热播', () => {
    expect(PLAY_MODE_LABELS).toEqual({
      list: '顺序播放',
      loop: '单曲循环',
      shuffle: '随机播放',
      hot: '随机热播',
    })
  })

  it('专辑 / 歌手播放全部提示包含名称、模式与歌曲数量', () => {
    notifyEntityPlayAll('album', '黑马', 10, 'shuffle')
    expect(toast).toHaveBeenLastCalledWith('正在播放专辑《黑马》（随机播放，共 10 首）')

    notifyEntityPlayAll('artist', '周杰伦', 12, 'hot')
    expect(toast).toHaveBeenLastCalledWith('正在播放周杰伦的曲子（随机热播，共 12 首）')
  })

  it('歌单 / 我喜欢 / 本地音乐播放全部也走统一提示格式', () => {
    notifyPlaylistPlayAll('通勤', 3, 'list')
    expect(toast).toHaveBeenLastCalledWith('正在播放歌单《通勤》（顺序播放，共 3 首）')

    notifyCollectionPlayAll('liked', 2, 'loop')
    expect(toast).toHaveBeenLastCalledWith('正在播放我喜欢的音乐（单曲循环，共 2 首）')

    notifyCollectionPlayAll('local', 8, 'shuffle')
    expect(toast).toHaveBeenLastCalledWith('正在播放本地音乐（随机播放，共 8 首）')
  })
})
