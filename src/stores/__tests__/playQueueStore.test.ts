import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  usePlayQueueStore,
  usePlayerSettingsStore,
  isSameTrackSet,
  isSameTrackOrder,
} from '../playQueueStore'
import { useLibraryStore } from '../libraryStore'
import {
  PLAY_QUEUE_LEGACY_KEY,
  PLAY_QUEUE_SESSION_KEY,
  PLAY_QUEUE_STRUCTURE_KEY,
} from '../playQueuePersistence'
import { useOperationLogStore } from '../operationLogStore'
import type { Song } from '../../types'

// libraryStore → coverStore → playerStore 会在本套件中注册队列播放桥；
// 删除/清空当前曲时只覆写停止收尾 / gapless 监听会触发的后端命令，避免真实 invoke 噪声。
vi.mock('../../api/modules', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/modules')>()
  return {
    ...actual,
    stopSong: vi.fn().mockResolvedValue(undefined),
    addPlayHistory: vi.fn().mockResolvedValue(undefined),
    prepareNextSong: vi.fn().mockResolvedValue(undefined),
  }
})

const createMockSong = (overrides?: Partial<Song>): Song => ({
  id: 'test-id',
  title: 'Test Song',
  artist: 'Test Artist',
  album: 'Test Album',
  duration: 180,
  path: '/test/song.mp3',
  created_at: '2024-01-01T00:00:00.000Z',
  ...overrides,
})

function makeQueue(count: number): Song[] {
  return Array.from({ length: count }, (_, i) =>
    createMockSong({ id: String(i + 1), title: `Song ${i + 1}`, path: `/music/${i + 1}.mp3` })
  )
}

function resetQueue(songs: Song[], index = 0) {
  usePlayQueueStore.setState({
    queue: [...songs],
    originalQueue: [...songs],
    currentIndex: index,
    queueSource: 'local',
    lastSongPath: null,
  })
}

describe('isSameTrackSet', () => {
  // 用于「同一列表内切歌不重置队列」：列表顺序与队列顺序（shuffle 后）不同，
  // 必须按集合比较，否则每次点击都会重新洗牌
  it('顺序不同但歌曲相同应判定为同一批', () => {
    const a = makeQueue(3)
    const b = [a[2], a[0], a[1]]
    expect(isSameTrackSet(a, b)).toBe(true)
  })

  it('长度不同或歌曲不同应判定为不同批', () => {
    const a = makeQueue(3)
    expect(isSameTrackSet(a, makeQueue(4))).toBe(false)
    expect(isSameTrackSet(a, [a[0], a[1], createMockSong({ path: '/music/other.mp3' })])).toBe(
      false
    )
  })

  it('两个空队列视为同一批', () => {
    expect(isSameTrackSet([], [])).toBe(true)
  })
})

describe('playerSettingsStore', () => {
  beforeEach(() => {
    usePlayerSettingsStore.setState({
      settings: { volume: 0.8, playMode: 'list' },
    })
  })

  it('setVolume should update volume', () => {
    usePlayerSettingsStore.getState().setVolume(0.5)
    expect(usePlayerSettingsStore.getState().settings.volume).toBe(0.5)
  })

  it('setPlayMode should cycle through modes', () => {
    const store = usePlayerSettingsStore
    store.getState().setPlayMode('shuffle')
    expect(store.getState().settings.playMode).toBe('shuffle')
    store.getState().setPlayMode('loop')
    expect(store.getState().settings.playMode).toBe('loop')
    store.getState().setPlayMode('list')
    expect(store.getState().settings.playMode).toBe('list')
  })
})

describe('playQueueStore - setQueue', () => {
  beforeEach(() => resetQueue([]))

  it('should set queue and reset originalQueue', () => {
    const songs = makeQueue(3)
    usePlayQueueStore.getState().setQueue(songs, 1, 'local')
    const state = usePlayQueueStore.getState()
    expect(state.queue).toEqual(songs)
    expect(state.originalQueue).toEqual(songs)
    expect(state.currentIndex).toBe(1)
    expect(state.queueSource).toBe('local')
  })
})

describe('playQueueStore - getCurrentSong', () => {
  it('should return song at currentIndex', () => {
    const songs = makeQueue(3)
    resetQueue(songs, 1)
    expect(usePlayQueueStore.getState().getCurrentSong()?.id).toBe('2')
  })

  it('should return null when queue is empty', () => {
    resetQueue([])
    expect(usePlayQueueStore.getState().getCurrentSong()).toBeNull()
  })

  it('should return null when index out of bounds', () => {
    resetQueue(makeQueue(2), 5)
    expect(usePlayQueueStore.getState().getCurrentSong()).toBeNull()
  })
})

