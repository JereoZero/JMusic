import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { shuffle } from 'es-toolkit'
import type { Song, PlayMode } from '../types'
import { APP_CONFIG } from '../config'
import { getHotPlayWeight, weightedShuffle } from '../utils/hotShuffle'

export type QueueSource = 'liked' | 'local' | 'history' | 'hidden' | 'album' | 'artist' | 'playlist'

interface PlayerSettings {
  volume: number
  playMode: PlayMode
}

interface PlayerSettingsStore {
  settings: PlayerSettings
  setVolume: (volume: number) => void
  setPlayMode: (mode: PlayMode) => void
}

export const usePlayerSettingsStore = create<PlayerSettingsStore>()(
  persist(
    (set) => ({
      settings: {
        volume: APP_CONFIG.player.defaultVolume,
        playMode: 'list',
      },
      setVolume: (volume) =>
        set((state) => ({
          settings: { ...state.settings, volume },
        })),
      setPlayMode: (playMode) =>
        set((state) => ({
          settings: { ...state.settings, playMode },
        })),
    }),
    {
      name: 'player-settings',
    }
  )
)

interface PlayQueueState {
  queue: Song[]
  currentIndex: number
  originalQueue: Song[]
  queueSource: QueueSource
  /** 队列来源的具体上下文键（playlistId / albumKey / artistKey），其它来源为 null */
  queueSourceKey: string | null
  lastSongPath: string | null
}

export interface QueueSnapshot {
  queue: Song[]
  currentIndex: number
  originalQueue: Song[]
  queueSource: QueueSource
  queueSourceKey: string | null
  lastSongPath: string | null
}

interface PlayQueueStore extends PlayQueueState {
  setQueue: (
    songs: Song[],
    startIndex?: number,
    source?: QueueSource,
    sourceKey?: string | null
  ) => void
  addToQueue: (song: Song) => void
  addBatchToQueue: (songs: Song[]) => void
  addToQueueNext: (song: Song) => void
  addBatchToQueueNext: (songs: Song[]) => void
  removeFromQueue: (index: number) => void
  clearQueue: () => void
  /** 清空当前播放位置之后的歌曲（当前及之前保留） */
  clearUpcoming: () => void
  /** 只保留当前播放的歌曲 */
  keepCurrentOnly: () => void
  getQueueSnapshot: () => QueueSnapshot
  restoreQueueSnapshot: (snapshot: QueueSnapshot) => void
  moveInQueue: (fromIndex: number, toIndex: number) => void

  getCurrentSong: () => Song | null
  getNextSong: (mode: PlayMode) => Song | null
  getPrevSong: (mode: PlayMode) => Song | null
  moveToNext: (mode: PlayMode) => Song | null
  moveToPrev: (mode: PlayMode) => Song | null

  shuffleQueue: () => void
  /** 随机热播：按播放次数权重重新排列队列（当前歌曲保持在第一位） */
  weightedShuffleQueue: () => void
  unshuffleQueue: () => void
  /** 随机播放开关：开启切到 shuffle，关闭回到 list（mini 模式的随机按钮用） */
  toggleShuffle: () => void
  // 合并档位：list → loop → shuffle → hot → list 循环切换
  cyclePlayMode: () => PlayMode
  /** 直接切到指定播放模式，并同步随机队列的重排 / 还原 */
  applyPlayMode: (mode: PlayMode) => PlayMode

  setLastSongPath: (path: string | null) => void
  setCurrentIndex: (index: number) => void
  /** 仅更新来源（复用已有队列时使用，避免为了改来源而重建队列） */
  setQueueSource: (source: QueueSource, sourceKey?: string | null) => void
}

function shuffleTracksKeepCurrent<T extends { path: string }>(
  tracks: T[],
  currentIndex: number
): T[] {
  if (tracks.length === 0) return tracks
  // 边界保护：currentIndex 越界时直接打乱全部
  if (currentIndex < 0 || currentIndex >= tracks.length) {
    return shuffle(tracks)
  }
  const current = tracks[currentIndex]
  const rest = tracks.filter((_, i) => i !== currentIndex)
  return [current, ...shuffle(rest)]
}

// libraryStore 在模块初始化完成后注册播放次数读取器：
// 避免 playQueueStore ↔ playerStore ↔ coverStore ↔ libraryStore 的静态循环导入。
type PlayCountsProvider = () => Map<string, number>
let playCountsProvider: PlayCountsProvider | null = null
const EMPTY_PLAY_COUNTS = new Map<string, number>()

