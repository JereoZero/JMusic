import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../../types'

const SESSION_KEY = 'play-queue-session'
const STRUCTURE_KEY = 'play-queue-structure'
const LEGACY_KEY = 'play-queue'

const createSong = (overrides: Partial<Song> & Pick<Song, 'path'>): Song => ({
  id: overrides.id ?? overrides.path,
  title: overrides.title ?? 'Song',
  artist: overrides.artist ?? 'Artist',
  album: overrides.album ?? 'Album',
  duration: 180,
  created_at: '2024-01-01T00:00:00.000Z',
  ...overrides,
})

function makeSongs(count: number): Song[] {
  return Array.from({ length: count }, (_, index) =>
    createSong({
      id: String(index + 1),
      title: `Song ${index + 1}`,
      path: `/music/${index + 1}.mp3`,
    })
  )
}

async function loadFreshStore() {
  vi.resetModules()
  return import('../playQueueStore')
}

describe('playQueue persistence split', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('切歌只写轻量会话快照，不重写结构快照', async () => {
    const { usePlayQueueStore } = await loadFreshStore()
    const songs = makeSongs(3)
    usePlayQueueStore.getState().setQueue(songs, 0, 'local')
    usePlayQueueStore.getState().setLastSongPath(songs[0].path)

    const structureBefore = localStorage.getItem(STRUCTURE_KEY)
    expect(structureBefore).toBeTruthy()
    expect(JSON.parse(structureBefore || '{}').version).toBe(2)

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')
    usePlayQueueStore.getState().moveToNext('list')

    expect(setItemSpy.mock.calls.map(([key]) => key)).toEqual([SESSION_KEY])
    expect(localStorage.getItem(STRUCTURE_KEY)).toBe(structureBefore)
    const session = JSON.parse(localStorage.getItem(SESSION_KEY) || '{}')
    expect(session.currentIndex).toBe(1)
    expect(session.lastSongPath).toBe('/music/2.mp3')
    expect(session.lastSong).toMatchObject({ id: '2', path: '/music/2.mp3' })

    // 点播同一列表内的另一首：setQueueSource（值未变，不写）→ setCurrentIndex → setLastSongPath
    setItemSpy.mockClear()
    usePlayQueueStore.getState().setQueueSource('local', null)
    expect(setItemSpy).not.toHaveBeenCalled()
    usePlayQueueStore.getState().setCurrentIndex(2)
    usePlayQueueStore.getState().setLastSongPath('/music/3.mp3')
    expect(setItemSpy.mock.calls.map(([key]) => key)).toEqual([SESSION_KEY, SESSION_KEY])
    expect(localStorage.getItem(STRUCTURE_KEY)).toBe(structureBefore)
  })

  it('结构编辑写紧凑快照，重新加载后保留重复条目、id、随机顺序与原序', async () => {
    const { usePlayQueueStore } = await loadFreshStore()
    const a = createSong({ id: 'a', title: 'A', path: '/music/a.mp3' })
    const b = createSong({ id: 'b', title: 'B', path: '/music/b.mp3' })
    const dup = createSong({ id: 'dup', title: 'Dup', path: '/music/dup.mp3' })
    usePlayQueueStore.getState().setQueue([a, b, dup, dup], 0, 'playlist', 'p1')
    usePlayQueueStore.getState().setLastSongPath(b.path)
    usePlayQueueStore.getState().shuffleQueue()
    usePlayQueueStore.getState().moveInQueue(0, 2)
    usePlayQueueStore.getState().setQueueSource('playlist', 'p1')
    usePlayQueueStore.getState().setLastSongPath(usePlayQueueStore.getState().queue[2].path)

    const before = usePlayQueueStore.getState()
    const savedQueuePaths = before.queue.map((song) => song.path)
    const savedQueueIds = [...before.queueIds]
    const savedOriginalPaths = before.originalQueue.map((song) => song.path)
    const savedOriginalIds = [...before.originalQueueIds]
    const savedSourceKey = before.queueSourceKey
    const savedLastSongPath = before.lastSongPath
    const session = JSON.parse(localStorage.getItem(SESSION_KEY) || '{}')
    const structureRaw = localStorage.getItem(STRUCTURE_KEY) || ''
    const structure = JSON.parse(structureRaw)
    expect(structure.version).toBe(2)
    expect(structure.songs).toHaveLength(3)
    expect(structure.queue).toHaveLength(4)
    expect(structure.original).toHaveLength(4)
    expect(
      structure.queue.map(([, songIndex]: [string, number]) => structure.songs[songIndex][0])
    ).toEqual(savedQueuePaths)
    expect(structure.queue.map(([id]: [string, number]) => id)).toEqual(savedQueueIds)
    expect(structureRaw).not.toContain('created_at')
    expect(session.lastSongPath).toBe(savedLastSongPath)
    expect(session.lastSongPath).toBe(savedQueuePaths[2])
    expect(session.queueSourceKey).toBe(savedSourceKey)

    const fresh = await loadFreshStore()
    expect(fresh.usePlayQueueStore.getState().queue).toHaveLength(0)
    expect(fresh.getPlayQueueStartupLastSong()).toMatchObject({
      path: savedLastSongPath,
      title: before.queue[2].title,
    })
    expect(fresh.ensurePlayQueueHydrated()).toBe(true)

    const hydrated = fresh.usePlayQueueStore.getState()
    expect(hydrated.queue.map((song) => song.path)).toEqual(savedQueuePaths)
    expect(hydrated.queueIds).toEqual(savedQueueIds)
    expect(hydrated.originalQueue.map((song) => song.path)).toEqual(savedOriginalPaths)
    expect(hydrated.originalQueueIds).toEqual(savedOriginalIds)
    expect(hydrated.currentIndex).toBe(2)
    expect(hydrated.lastSongPath).toBe(savedLastSongPath)
    expect(hydrated.queueSource).toBe('playlist')
    expect(hydrated.queueSourceKey).toBe(savedSourceKey)
    expect(new Set(hydrated.queueIds).size).toBe(4)
  })

  it('清空队列后删除结构快照，重启恢复为空队列', async () => {
    const { usePlayQueueStore } = await loadFreshStore()
    usePlayQueueStore.getState().setQueue(makeSongs(2), 0, 'local')
    expect(localStorage.getItem(STRUCTURE_KEY)).toBeTruthy()
    usePlayQueueStore.getState().clearQueue()
    expect(localStorage.getItem(STRUCTURE_KEY)).toBeNull()
    expect(JSON.parse(localStorage.getItem(SESSION_KEY) || '{}').lastSong).toBeNull()

    const fresh = await loadFreshStore()
    expect(fresh.getPlayQueueStartupLastSong()).toBeNull()
    expect(fresh.ensurePlayQueueHydrated()).toBe(false)
    const state = fresh.usePlayQueueStore.getState()
    expect(state.queue).toEqual([])
    expect(state.currentIndex).toBe(-1)
  })

  it('一次性迁移旧版 play-queue 整包快照到新会话 key 与紧凑结构 key', async () => {
    const a = createSong({ id: 'a', title: 'A', path: '/music/a.mp3' })
    const b = createSong({ id: 'b', title: 'B', path: '/music/b.mp3' })
    const oldQueue = [a, b, a]
    const oldOriginal = [b, a, a]
    localStorage.setItem(
      LEGACY_KEY,
      JSON.stringify({
        state: {
          queue: oldQueue,
          originalQueue: oldOriginal,
          currentIndex: 1,
          lastSongPath: b.path,
          queueSource: 'album',
          queueSourceKey: 'Artist|Album',
          queueIds: ['qa', 'qb', 'qa2'],
          originalQueueIds: ['qb', 'qa', 'qa2'],
        },
        version: 0,
      })
    )

    const fresh = await loadFreshStore()
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull()
    expect(localStorage.getItem(STRUCTURE_KEY)).toBeTruthy()
    expect(localStorage.getItem(STRUCTURE_KEY)).not.toContain('created_at')
    expect(fresh.getPlayQueueStartupLastSong()).toMatchObject({
      path: b.path,
      title: b.title,
      created_at: '2024-01-01T00:00:00.000Z',
    })
    expect(fresh.ensurePlayQueueHydrated()).toBe(true)

    const state = fresh.usePlayQueueStore.getState()
    expect(state.queue.map((song) => song.path)).toEqual([a.path, b.path, a.path])
    expect(state.queueIds).toEqual(['qa', 'qb', 'qa2'])
    expect(state.originalQueue.map((song) => song.path)).toEqual([b.path, a.path, a.path])
    expect(state.originalQueueIds).toEqual(['qb', 'qa', 'qa2'])
    expect(state.currentIndex).toBe(1)
    expect(state.lastSongPath).toBe(b.path)
    expect(state.queueSource).toBe('album')
    expect(state.queueSourceKey).toBe('Artist|Album')
  })
})