describe('playQueueStore - moveToNext', () => {
  it('should advance to next in list mode', () => {
    const songs = makeQueue(3)
    resetQueue(songs, 0)
    const next = usePlayQueueStore.getState().moveToNext('list')
    expect(next?.id).toBe('2')
    expect(usePlayQueueStore.getState().currentIndex).toBe(1)
  })

  it('should wrap from last to first in list mode', () => {
    const songs = makeQueue(2)
    resetQueue(songs, 1)
    const next = usePlayQueueStore.getState().moveToNext('list')
    expect(next?.id).toBe('1')
  })

  it('should stay at current in loop mode', () => {
    const songs = makeQueue(3)
    resetQueue(songs, 1)
    const next = usePlayQueueStore.getState().moveToNext('loop')
    expect(next?.id).toBe('2')
    expect(usePlayQueueStore.getState().currentIndex).toBe(1)
  })

  it('should return random song in shuffle mode', () => {
    const songs = makeQueue(10)
    resetQueue(songs, 3)
    const next = usePlayQueueStore.getState().moveToNext('shuffle')
    expect(next).toBeDefined()
    expect(next!.id).toBeDefined()
  })

  it('should return null when queue is empty', () => {
    resetQueue([])
    expect(usePlayQueueStore.getState().moveToNext('list')).toBeNull()
  })
})

describe('playQueueStore - moveToPrev', () => {
  it('should go to previous in list mode', () => {
    resetQueue(makeQueue(3), 2)
    const prev = usePlayQueueStore.getState().moveToPrev('list')
    expect(prev?.id).toBe('2')
  })

  it('should wrap from first to last in list mode', () => {
    resetQueue(makeQueue(2), 0)
    const prev = usePlayQueueStore.getState().moveToPrev('list')
    expect(prev?.id).toBe('2')
  })

  it('无当前歌曲（currentIndex=-1）时上一首应落到最后一首', () => {
    // 回归：旧实现 (-1 - 1 + len) % len 得到倒数第二首
    resetQueue(makeQueue(3), -1)
    const prev = usePlayQueueStore.getState().moveToPrev('list')
    expect(prev?.id).toBe('3')
    expect(usePlayQueueStore.getState().currentIndex).toBe(2)
  })

  it('无当前歌曲（currentIndex=-1）时下一首应落到第一首', () => {
    resetQueue(makeQueue(3), -1)
    const next = usePlayQueueStore.getState().moveToNext('list')
    expect(next?.id).toBe('1')
    expect(usePlayQueueStore.getState().currentIndex).toBe(0)
  })
})

describe('playQueueStore - addToQueue', () => {
  it('should append song to both queue and originalQueue', () => {
    resetQueue(makeQueue(2))
    const newSong = createMockSong({ id: '99', path: '/music/99.mp3' })
    usePlayQueueStore.getState().addToQueue(newSong)
    const state = usePlayQueueStore.getState()
    expect(state.queue).toHaveLength(3)
    expect(state.originalQueue).toHaveLength(3)
    expect(state.queue[2].id).toBe('99')
    expect(state.originalQueue[2].id).toBe('99')
  })
})

describe('playQueueStore - addToQueueNext', () => {
  it('should insert after current song', () => {
    const songs = makeQueue(4)
    resetQueue(songs, 1)
    const newSong = createMockSong({ id: '99', path: '/music/99.mp3' })
    usePlayQueueStore.getState().addToQueueNext(newSong)
    const state = usePlayQueueStore.getState()
    expect(state.queue[2].id).toBe('99')
  })

  it('当前歌曲不在 originalQueue 时应追加到末尾而非开头', () => {
    // 回归：findIndex 返回 -1 时原实现 splice(-1 + 1 = 0) 把新歌插到最前面
    const songs = makeQueue(3)
    usePlayQueueStore.setState({
      queue: [...songs],
      originalQueue: [songs[0], songs[2]],
      currentIndex: 2,
      queueSource: 'local',
      lastSongPath: null,
    })
    const newSong = createMockSong({ id: '99', path: '/music/99.mp3' })
    usePlayQueueStore.getState().addToQueueNext(newSong)

    const state = usePlayQueueStore.getState()
    expect(state.originalQueue.map((s) => s.id)).toEqual(['1', '3', '99'])
    expect(state.queue.map((s) => s.id)).toEqual(['1', '2', '3', '99'])
  })
})