export function setHotPlayCountsProvider(provider: PlayCountsProvider | null) {
  playCountsProvider = provider
}

/** 随机热播的权重：读取 libraryStore.playCounts（path → 播放次数），缺失按 0 次计 */
export function getSongHotWeight(song: { path: string }): number {
  const playCounts = playCountsProvider ? playCountsProvider() : EMPTY_PLAY_COUNTS
  const playCount = playCounts.get(song.path) ?? 0
  return getHotPlayWeight(playCount)
}

/** 加权随机排序并保持当前歌曲在第一位（随机热播的队列排序） */
export function weightedShuffleTracksKeepCurrent<T extends { path: string }>(
  tracks: T[],
  currentIndex: number,
  weightOf: (track: T) => number = getSongHotWeight
): T[] {
  if (tracks.length === 0) return tracks
  if (currentIndex < 0 || currentIndex >= tracks.length) {
    return weightedShuffle(tracks, weightOf)
  }
  const current = tracks[currentIndex]
  const rest = tracks.filter((_, i) => i !== currentIndex)
  return [current, ...weightedShuffle(rest, weightOf)]
}

/**
 * 两组歌曲是否为**同一批**（忽略顺序，按 path 做多重集合比较，重复歌曲也计入数量）。
 *
 * 用于「在同一列表内切歌不重置队列」：列表渲染顺序可能与队列顺序不同
 * （shuffle 之后队列是洗牌态），所以必须按集合比较而不是逐位比较。
 */
export function isSameTrackSet(a: Song[], b: Song[]): boolean {
  if (a.length !== b.length) return false
  if (a.length === 0) return true
  const counts = new Map<string, number>()
  for (const song of a) {
    counts.set(song.path, (counts.get(song.path) ?? 0) + 1)
  }
  for (const song of b) {
    const left = counts.get(song.path) ?? 0
    if (left <= 0) return false
    if (left === 1) counts.delete(song.path)
    else counts.set(song.path, left - 1)
  }
  return counts.size === 0
}

/** 两组歌曲路径是否逐位完全一致（用于判断顺序模式下列表顺序是否变化） */
export function isSameTrackOrder(a: Song[], b: Song[]): boolean {
  if (a.length !== b.length) return false
  return a.every((song, index) => song.path === b[index].path)
}

