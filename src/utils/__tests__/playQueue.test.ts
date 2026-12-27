import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  shuffleTracksKeepCurrent,
  weightedShuffleTracksKeepCurrent,
  isSameTrackSet,
  isSameTrackOrder,
  getNextSongInQueue,
  getPrevSongInQueue,
  resolveNextQueueIndex,
  resolvePrevQueueIndex,
  resolveUnshuffleIndex,
  getNextPlayMode,
  pickRandomIndex,
  findGaplessNextIndex,
} from '../playQueue'
import type { PlayMode } from '../../types'

interface Track {
  id: string
  path: string
  weight?: number
}

const tracks: Track[] = [
  { id: '1', path: '/music/1.mp3' },
  { id: '2', path: '/music/2.mp3' },
  { id: '3', path: '/music/3.mp3' },
  { id: '4', path: '/music/4.mp3' },
]

afterEach(() => {
  vi.restoreAllMocks()
})

describe('playQueue - 随机排序与队列比较', () => {
  it('shuffleTracksKeepCurrent 保持当前歌曲在首位且不丢歌', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const result = shuffleTracksKeepCurrent(tracks, 2)
    expect(result[0]).toEqual(tracks[2])
    expect(isSameTrackSet(result, tracks)).toBe(true)
  })

  it('shuffleTracksKeepCurrent 空队列与越界索引安全返回', () => {
    expect(shuffleTracksKeepCurrent([], 0)).toEqual([])
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const result = shuffleTracksKeepCurrent(tracks, 99)
    expect(isSameTrackSet(result, tracks)).toBe(true)
  })

  it('weightedShuffleTracksKeepCurrent 当前歌曲固定第一，其余按权重降序', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const weighted: Track[] = [
      { id: '1', path: '/music/1.mp3', weight: 1 },
      { id: '2', path: '/music/2.mp3', weight: 3 },
      { id: '3', path: '/music/3.mp3', weight: 2 },
    ]
    const result = weightedShuffleTracksKeepCurrent(weighted, 0, (track) => track.weight ?? 1)
    expect(result.map((t) => t.id)).toEqual(['1', '2', '3'])
  })

  it('isSameTrackSet 按多重集合比较，isSameTrackOrder 逐位比较', () => {
    const a = tracks[0]
    const b = tracks[1]
    expect(isSameTrackSet([a, a, b], [b, a, a])).toBe(true)
    expect(isSameTrackSet([a, a, b], [a, b, b])).toBe(false)
    expect(isSameTrackOrder(tracks, [tracks[3], tracks[1], tracks[2], tracks[0]])).toBe(false)
    expect(isSameTrackOrder(tracks, tracks.slice())).toBe(true)
    expect(isSameTrackOrder(tracks, tracks.slice(0, 2))).toBe(false)
  })
})

describe('playQueue - 预取上下首', () => {
  it('getNextSongInQueue 非 loop 模式取下一首并循环', () => {
    expect(getNextSongInQueue(tracks, 0, 'list')?.id).toBe('2')
    expect(getNextSongInQueue(tracks, 2, 'shuffle')?.id).toBe('4')
    expect(getNextSongInQueue(tracks, 3, 'list')?.id).toBe('1')
    expect(getNextSongInQueue([], 0, 'list')).toBeNull()
  })

  it('getNextSongInQueue / getPrevSongInQueue 在 loop 模式保持当前曲', () => {
    expect(getNextSongInQueue(tracks, 1, 'loop')?.id).toBe('2')
    expect(getPrevSongInQueue(tracks, 1, 'loop')?.id).toBe('2')
    expect(getPrevSongInQueue([], 0, 'loop')).toBeNull()
  })

  it('getPrevSongInQueue 非 loop 模式取上一首并循环', () => {
    expect(getPrevSongInQueue(tracks, 0, 'list')?.id).toBe('4')
    expect(getPrevSongInQueue(tracks, 2, 'hot')?.id).toBe('2')
  })

  it('getPrevSongInQueue 在尚未开始播放（currentIndex=-1）时回退到最后一首', () => {
    expect(getPrevSongInQueue(tracks, -1, 'list')?.id).toBe('4')
    expect(getPrevSongInQueue(tracks, -1, 'shuffle')?.id).toBe('4')
    expect(getPrevSongInQueue(tracks, -1, 'hot')?.id).toBe('4')
    expect(getPrevSongInQueue(tracks, -1, 'loop')).toBeNull()
  })
})