describe('playQueueStore - removeFromQueue', () => {
  it('should remove by index and adjust currentIndex', () => {
    const songs = makeQueue(5)
    resetQueue(songs, 2)
    usePlayQueueStore.getState().removeFromQueue(1)
    const state = usePlayQueueStore.getState()
    expect(state.queue).toHaveLength(4)
    expect(state.currentIndex).toBe(1)
  })

  it('should adjust currentIndex when removing current song', () => {
    const songs = makeQueue(3)
    resetQueue(songs, 1)
    usePlayQueueStore.getState().removeFromQueue(1)
    const state = usePlayQueueStore.getState()
    expect(state.queue).toHaveLength(2)
    expect(state.currentIndex).toBe(1)
  })

  it('should update originalQueue by path', () => {
    const songs = makeQueue(3)
    resetQueue(songs, 0)
    usePlayQueueStore.getState().removeFromQueue(1)
    const state = usePlayQueueStore.getState()
    expect(state.originalQueue).toHaveLength(2)
    expect(state.originalQueue[0].id).toBe('1')
    expect(state.originalQueue[1].id).toBe('3')
  })

  it('should not mutate state on invalid index', () => {
    const songs = makeQueue(3)
    resetQueue(songs, 0)
    usePlayQueueStore.getState().removeFromQueue(99)
    expect(usePlayQueueStore.getState().queue).toHaveLength(3)
  })

  it('should work after shuffle (path-based removal)', () => {
    const songs = [
      createMockSong({ id: '1', path: '/a.mp3' }),
      createMockSong({ id: '2', path: '/b.mp3' }),
      createMockSong({ id: '3', path: '/c.mp3' }),
      createMockSong({ id: '4', path: '/d.mp3' }),
    ]
    resetQueue(songs, 0)
    usePlayQueueStore.getState().shuffleQueue()
    usePlayQueueStore.getState().removeFromQueue(0)
    const state = usePlayQueueStore.getState()
    expect(state.originalQueue).toHaveLength(3)
  })

  it('日志记录实际被移除的歌曲而不是后一位歌曲', () => {
    const songs = makeQueue(3)
    resetQueue(songs, 0)
    const logSpy = vi.spyOn(useOperationLogStore.getState(), 'log')

    usePlayQueueStore.getState().removeFromQueue(1)

    expect(logSpy).toHaveBeenCalledWith(
      '队列移除歌曲',
      'Song 2',
      undefined,
      expect.objectContaining({
        fields: expect.objectContaining({ title: 'Song 2', path: '/music/2.mp3', index: 1 }),
      })
    )
  })
})

describe('playQueueStore - clearQueue', () => {
  it('should clear both queue and originalQueue', () => {
    resetQueue(makeQueue(3), 1)
    usePlayQueueStore.getState().clearQueue()
    const state = usePlayQueueStore.getState()
    expect(state.queue).toHaveLength(0)
    expect(state.originalQueue).toHaveLength(0)
    expect(state.currentIndex).toBe(-1)
  })
})

describe('playQueueStore - moveInQueue', () => {
  it('should swap positions and track index', () => {
    const songs = makeQueue(5)
    resetQueue(songs, 2)
    usePlayQueueStore.getState().moveInQueue(1, 4)
    const state = usePlayQueueStore.getState()
    expect(state.queue[4].id).toBe('2')
    expect(state.currentIndex).toBe(1)
  })

  it('should update both queue and originalQueue', () => {
    const songs = makeQueue(3)
    resetQueue(songs, 0)
    usePlayQueueStore.getState().moveInQueue(0, 2)
    const state = usePlayQueueStore.getState()
    expect(state.queue[2].id).toBe('1')
    expect(state.originalQueue[2].id).toBe('1')
  })

  it('should adjust currentIndex when moving current item', () => {
    const songs = makeQueue(3)
    resetQueue(songs, 0)
    usePlayQueueStore.getState().moveInQueue(0, 2)
    expect(usePlayQueueStore.getState().currentIndex).toBe(2)
  })

  it('should not change on invalid indices', () => {
    resetQueue(makeQueue(3), 0)
    usePlayQueueStore.getState().moveInQueue(-1, 0)
    expect(usePlayQueueStore.getState().queue).toHaveLength(3)
  })
})

describe('playQueueStore - shuffle/unshuffle', () => {
  it('should shuffle queue preserving current song position', () => {
    const songs = makeQueue(5)
    resetQueue(songs, 2)
    usePlayQueueStore.getState().shuffleQueue()
    const state = usePlayQueueStore.getState()
    expect(state.queue).toHaveLength(5)
    expect(state.originalQueue).toHaveLength(5)
    expect(state.queue[state.currentIndex].id).toBe('3')
  })

  it('unshuffle should restore original order', () => {
    const songs = makeQueue(5)
    resetQueue(songs, 2)
    usePlayQueueStore.getState().shuffleQueue()
    usePlayQueueStore.getState().unshuffleQueue()
    const state = usePlayQueueStore.getState()
    expect(state.queue.map((s) => s.id)).toEqual(['1', '2', '3', '4', '5'])
    expect(state.currentIndex).toBe(2)
  })

  it('shuffle on empty queue should not error', () => {
    resetQueue([])
    usePlayQueueStore.getState().shuffleQueue()
    expect(usePlayQueueStore.getState().queue).toHaveLength(0)
  })

  it('unshuffle on empty originalQueue should not error', () => {
    usePlayQueueStore.setState({ queue: [], originalQueue: [], currentIndex: -1 })
    usePlayQueueStore.getState().unshuffleQueue()
  })

  it('unshuffle 在无当前歌曲时保持 currentIndex=-1', () => {
    // 回归：旧实现会把 currentIndex 置成 0，凭空选中第一首
    resetQueue(makeQueue(3), -1)
    usePlayQueueStore.getState().unshuffleQueue()
    const state = usePlayQueueStore.getState()
    expect(state.queue).toHaveLength(3)
    expect(state.currentIndex).toBe(-1)
  })
})