export const usePlayQueueStore = create<PlayQueueStore>()(
  persist(
    (set, get) => ({
      queue: [],
      currentIndex: -1,
      originalQueue: [],
      queueSource: 'local',
      queueSourceKey: null,
      lastSongPath: null,

      setQueue: (songs, startIndex = 0, source = 'local', sourceKey = null) => {
        const { settings } = usePlayerSettingsStore.getState()
        const isRandomMode = settings.playMode === 'shuffle' || settings.playMode === 'hot'
        if (isRandomMode && songs.length > 1) {
          const shuffled =
            settings.playMode === 'hot'
              ? weightedShuffleTracksKeepCurrent(songs, startIndex)
              : shuffleTracksKeepCurrent(songs, startIndex)
          set({
            queue: shuffled,
            originalQueue: songs,
            currentIndex: 0,
            queueSource: source,
            queueSourceKey: sourceKey,
          })
        } else {
          set({
            queue: songs,
            originalQueue: songs,
            currentIndex: startIndex,
            queueSource: source,
            queueSourceKey: sourceKey,
          })
        }
      },

      addToQueue: (song) => {
        set((state) => ({
          queue: [...state.queue, song],
          originalQueue: [...state.originalQueue, song],
        }))
      },

      addBatchToQueue: (songs) => {
        if (songs.length === 0) return
        set((state) => ({
          queue: [...state.queue, ...songs],
          originalQueue: [...state.originalQueue, ...songs],
        }))
      },

      addToQueueNext: (song) => {
        set((state) => {
          // 空队列或未播放时，queue 和 originalQueue 都追加到尾部，保持一致
          if (state.currentIndex < 0) {
            return {
              queue: [...state.queue, song],
              originalQueue: [...state.originalQueue, song],
            }
          }

          const newQueue = [...state.queue]
          const insertIndex = state.currentIndex + 1
          newQueue.splice(insertIndex, 0, song)

          const newOriginalQueue = [...state.originalQueue]
          const currentSong = state.queue[state.currentIndex]
          const origCurrentIndex = currentSong
            ? newOriginalQueue.findIndex((s) => s.path === currentSong.path)
            : -1
          // 当前歌曲不在 originalQueue 中（异常状态）时追加到尾部，
          // 不能把新歌插到队列最前面（原实现 splice(0, 0, song) 的 -1+1=0）
          const insertPos = origCurrentIndex >= 0 ? origCurrentIndex + 1 : newOriginalQueue.length
          newOriginalQueue.splice(insertPos, 0, song)

          return {
            queue: newQueue,
            originalQueue: newOriginalQueue,
          }
        })
      },

      addBatchToQueueNext: (songs) => {
        if (songs.length === 0) return
        set((state) => {
          if (state.currentIndex < 0) {
            return {
              queue: [...state.queue, ...songs],
              originalQueue: [...state.originalQueue, ...songs],
            }
          }
          const newQueue = [...state.queue]
          newQueue.splice(state.currentIndex + 1, 0, ...songs)
          const newOriginalQueue = [...state.originalQueue]
          const currentSong = state.queue[state.currentIndex]
          const origCurrentIndex = currentSong
            ? newOriginalQueue.findIndex((s) => s.path === currentSong.path)
            : -1
          const insertPos = origCurrentIndex >= 0 ? origCurrentIndex + 1 : newOriginalQueue.length
          newOriginalQueue.splice(insertPos, 0, ...songs)
          return { queue: newQueue, originalQueue: newOriginalQueue }
        })
      },

      removeFromQueue: (index) => {
        set((state) => {
          if (index < 0 || index >= state.queue.length) return state

          const removedPath = state.queue[index].path
          const newQueue = state.queue.filter((_, i) => i !== index)
          const origIndex = state.originalQueue.findIndex((s) => s.path === removedPath)
          const newOriginalQueue = [...state.originalQueue]
          if (origIndex >= 0) newOriginalQueue.splice(origIndex, 1)
          let newIndex = state.currentIndex

          if (index < state.currentIndex) {
            newIndex = state.currentIndex - 1
          } else if (index === state.currentIndex) {
            newIndex = Math.min(state.currentIndex, newQueue.length - 1)
            // 删除当前播放歌曲时联动 playerStore，避免 UI 残留被删除歌曲
            // 动态 import 避免循环依赖（playQueueStore ↔ playerStore）
            void import('./playerStore').then(({ usePlayerStore }) => {
              const playerState = usePlayerStore.getState()
              if (newQueue.length === 0) {
                // C2 修复：队列空时必须停止后端，否则音频继续播放但 UI 显示无歌
                void playerState.stop()
                usePlayerStore.setState({ currentSong: null, duration: 0 })
              } else {
                const newSong = newQueue[newIndex]
                if (playerState.isPlaying) {
                  // 播放中：切到新位置的歌并继续播放
                  void playerState.playSongAtIndex(newIndex)
                } else {
                  // C1 修复：暂停态下也必须停止后端并重置 backendLoaded，
                  // 否则下次 togglePlay 会走 resume 分支恢复已删除歌曲
                  void playerState.stop()
                  usePlayerStore.setState({ currentSong: newSong, duration: newSong.duration })
                }
              }
            })
          }

          const nextCurrentSong =
            newIndex >= 0 && newIndex < newQueue.length ? newQueue[newIndex] : null
          return {
            queue: newQueue,
            originalQueue: newOriginalQueue,
            currentIndex: newIndex,
            // 删除当前曲（尤其是暂停态）时同步 lastSongPath，避免退出后恢复已删除歌曲
            lastSongPath:
              index === state.currentIndex ? (nextCurrentSong?.path ?? null) : state.lastSongPath,
          }
        })
      },

      clearQueue: () => {
        set({
          queue: [],
          originalQueue: [],
          currentIndex: -1,
          lastSongPath: null,
          queueSource: 'local',
          queueSourceKey: null,
        })
        // 与 removeFromQueue 删除最后一首保持一致：队列清空后同步停止播放并清空
        // 当前歌曲。否则会出现「队列为空但音乐还在响」、且下一首/上一首全部失效
        // 的状态分裂。动态 import 避免与 playerStore 循环依赖。
        void import('./playerStore').then(({ usePlayerStore }) => {
          if (!usePlayerStore.getState().currentSong) return
          void usePlayerStore.getState().stop()
          usePlayerStore.setState({ currentSong: null, duration: 0 })
        })
      },

      clearUpcoming: () => {
        set((state) => {
          if (state.currentIndex < 0 || state.currentIndex >= state.queue.length - 1) return state
          const keptQueue = state.queue.slice(0, state.currentIndex + 1)
          const keptPathSet = new Set(keptQueue.map((s) => s.path))
          const removedPathSet = new Set(
            state.queue.slice(state.currentIndex + 1).map((s) => s.path)
          )
          const keptOriginalQueue = state.originalQueue.filter(
            (s) => !removedPathSet.has(s.path) || keptPathSet.has(s.path)
          )
          return { queue: keptQueue, originalQueue: keptOriginalQueue }
        })
      },

      keepCurrentOnly: () => {
        set((state) => {
          if (state.currentIndex < 0 || state.currentIndex >= state.queue.length) return state
          const current = state.queue[state.currentIndex]
          return {
            queue: [current],
            originalQueue: [current],
            currentIndex: 0,
          }
        })
      },

      getQueueSnapshot: () => {
        const state = get()
        return {
          queue: [...state.queue],
          currentIndex: state.currentIndex,
          originalQueue: [...state.originalQueue],
          queueSource: state.queueSource,
          queueSourceKey: state.queueSourceKey,
          lastSongPath: state.lastSongPath,
        }
      },

      restoreQueueSnapshot: (snapshot) => {
        set({
          queue: [...snapshot.queue],
          currentIndex: snapshot.currentIndex,
          originalQueue: [...snapshot.originalQueue],
          queueSource: snapshot.queueSource,
          queueSourceKey: snapshot.queueSourceKey,
          lastSongPath: snapshot.lastSongPath,
        })
      },

      moveInQueue: (fromIndex, toIndex) => {
        set((state) => {
          // fromIndex === toIndex 时无需移动，提前返回避免 originalQueue 计算错乱
          if (
            fromIndex < 0 ||
            fromIndex >= state.queue.length ||
            toIndex < 0 ||
            toIndex >= state.queue.length ||
            fromIndex === toIndex
          ) {
            return state
          }

          const newQueue = [...state.queue]
          const [removed] = newQueue.splice(fromIndex, 1)
          newQueue.splice(toIndex, 0, removed)

          const movedSong = state.queue[fromIndex]
          const origFromIndex = state.originalQueue.findIndex((s) => s.path === movedSong.path)
          const newOriginalQueue = [...state.originalQueue]
          if (origFromIndex >= 0) {
            const [origRemoved] = newOriginalQueue.splice(origFromIndex, 1)
            const targetSong = state.queue[toIndex]
            const origToIndex = targetSong
              ? newOriginalQueue.findIndex((s) => s.path === targetSong.path)
              : -1
            // fromIndex < toIndex 时，目标歌曲在 newOriginalQueue 中已左移，
            // 移动歌曲应插入到目标歌曲之后（origToIndex + 1）以保持与 queue 一致的相对顺序
            const insertPos =
              origToIndex >= 0
                ? fromIndex < toIndex
                  ? origToIndex + 1
                  : origToIndex
                : newOriginalQueue.length
            newOriginalQueue.splice(insertPos, 0, origRemoved)
          }

          let newIndex = state.currentIndex
          if (fromIndex === state.currentIndex) {
            newIndex = toIndex
          } else if (fromIndex < state.currentIndex && toIndex >= state.currentIndex) {
            newIndex = state.currentIndex - 1
          } else if (fromIndex > state.currentIndex && toIndex <= state.currentIndex) {
            newIndex = state.currentIndex + 1
          }

          return {
            queue: newQueue,
            originalQueue: newOriginalQueue,
            currentIndex: newIndex,
          }
        })
      },

      getCurrentSong: () => {
        const { queue, currentIndex } = get()
        if (currentIndex >= 0 && currentIndex < queue.length) {
          return queue[currentIndex]
        }
        return null
      },

      getNextSong: (mode) => {
        const { queue, currentIndex } = get()
        if (queue.length === 0) return null

        if (mode === 'loop') {
          return queue[currentIndex] || null
        }

        const nextIndex = (currentIndex + 1) % queue.length
        return queue[nextIndex]
      },

      getPrevSong: (mode) => {
        const { queue, currentIndex } = get()
        if (queue.length === 0) return null

        if (mode === 'loop') {
          return queue[currentIndex] || null
        }

        const prevIndex = (currentIndex - 1 + queue.length) % queue.length
        return queue[prevIndex]
      },

      moveToNext: (mode) => {
        const { queue, currentIndex } = get()
        if (queue.length === 0) return null

        let newIndex: number

        if (mode === 'loop') {
          newIndex = currentIndex
        } else if (currentIndex < 0) {
          // 尚无当前歌曲（currentIndex=-1）：从第一首开始，不能停留在 -1
          newIndex = 0
        } else {
          newIndex = (currentIndex + 1) % queue.length
        }

        const song = queue[newIndex]
        set({ currentIndex: newIndex, lastSongPath: song?.path || null })
        return song ?? null
      },

      moveToPrev: (mode) => {
        const { queue, currentIndex } = get()
        if (queue.length === 0) return null

        let newIndex: number

        if (mode === 'loop') {
          newIndex = currentIndex
        } else if (currentIndex < 0) {
          // 尚无当前歌曲：回退应落到最后一首；原实现 (-1 - 1 + len) % len
          // 会得到倒数第二首（长度为 1 时甚至仍是 0），语义错误
          newIndex = queue.length - 1
        } else {
          newIndex = (currentIndex - 1 + queue.length) % queue.length
        }

        const song = queue[newIndex]
        set({ currentIndex: newIndex, lastSongPath: song?.path || null })
        return song ?? null
      },

      shuffleQueue: () => {
        set((state) => {
          if (state.queue.length <= 1) return state

          const shuffled = shuffleTracksKeepCurrent(state.queue, state.currentIndex)

          return {
            queue: shuffled,
            // currentIndex < 0（未播放）时保持 -1，避免 shuffle 后错误选中第一首
            currentIndex: state.currentIndex < 0 ? -1 : 0,
          }
        })
      },

      weightedShuffleQueue: () => {
        set((state) => {
          if (state.queue.length <= 1) return state

          const shuffled = weightedShuffleTracksKeepCurrent(state.queue, state.currentIndex)

          return {
            queue: shuffled,
            currentIndex: state.currentIndex < 0 ? -1 : 0,
          }
        })
      },

      unshuffleQueue: () => {
        set((state) => {
          if (state.originalQueue.length === 0) return state

          // 尚未开始播放（currentIndex=-1）：恢复顺序后仍保持「无当前歌曲」，
          // 原实现会把 currentIndex 置成 0，凭空选中第一首
          if (state.currentIndex < 0) {
            return { queue: [...state.originalQueue], currentIndex: -1 }
          }

          const currentSong = state.queue[state.currentIndex]
          const newIndex = state.originalQueue.findIndex((s) => s.path === currentSong?.path)

          return {
            queue: [...state.originalQueue],
            currentIndex: newIndex >= 0 ? newIndex : 0,
          }
        })
      },

      toggleShuffle: () => {
        const { settings, setPlayMode } = usePlayerSettingsStore.getState()
        if (settings.playMode === 'shuffle' || settings.playMode === 'hot') {
          get().unshuffleQueue()
          setPlayMode('list')
        } else {
          get().shuffleQueue()
          setPlayMode('shuffle')
        }
      },

      applyPlayMode: (mode) => {
        const { settings } = usePlayerSettingsStore.getState()
        const previousMode = settings.playMode
        if (previousMode === mode) return mode

        if (mode === 'shuffle') {
          get().shuffleQueue()
        } else if (mode === 'hot') {
          get().weightedShuffleQueue()
        } else if (previousMode === 'shuffle' || previousMode === 'hot') {
          // 离开随机 / 随机热播：恢复原始队列顺序
          get().unshuffleQueue()
        }
        usePlayerSettingsStore.getState().setPlayMode(mode)
        return mode
      },

      cyclePlayMode: () => {
        const { settings } = usePlayerSettingsStore.getState()
        const mode = settings.playMode
        // list → loop → shuffle → hot → list
        const modeOrder: PlayMode[] = ['list', 'loop', 'shuffle', 'hot']
        const currentOrderIndex = modeOrder.indexOf(mode)
        const nextMode = modeOrder[(currentOrderIndex + 1) % modeOrder.length]
        return get().applyPlayMode(nextMode)
      },

      setLastSongPath: (path) => {
        set({ lastSongPath: path })
      },

      setCurrentIndex: (index) => {
        set({ currentIndex: index })
      },

      setQueueSource: (source, sourceKey = null) => {
        set({ queueSource: source, queueSourceKey: sourceKey })
      },
    }),
    {
      name: 'play-queue',
      partialize: (state) => ({
        lastSongPath: state.lastSongPath,
        queueSource: state.queueSource,
        queueSourceKey: state.queueSourceKey,
        queue: state.queue,
        originalQueue: state.originalQueue,
        currentIndex: state.currentIndex,
      }),
    }
  )
)