describe('playQueue - 切歌索引计算', () => {
  const modes: PlayMode[] = ['list', 'shuffle', 'hot']

  it('resolveNextQueueIndex 顺序/随机模式递进并循环，loop 原地不动', () => {
    expect(resolveNextQueueIndex(0, 4, 'list')).toBe(1)
    expect(resolveNextQueueIndex(3, 4, 'list')).toBe(0)
    for (const mode of modes) {
      expect(resolveNextQueueIndex(1, 4, mode)).toBe(2)
    }
    expect(resolveNextQueueIndex(0, 4, 'loop')).toBe(0)
    expect(resolveNextQueueIndex(-1, 4, 'loop')).toBe(-1)
  })

  it('resolveNextQueueIndex 尚未播放时从第一首开始，空队列返回 -1', () => {
    expect(resolveNextQueueIndex(-1, 4, 'list')).toBe(0)
    expect(resolveNextQueueIndex(-1, 4, 'shuffle')).toBe(0)
    expect(resolveNextQueueIndex(-1, 4, 'hot')).toBe(0)
    expect(resolveNextQueueIndex(0, 0, 'list')).toBe(-1)
  })

  it('resolvePrevQueueIndex 顺序/随机模式回退并循环，loop 原地不动', () => {
    expect(resolvePrevQueueIndex(0, 4, 'list')).toBe(3)
    expect(resolvePrevQueueIndex(2, 4, 'list')).toBe(1)
    for (const mode of modes) {
      expect(resolvePrevQueueIndex(1, 4, mode)).toBe(0)
    }
    expect(resolvePrevQueueIndex(1, 4, 'loop')).toBe(1)
    expect(resolvePrevQueueIndex(-1, 4, 'loop')).toBe(-1)
  })

  it('resolvePrevQueueIndex 尚未播放时落到最后一首，空队列返回 -1', () => {
    expect(resolvePrevQueueIndex(-1, 4, 'list')).toBe(3)
    expect(resolvePrevQueueIndex(-1, 1, 'list')).toBe(0)
    expect(resolvePrevQueueIndex(-1, 4, 'shuffle')).toBe(3)
    expect(resolvePrevQueueIndex(-1, 4, 'hot')).toBe(3)
    expect(resolvePrevQueueIndex(0, 0, 'list')).toBe(-1)
  })

  it('resolveUnshuffleIndex 退出随机时按当前曲目定位原始索引', () => {
    const shuffled = [tracks[2], tracks[0], tracks[3], tracks[1]]
    expect(resolveUnshuffleIndex(tracks, shuffled, 0)).toBe(2)
    expect(resolveUnshuffleIndex(tracks, shuffled, 3)).toBe(1)
    expect(resolveUnshuffleIndex(tracks, shuffled, -1)).toBe(-1)
    expect(resolveUnshuffleIndex(tracks, [tracks[0]], 0)).toBe(0)
    expect(resolveUnshuffleIndex(tracks, [], 0)).toBe(0)
  })

  it('getNextPlayMode 按 list → loop → shuffle → hot → list 循环', () => {
    expect(getNextPlayMode('list')).toBe('loop')
    expect(getNextPlayMode('loop')).toBe('shuffle')
    expect(getNextPlayMode('shuffle')).toBe('hot')
    expect(getNextPlayMode('hot')).toBe('list')
  })

  it('pickRandomIndex 返回 [0, length) 内索引，空列表返回 -1', () => {
    expect(pickRandomIndex(0)).toBe(-1)
    expect(pickRandomIndex(4, () => 0)).toBe(0)
    expect(pickRandomIndex(4, () => 0.5)).toBe(2)
    expect(pickRandomIndex(4, () => 0.9999)).toBe(3)
  })

  it('findGaplessNextIndex 从当前下一位环形定位并兜底全局查找', () => {
    expect(findGaplessNextIndex(tracks, 0, '/music/2.mp3')).toBe(1)
    expect(findGaplessNextIndex(tracks, 3, '/music/1.mp3')).toBe(0)
    expect(findGaplessNextIndex(tracks, 2, '/music/2.mp3')).toBe(1)
    expect(findGaplessNextIndex(tracks, 1, '/music/1.mp3')).toBe(0)
    expect(findGaplessNextIndex(tracks, 0, '/music/missing.mp3')).toBe(-1)
  })
})