describe('playQueueStore - toggleShuffle', () => {
  beforeEach(() => {
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
  })

  it('开启随机：切到 shuffle 并打乱队列，当前歌曲保持在第一位', () => {
    const songs = makeQueue(5)
    resetQueue(songs, 2)
    usePlayQueueStore.getState().toggleShuffle()
    const state = usePlayQueueStore.getState()
    expect(usePlayerSettingsStore.getState().settings.playMode).toBe('shuffle')
    expect(state.queue[state.currentIndex].id).toBe('3')
    expect(isSameTrackSet(state.queue, songs)).toBe(true)
  })

  it('关闭随机：回到 list 并恢复原始顺序', () => {
    const songs = makeQueue(5)
    resetQueue(songs, 2)
    usePlayQueueStore.getState().toggleShuffle()
    usePlayQueueStore.getState().toggleShuffle()
    const state = usePlayQueueStore.getState()
    expect(usePlayerSettingsStore.getState().settings.playMode).toBe('list')
    expect(state.queue.map((s) => s.id)).toEqual(['1', '2', '3', '4', '5'])
    expect(state.currentIndex).toBe(2)
  })

  it('从单曲循环点随机：直接进入 shuffle', () => {
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'loop' } })
    resetQueue(makeQueue(3), 0)
    usePlayQueueStore.getState().toggleShuffle()
    expect(usePlayerSettingsStore.getState().settings.playMode).toBe('shuffle')
  })
})

describe('playQueueStore - 随机热播（hot）', () => {
  beforeEach(() => {
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
    useLibraryStore.setState({ playCounts: new Map() })
  })

  it('setQueue 在热播模式下按播放次数加权排序并保持当前歌曲在第一位', () => {
    const songs = makeQueue(4)
    useLibraryStore.setState({
      playCounts: new Map([
        ['/music/2.mp3', 51], // > 50：权重 2
        ['/music/3.mp3', 201], // > 200：权重 3（封顶）
      ]),
    })
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'hot' } })
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5)

    usePlayQueueStore.getState().setQueue(songs, 0, 'local')
    const state = usePlayQueueStore.getState()
    // 当前歌曲（1）固定第一；其余按权重降序：3（权重3）→ 2（权重2）→ 4（权重1）
    expect(state.queue.map((s) => s.id)).toEqual(['1', '3', '2', '4'])
    expect(state.currentIndex).toBe(0)
    expect(state.originalQueue).toEqual(songs)
    randomSpy.mockRestore()
  })

  it('cyclePlayMode：list → loop → shuffle → hot → list，进入随机热播按权重排队，离开恢复原顺序', () => {
    const songs = makeQueue(4)
    useLibraryStore.setState({
      playCounts: new Map([
        ['/music/2.mp3', 80],
        ['/music/3.mp3', 240],
      ]),
    })
    resetQueue(songs, 0)
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5)

    const cycle = () => usePlayQueueStore.getState().cyclePlayMode()
    expect(cycle()).toBe('loop')
    expect(cycle()).toBe('shuffle')
    expect(cycle()).toBe('hot')
    expect(usePlayQueueStore.getState().queue.map((s) => s.id)).toEqual(['1', '3', '2', '4'])
    expect(cycle()).toBe('list')
    expect(usePlayQueueStore.getState().queue.map((s) => s.id)).toEqual(['1', '2', '3', '4'])
    expect(usePlayQueueStore.getState().currentIndex).toBe(0)
    randomSpy.mockRestore()
  })

  it('热播模式 currentIndex=-1 时加权打乱全部且保持未选中状态', () => {
    const songs = makeQueue(3)
    useLibraryStore.setState({ playCounts: new Map([['/music/2.mp3', 300]]) })
    resetQueue(songs, -1)
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5)
    usePlayQueueStore.getState().weightedShuffleQueue()
    const state = usePlayQueueStore.getState()
    expect(state.queue.map((s) => s.id)).toEqual(['2', '1', '3'])
    expect(state.currentIndex).toBe(-1)
    randomSpy.mockRestore()
  })
})

describe('playQueueStore - setLastSongPath / setCurrentIndex', () => {
  it('setLastSongPath should update path', () => {
    usePlayQueueStore.getState().setLastSongPath('/test.mp3')
    expect(usePlayQueueStore.getState().lastSongPath).toBe('/test.mp3')
  })

  it('setLastSongPath should allow null', () => {
    usePlayQueueStore.getState().setLastSongPath('/test.mp3')
    usePlayQueueStore.getState().setLastSongPath(null)
    expect(usePlayQueueStore.getState().lastSongPath).toBeNull()
  })

  it('setCurrentIndex should update index', () => {
    usePlayQueueStore.getState().setCurrentIndex(3)
    expect(usePlayQueueStore.getState().currentIndex).toBe(3)
  })
})

describe('isSameTrackSet 多重集合与顺序', () => {
  it('重复歌曲按出现次数比较，不能只按去重路径判断', () => {
    const a = createMockSong({ id: 'a', path: '/a.mp3' })
    const b = createMockSong({ id: 'b', path: '/b.mp3' })
    expect(isSameTrackSet([a, a, b], [a, b, b])).toBe(false)
    expect(isSameTrackSet([a, a, b], [b, a, a])).toBe(true)
    expect(isSameTrackSet([a, b], [a, a])).toBe(false)
  })

  it('isSameTrackOrder 逐位比较顺序', () => {
    const a = makeQueue(3)
    expect(isSameTrackOrder(a, [a[2], a[1], a[0]])).toBe(false)
    expect(isSameTrackOrder(a, makeQueue(3))).toBe(true)
    expect(isSameTrackOrder(a, a.slice(0, 2))).toBe(false)
  })
})

describe('playQueueStore - 队列快照与 lastSongPath', () => {
  beforeEach(() => {
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
    usePlayQueueStore.setState({
      queue: [],
      originalQueue: [],
      currentIndex: -1,
      queueSource: 'local',
      queueSourceKey: null,
      lastSongPath: null,
    })
  })

  it('setQueue / setQueueSource 保存来源上下文键', () => {
    const songs = makeQueue(2)
    usePlayQueueStore.getState().setQueue(songs, 1, 'playlist', 'p1')
    let state = usePlayQueueStore.getState()
    expect(state.queueSourceKey).toBe('p1')
    expect(state.currentIndex).toBe(1)

    usePlayQueueStore.getState().setQueueSource('album', '周杰伦|叶惠美')
    state = usePlayQueueStore.getState()
    expect(state.queueSource).toBe('album')
    expect(state.queueSourceKey).toBe('周杰伦|叶惠美')
  })

  it('删除当前播放歌曲时把 lastSongPath 同步为下一首', () => {
    const songs = makeQueue(2)
    usePlayQueueStore.setState({
      queue: [...songs],
      originalQueue: [...songs],
      currentIndex: 0,
      lastSongPath: '/music/1.mp3',
    })
    usePlayQueueStore.getState().removeFromQueue(0)
    const state = usePlayQueueStore.getState()
    expect(state.queue.map((s) => s.id)).toEqual(['2'])
    expect(state.currentIndex).toBe(0)
    expect(state.lastSongPath).toBe('/music/2.mp3')
  })

  it('删除最后一首当前歌曲时清空 lastSongPath', () => {
    const songs = makeQueue(1)
    usePlayQueueStore.setState({
      queue: [...songs],
      originalQueue: [...songs],
      currentIndex: 0,
      lastSongPath: '/music/1.mp3',
    })
    usePlayQueueStore.getState().removeFromQueue(0)
    const state = usePlayQueueStore.getState()
    expect(state.queue).toHaveLength(0)
    expect(state.currentIndex).toBe(-1)
    expect(state.lastSongPath).toBeNull()
  })

  it('删除非当前歌曲不改变 lastSongPath', () => {
    const songs = makeQueue(3)
    usePlayQueueStore.setState({
      queue: [...songs],
      originalQueue: [...songs],
      currentIndex: 1,
      lastSongPath: '/music/2.mp3',
    })
    usePlayQueueStore.getState().removeFromQueue(0)
    expect(usePlayQueueStore.getState().lastSongPath).toBe('/music/2.mp3')
    expect(usePlayQueueStore.getState().currentIndex).toBe(0)
  })

  it('clearQueue 同时重置来源、上下文键与 lastSongPath', () => {
    const songs = makeQueue(2)
    usePlayQueueStore.getState().setQueue(songs, 0, 'playlist', 'p1')
    usePlayQueueStore.getState().setLastSongPath('/music/1.mp3')
    usePlayQueueStore.getState().clearQueue()
    const state = usePlayQueueStore.getState()
    expect(state.queue).toHaveLength(0)
    expect(state.originalQueue).toHaveLength(0)
    expect(state.currentIndex).toBe(-1)
    expect(state.lastSongPath).toBeNull()
    expect(state.queueSource).toBe('local')
    expect(state.queueSourceKey).toBeNull()
  })

  it('持久化拆分为轻量会话快照与紧凑结构快照', () => {
    const songs = makeQueue(2)
    usePlayQueueStore.getState().setQueue(songs, 0, 'album', '周杰伦|叶惠美')
    usePlayQueueStore.getState().setLastSongPath('/music/1.mp3')
    const session = JSON.parse(localStorage.getItem(PLAY_QUEUE_SESSION_KEY) || '{}')
    expect(session.lastSongPath).toBe('/music/1.mp3')
    expect(session.queueSource).toBe('album')
    expect(session.queueSourceKey).toBe('周杰伦|叶惠美')
    expect(session.currentIndex).toBe(0)
    expect(session.lastSong).toMatchObject({ id: '1', path: '/music/1.mp3' })
    const structure = JSON.parse(localStorage.getItem(PLAY_QUEUE_STRUCTURE_KEY) || '{}')
    expect(structure.version).toBe(2)
    expect(structure.queue).toHaveLength(2)
    expect(structure.original).toHaveLength(2)
    expect(structure.songs).toHaveLength(2)
    expect(structure.songs[0][0]).toBe('/music/1.mp3')
    expect(localStorage.getItem(PLAY_QUEUE_LEGACY_KEY)).toBeNull()
  })
})

describe('playQueueStore - 同 path 重复条目身份', () => {
  const dupSong = () => createMockSong({ id: 'dup', title: 'Dup', path: '/music/dup.mp3' })
  const aSong = () => createMockSong({ id: 'a', title: 'A', path: '/music/a.mp3' })
  const bSong = () => createMockSong({ id: 'b', title: 'B', path: '/music/b.mp3' })
  const cSong = () => createMockSong({ id: 'c', title: 'C', path: '/music/c.mp3' })

  const paths = (list: Song[]) => list.map((s) => s.path)
  const countPath = (list: Song[], path: string) => list.filter((s) => s.path === path).length

  beforeEach(() => {
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
    usePlayQueueStore.setState({
      queue: [],
      originalQueue: [],
      currentIndex: -1,
      queueSource: 'local',
      lastSongPath: null,
    })
  })

  it('removeFromQueue 删除中间重复项：只删该项，originalQueue 对应不错位', () => {
    const a = aSong()
    const b = bSong()
    resetQueue([a, dupSong(), dupSong(), dupSong(), b], 0)
    usePlayQueueStore.getState().removeFromQueue(2)
    const state = usePlayQueueStore.getState()
    expect(paths(state.queue)).toEqual([
      '/music/a.mp3',
      '/music/dup.mp3',
      '/music/dup.mp3',
      '/music/b.mp3',
    ])
    expect(paths(state.originalQueue)).toEqual(paths(state.queue))
    expect(countPath(state.originalQueue, '/music/dup.mp3')).toBe(2)
    expect(state.currentIndex).toBe(0)
  })

  it('clearUpcoming 只保留当前及历史，与当前同 path 的待播重复项一并删除', () => {
    const a = aSong()
    const b = bSong()
    resetQueue([a, dupSong(), dupSong(), dupSong(), b], 1)
    usePlayQueueStore.getState().clearUpcoming()
    const state = usePlayQueueStore.getState()
    expect(paths(state.queue)).toEqual(['/music/a.mp3', '/music/dup.mp3'])
    expect(paths(state.originalQueue)).toEqual(paths(state.queue))
    expect(countPath(state.originalQueue, '/music/dup.mp3')).toBe(1)
  })

  it('addToQueueNext 插到当前重复项之后，queue 与 originalQueue 位置一致', () => {
    const a = aSong()
    const b = bSong()
    resetQueue([a, dupSong(), dupSong(), b], 1)
    usePlayQueueStore.getState().addToQueueNext(cSong())
    const state = usePlayQueueStore.getState()
    expect(paths(state.queue)).toEqual([
      '/music/a.mp3',
      '/music/dup.mp3',
      '/music/c.mp3',
      '/music/dup.mp3',
      '/music/b.mp3',
    ])
    expect(paths(state.originalQueue)).toEqual(paths(state.queue))
  })

  it('addBatchToQueueNext 批量插到当前重复项之后', () => {
    const a = aSong()
    const b = bSong()
    resetQueue([a, dupSong(), dupSong(), b], 1)
    usePlayQueueStore.getState().addBatchToQueueNext([cSong(), cSong()])
    const state = usePlayQueueStore.getState()
    expect(paths(state.queue)).toEqual([
      '/music/a.mp3',
      '/music/dup.mp3',
      '/music/c.mp3',
      '/music/c.mp3',
      '/music/dup.mp3',
      '/music/b.mp3',
    ])
    expect(paths(state.originalQueue)).toEqual(paths(state.queue))
  })

  it('moveInQueue 移动重复项：queue 与 originalQueue 同步，currentIndex 正确', () => {
    const a = aSong()
    const b = bSong()
    resetQueue([a, dupSong(), dupSong(), b], 0)
    usePlayQueueStore.getState().moveInQueue(3, 1)
    const state = usePlayQueueStore.getState()
    expect(paths(state.queue)).toEqual([
      '/music/a.mp3',
      '/music/b.mp3',
      '/music/dup.mp3',
      '/music/dup.mp3',
    ])
    expect(paths(state.originalQueue)).toEqual(paths(state.queue))
    expect(state.currentIndex).toBe(0)
  })

  it('moveToNext / moveToPrev 在重复项下索引与当前歌曲正确', () => {
    const a = aSong()
    const b = bSong()
    resetQueue([a, dupSong(), dupSong(), b], 1)
    const next = usePlayQueueStore.getState().moveToNext('list')
    expect(next?.path).toBe('/music/dup.mp3')
    expect(usePlayQueueStore.getState().currentIndex).toBe(2)
    const prev = usePlayQueueStore.getState().moveToPrev('list')
    expect(prev?.path).toBe('/music/dup.mp3')
    expect(usePlayQueueStore.getState().currentIndex).toBe(1)
  })

  it('shuffle/unshuffle 保留重复项，退出随机后当前歌曲回到正确原始索引', () => {
    const a = aSong()
    const b = bSong()
    resetQueue([a, dupSong(), dupSong(), dupSong(), b], 2)
    usePlayQueueStore.getState().shuffleQueue()
    let state = usePlayQueueStore.getState()
    expect(state.queue).toHaveLength(5)
    expect(countPath(state.queue, '/music/dup.mp3')).toBe(3)
    expect(state.queue[state.currentIndex].path).toBe('/music/dup.mp3')
    usePlayQueueStore.getState().unshuffleQueue()
    state = usePlayQueueStore.getState()
    expect(paths(state.queue)).toEqual([
      '/music/a.mp3',
      '/music/dup.mp3',
      '/music/dup.mp3',
      '/music/dup.mp3',
      '/music/b.mp3',
    ])
    expect(state.currentIndex).toBe(2)
  })

  it('快照保存与恢复在重复项下保持条目对应', () => {
    const a = aSong()
    const b = bSong()
    resetQueue([a, dupSong(), dupSong(), b], 1)
    const snapshot = usePlayQueueStore.getState().getQueueSnapshot()
    usePlayQueueStore.getState().clearQueue()
    expect(usePlayQueueStore.getState().queue).toHaveLength(0)
    usePlayQueueStore.getState().restoreQueueSnapshot(snapshot)
    const state = usePlayQueueStore.getState()
    expect(paths(state.queue)).toEqual([
      '/music/a.mp3',
      '/music/dup.mp3',
      '/music/dup.mp3',
      '/music/b.mp3',
    ])
    expect(paths(state.originalQueue)).toEqual(paths(state.queue))
    expect(state.currentIndex).toBe(1)
  })

  it('快照恢复时 Song 引用已重建且缺失 queueIds：按稳定指纹对齐洗牌重复项身份', () => {
    const a = aSong()
    const b = bSong()
    const originalOrder = [a, dupSong(), dupSong(), b]
    const queueOrder = [dupSong(), b, a, dupSong()]
    const cloneSongs = (list: Song[]) => JSON.parse(JSON.stringify(list)) as Song[]

    usePlayQueueStore.getState().restoreQueueSnapshot({
      queue: cloneSongs(queueOrder),
      originalQueue: cloneSongs(originalOrder),
      currentIndex: 1,
      queueSource: 'local',
      queueSourceKey: null,
      lastSongPath: '/music/b.mp3',
    })

    let state = usePlayQueueStore.getState()
    expect(new Set(state.queueIds).size).toBe(state.queue.length)
    expect(new Set(state.originalQueueIds).size).toBe(state.originalQueue.length)
    expect([...state.queueIds].sort()).toEqual([...state.originalQueueIds].sort())
    const dupIds = state.queueIds.filter((_, i) => state.queue[i].path === '/music/dup.mp3')
    expect(dupIds).toHaveLength(2)
    expect(dupIds.every((id) => state.originalQueueIds.includes(id))).toBe(true)

    // 删除队列第一个重复项：只应删掉 originalQueue 中对应 id 的一个重复项
    usePlayQueueStore.getState().removeFromQueue(0)
    state = usePlayQueueStore.getState()
    expect(countPath(state.queue, '/music/dup.mp3')).toBe(1)
    expect(countPath(state.originalQueue, '/music/dup.mp3')).toBe(1)
    expect(paths(state.queue)).toEqual(['/music/b.mp3', '/music/a.mp3', '/music/dup.mp3'])
    expect(paths(state.originalQueue)).toEqual(['/music/a.mp3', '/music/dup.mp3', '/music/b.mp3'])
    expect(state.queueIds).toHaveLength(3)
    expect(state.originalQueueIds).toHaveLength(3)
    expect(new Set(state.queueIds)).toEqual(new Set(state.originalQueueIds))
  })

  it('极端不一致队列（队列重复项更多、原始队列含孤条目）仍生成唯一且不冲突的 id', () => {
    const cloneSongs = (list: Song[]) => JSON.parse(JSON.stringify(list)) as Song[]
    usePlayQueueStore.getState().restoreQueueSnapshot({
      queue: cloneSongs([dupSong(), dupSong(), dupSong(), aSong()]),
      originalQueue: cloneSongs([dupSong(), bSong()]),
      currentIndex: 0,
      queueSource: 'local',
      queueSourceKey: null,
      lastSongPath: null,
    })
    const state = usePlayQueueStore.getState()
    expect(state.queueIds.every((id) => id.length > 0)).toBe(true)
    expect(new Set(state.queueIds).size).toBe(4)
    expect(new Set(state.originalQueueIds).size).toBe(2)
    // 仅有一个重复项能与原始队列里的同指纹条目共享 id；孤条目与多余重复项各自独立
    expect(state.queueIds.filter((id) => state.originalQueueIds.includes(id))).toHaveLength(1)
  })

  it('weightedShuffleQueue / unshuffle 保留重复条目 id 并回到正确原始索引', () => {
    const a = aSong()
    const b = bSong()
    usePlayQueueStore.getState().setQueue([a, dupSong(), dupSong(), b], 2)
    const originalIds = [...usePlayQueueStore.getState().queueIds]
    expect(new Set(originalIds).size).toBe(4)

    usePlayQueueStore.getState().weightedShuffleQueue()
    let state = usePlayQueueStore.getState()
    expect(state.queue[0].path).toBe('/music/dup.mp3')
    expect(countPath(state.queue, '/music/dup.mp3')).toBe(2)
    expect(new Set(state.queueIds).size).toBe(4)
    expect([...state.queueIds].sort()).toEqual([...originalIds].sort())

    usePlayQueueStore.getState().unshuffleQueue()
    state = usePlayQueueStore.getState()
    expect(paths(state.queue)).toEqual([
      '/music/a.mp3',
      '/music/dup.mp3',
      '/music/dup.mp3',
      '/music/b.mp3',
    ])
    expect(state.queueIds).toEqual(originalIds)
    expect(state.currentIndex).toBe(2)
  })

  it('随机队列中删除重复项后退出随机：按条目 id 更新 originalQueue，当前索引映射正确', () => {
    const a = aSong()
    const b = bSong()
    usePlayQueueStore.getState().setQueue([a, dupSong(), dupSong(), dupSong(), b], 2)
    const originalIds = [...usePlayQueueStore.getState().queueIds]
    usePlayQueueStore.getState().shuffleQueue()

    let state = usePlayQueueStore.getState()
    const currentId = state.queueIds[state.currentIndex]
    const removeIndex = state.queue.findIndex(
      (song, i) => i !== state.currentIndex && song.path === '/music/dup.mp3'
    )
    expect(removeIndex).toBeGreaterThanOrEqual(0)
    const removedId = state.queueIds[removeIndex]

    usePlayQueueStore.getState().removeFromQueue(removeIndex)
    state = usePlayQueueStore.getState()
    const expectedOriginalIds = originalIds.filter((id) => id !== removedId)
    expect(state.queueIds).not.toContain(removedId)
    expect(state.originalQueueIds).toEqual(expectedOriginalIds)
    expect(new Set(state.queueIds)).toEqual(new Set(expectedOriginalIds))

    usePlayQueueStore.getState().unshuffleQueue()
    state = usePlayQueueStore.getState()
    expect(state.queueIds).toEqual(expectedOriginalIds)
    expect(state.originalQueueIds).toEqual(expectedOriginalIds)
    expect(state.currentIndex).toBe(expectedOriginalIds.indexOf(currentId))
    expect(state.queue[state.currentIndex].path).toBe('/music/dup.mp3')
    expect(countPath(state.queue, '/music/dup.mp3')).toBe(2)
  })

  it('删除当前重复项：切到新索引并保持剩余条目 id 对应', () => {
    const a = aSong()
    const b = bSong()
    usePlayQueueStore.getState().setQueue([a, dupSong(), dupSong(), b], 1)
    const originalIds = [...usePlayQueueStore.getState().queueIds]
    const removedId = originalIds[1]

    usePlayQueueStore.getState().removeFromQueue(1)
    const state = usePlayQueueStore.getState()
    expect(state.currentIndex).toBe(1)
    expect(state.queue[1].path).toBe('/music/dup.mp3')
    expect(state.queueIds).toEqual(originalIds.filter((id) => id !== removedId))
    expect(state.originalQueueIds).toEqual(state.queueIds)
  })
})
