import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Song, PlayMode } from '../types'
import { APP_CONFIG } from '../config'
import { getHotPlayWeight } from '../utils/hotShuffle'
import {
  shuffleTracksKeepCurrent,
  weightedShuffleTracksKeepCurrent as weightedShuffleTracksKeepCurrentPure,
  getNextSongInQueue,
  getPrevSongInQueue,
  resolveNextQueueIndex,
  resolvePrevQueueIndex,
  getNextPlayMode,
} from '../utils/playQueue'

export { isSameTrackSet, isSameTrackOrder, shuffleTracksKeepCurrent } from '../utils/playQueue'
import { useOperationLogStore } from './operationLogStore'
import {
  loadInitialPlayQueueSession,
  loadPersistedPlayQueueStructure,
  writePersistedPlayQueueSession,
  writePersistedPlayQueueStructure,
  type PlayQueueSessionPayload,
} from './playQueuePersistence'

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
  /** 队列条目唯一 id（与 queue 一一对应）；同 path 的重复条目互不相同，内部使用 */
  queueIds: string[]
  /** 原始队列条目唯一 id（与 originalQueue 一一对应）；内部使用 */
  originalQueueIds: string[]
}

export interface QueueSnapshot {
  queue: Song[]
  currentIndex: number
  originalQueue: Song[]
  queueSource: QueueSource
  queueSourceKey: string | null
  lastSongPath: string | null
  queueIds?: string[]
  originalQueueIds?: string[]
}

const logQueue = (
  action: string,
  detail?: string,
  fields?: Record<string, string | number | boolean | undefined>
) => {
  useOperationLogStore.getState().log(action, detail, undefined, { fields })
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

/** 加权随机排序并保持当前歌曲在第一位（随机热播的队列排序；保留默认权重来源以兼容旧调用） */
export function weightedShuffleTracksKeepCurrent<T extends { path: string }>(
  tracks: T[],
  currentIndex: number,
  weightOf: (track: T) => number = getSongHotWeight
): T[] {
  return weightedShuffleTracksKeepCurrentPure(tracks, currentIndex, weightOf)
}

let queueItemCounter = 0

/** 生成队列条目唯一 id（同 path 重复加入的条目也互不相同） */
function genQueueItemId(): string {
  queueItemCounter += 1
  return `q${queueItemCounter}-${Math.random().toString(36).slice(2, 8)}`
}

/** 队列条目的稳定指纹：恢复/重建 Song 引用后仍能认出同一首歌（含同 path 不同元数据的极端场景） */
function queueEntryFingerprint(song: Song): string {
  return [song.path, song.title, song.artist, song.album, song.duration]
    .map((part) => String(part))
    .join('\u0000')
}

/**
 * 对齐 queue / originalQueue 两侧条目 id：
 * - 已有且未重复、且仍指向同一条目的 id 保留（本 store 自身的编辑与持久化恢复保持身份）；
 * - 缺失/越界/重复/指纹不匹配时，按稳定指纹（path + 标题/歌手/专辑/时长）优先配对，
 *   同索引命中优先、其次按指纹找未认领的队列条目；重复项按未认领次数一一配对；
 * - 仍无法配对（异常增删/跨队列孤条目）才生成新 id；
 * - 兼容外部直接 setState（测试、playerStore 恢复/同步）只写 queue/originalQueue、未带 id 的场景，
 *   包括两数组 Song 引用已重建且顺序不同（洗牌后恢复）的重复项。
 */
function reconcileQueueIds(
  queueSongs: Song[],
  queueIds: Array<string | undefined> | null | undefined,
  originalSongs: Song[],
  originalIds: Array<string | undefined> | null | undefined
): { queueIds: string[]; originalIds: string[] } {
  const usedQ = new Set<string>()
  const usedO = new Set<string>()
  const qOut: string[] = []
  const oOut: string[] = new Array<string>(originalSongs.length)

  for (let i = 0; i < queueSongs.length; i++) {
    const existing = queueIds?.[i]
    const id =
      typeof existing === 'string' && existing.length > 0 && !usedQ.has(existing)
        ? existing
        : genQueueItemId()
    usedQ.add(id)
    qOut.push(id)
  }

  const queueFingerprints = queueSongs.map(queueEntryFingerprint)
  const queueIndexById = new Map<string, number>()
  const queueIndicesByFingerprint = new Map<string, number[]>()
  qOut.forEach((id, i) => {
    if (!queueIndexById.has(id)) queueIndexById.set(id, i)
    const fingerprint = queueFingerprints[i]
    const indices = queueIndicesByFingerprint.get(fingerprint)
    if (indices) indices.push(i)
    else queueIndicesByFingerprint.set(fingerprint, [i])
  })
  const claimedQueueIndex = new Set<number>()
  const pendingOriginal: Array<{ index: number; fallbackId?: string }> = []

  // 第一轮：保留 original 侧已有且与队列条目指纹一致的 id（完整持久化快照走这里）
  for (let i = 0; i < originalSongs.length; i++) {
    const existing = originalIds?.[i]
    if (typeof existing !== 'string' || existing.length === 0 || usedO.has(existing)) {
      pendingOriginal.push({ index: i })
      continue
    }
    const qi = queueIndexById.get(existing)
    if (
      qi !== undefined &&
      queueFingerprints[qi] === queueEntryFingerprint(originalSongs[i]) &&
      !claimedQueueIndex.has(qi)
    ) {
      oOut[i] = existing
      usedO.add(existing)
      claimedQueueIndex.add(qi)
      continue
    }
    // 队列无此 id、id 指向的条目指纹不符或重复认领：交给指纹配对；仍未配对时再退回原 id
    pendingOriginal.push({ index: i, fallbackId: existing })
  }

  // 第二轮：缺失/失效 id 按稳定指纹配对未认领队列条目，配对不到才退回孤条目 id 或生成新 id
  for (const { index: i, fallbackId } of pendingOriginal) {
    const fingerprint = queueEntryFingerprint(originalSongs[i])
    let matchedIndex = -1
    if (
      i < queueSongs.length &&
      !claimedQueueIndex.has(i) &&
      queueFingerprints[i] === fingerprint
    ) {
      matchedIndex = i
    } else {
      const candidates = queueIndicesByFingerprint.get(fingerprint)
      if (candidates) {
        matchedIndex = candidates.find((idx) => !claimedQueueIndex.has(idx)) ?? -1
      }
    }
    if (matchedIndex >= 0) {
      const id = qOut[matchedIndex]
      if (!usedO.has(id)) {
        claimedQueueIndex.add(matchedIndex)
        oOut[i] = id
        usedO.add(id)
        continue
      }
    }
    if (fallbackId && !usedO.has(fallbackId)) {
      oOut[i] = fallbackId
      usedO.add(fallbackId)
      continue
    }
    let id = genQueueItemId()
    while (usedQ.has(id) || usedO.has(id)) id = genQueueItemId()
    oOut[i] = id
    usedO.add(id)
  }

  return { queueIds: qOut, originalIds: oOut }
}

/** 单数组对齐 id（用于新建队列等不涉及两侧对应的场景） */
function alignQueueIds(songs: Song[], ids: Array<string | undefined> | null | undefined): string[] {
  const { queueIds } = reconcileQueueIds(songs, ids, songs, ids)
  return queueIds
}

/** 洗牌用的条目：携带歌曲、条目 id 与 path（供纯洗牌/权重函数读取 path） */
interface QueueItem {
  song: Song
  id: string
  path: string
}

function toItems(songs: Song[], ids: string[]): QueueItem[] {
  return songs.map((song, i) => ({ song, id: ids[i], path: song.path }))
}

/** 队列编辑（删除 / 重排 / 清空 / 插入 / 洗牌 / 切模式）监听回调；playerStore 注册以撤销旧 gapless 准备 */
type QueueEditListener = () => void
const queueEditListeners = new Set<QueueEditListener>()

/**
 * 订阅队列编辑变更，返回取消订阅函数。
 * 用回调注册表而非静态 import 反向引用 playerStore，避免 playQueueStore ↔ playerStore 循环依赖。
 */
export function onQueueEdit(listener: QueueEditListener): () => void {
  queueEditListeners.add(listener)
  return () => queueEditListeners.delete(listener)
}

function notifyQueueEdit() {
  queueEditListeners.forEach((listener) => {
    try {
      listener()
    } catch (e) {
      // 监听回调失败不阻断队列操作本身
      console.error('队列变更监听回调失败:', e)
    }
  })
}

/**
 * 队列删除/清空当前曲时联动播放器的桥。
 * playerStore 在模块初始化后注册，playQueueStore 无需动态 import playerStore，
 * 避免删除当前曲到 releaseCurrent/playSongAtIndex 之间出现微任务窗口。
 */
export interface QueuePlayerBridge {
  getIsPlaying: () => boolean
  getCurrentSong: () => Song | null
  playSongAtIndex: (index: number) => void | Promise<void>
  releaseCurrent: (nextSong: Song | null) => void
}

let queuePlayerBridge: QueuePlayerBridge | null = null

export function registerQueuePlayerBridge(bridge: QueuePlayerBridge): () => void {
  queuePlayerBridge = bridge
  return () => {
    if (queuePlayerBridge === bridge) queuePlayerBridge = null
  }
}

const initialQueueSession = loadInitialPlayQueueSession()

export const usePlayQueueStore = create<PlayQueueStore>()((set, get) => ({
  queue: [],
  currentIndex: initialQueueSession.currentIndex,
  originalQueue: [],
  queueSource: initialQueueSession.queueSource,
  queueSourceKey: initialQueueSession.queueSourceKey,
  lastSongPath: initialQueueSession.lastSongPath,
  queueIds: [],
  originalQueueIds: [],

  setQueue: (songs, startIndex = 0, source = 'local', sourceKey = null) => {
    const { settings } = usePlayerSettingsStore.getState()
    const isRandomMode = settings.playMode === 'shuffle' || settings.playMode === 'hot'
    const baseIds = alignQueueIds(songs, null)
    if (isRandomMode && songs.length > 1) {
      const items = toItems(songs, baseIds)
      const shuffledItems =
        settings.playMode === 'hot'
          ? weightedShuffleTracksKeepCurrent(items, startIndex)
          : shuffleTracksKeepCurrent(items, startIndex)
      set({
        queue: shuffledItems.map((it) => it.song),
        originalQueue: songs,
        queueIds: shuffledItems.map((it) => it.id),
        originalQueueIds: baseIds,
        currentIndex: 0,
        queueSource: source,
        queueSourceKey: sourceKey,
      })
    } else {
      set({
        queue: songs,
        originalQueue: songs,
        queueIds: baseIds,
        originalQueueIds: [...baseIds],
        currentIndex: startIndex,
        queueSource: source,
        queueSourceKey: sourceKey,
      })
    }
  },

  addToQueue: (song) => {
    set((state) => {
      const { queueIds, originalIds } = reconcileQueueIds(
        state.queue,
        state.queueIds,
        state.originalQueue,
        state.originalQueueIds
      )
      const id = genQueueItemId()
      return {
        queue: [...state.queue, song],
        originalQueue: [...state.originalQueue, song],
        queueIds: [...queueIds, id],
        originalQueueIds: [...originalIds, id],
      }
    })
    logQueue('队列加入歌曲', song.title, {
      title: song.title,
      path: song.path,
      queueSize: get().queue.length,
    })
    notifyQueueEdit()
  },

  addBatchToQueue: (songs) => {
    if (songs.length === 0) return
    set((state) => {
      const { queueIds, originalIds } = reconcileQueueIds(
        state.queue,
        state.queueIds,
        state.originalQueue,
        state.originalQueueIds
      )
      const batchIds = songs.map(() => genQueueItemId())
      return {
        queue: [...state.queue, ...songs],
        originalQueue: [...state.originalQueue, ...songs],
        queueIds: [...queueIds, ...batchIds],
        originalQueueIds: [...originalIds, ...batchIds],
      }
    })
    logQueue('队列批量加入', `${songs.length} 首`, {
      count: songs.length,
      queueSize: get().queue.length,
    })
    notifyQueueEdit()
  },

  addToQueueNext: (song) => {
    set((state) => {
      const { queueIds: qIds, originalIds: oIds } = reconcileQueueIds(
        state.queue,
        state.queueIds,
        state.originalQueue,
        state.originalQueueIds
      )
      // 空队列或未播放时，queue 和 originalQueue 都追加到尾部，保持一致
      if (state.currentIndex < 0) {
        const id = genQueueItemId()
        return {
          queue: [...state.queue, song],
          originalQueue: [...state.originalQueue, song],
          queueIds: [...qIds, id],
          originalQueueIds: [...oIds, id],
        }
      }

      const insertIndex = state.currentIndex + 1
      const entryId = genQueueItemId()
      const newQueue = [...state.queue]
      const newQueueIds = [...qIds]
      newQueue.splice(insertIndex, 0, song)
      newQueueIds.splice(insertIndex, 0, entryId)

      const newOriginalQueue = [...state.originalQueue]
      const newOriginalIds = [...oIds]
      // 按条目 id 定位当前歌曲在 originalQueue 中的位置（同 path 重复项不再错位）
      const currentId = qIds[state.currentIndex]
      const origCurrentIndex = currentId ? oIds.indexOf(currentId) : -1
      // 当前歌曲不在 originalQueue 中（异常状态）时追加到尾部，
      // 不能把新歌插到队列最前面（原实现 splice(0, 0, song) 的 -1+1=0）
      const insertPos = origCurrentIndex >= 0 ? origCurrentIndex + 1 : newOriginalQueue.length
      newOriginalQueue.splice(insertPos, 0, song)
      newOriginalIds.splice(insertPos, 0, entryId)

      return {
        queue: newQueue,
        originalQueue: newOriginalQueue,
        queueIds: newQueueIds,
        originalQueueIds: newOriginalIds,
      }
    })
    logQueue('队列下一首播放', song.title, {
      title: song.title,
      path: song.path,
      queueSize: get().queue.length,
    })
    notifyQueueEdit()
  },

  addBatchToQueueNext: (songs) => {
    if (songs.length === 0) return
    set((state) => {
      const { queueIds: qIds, originalIds: oIds } = reconcileQueueIds(
        state.queue,
        state.queueIds,
        state.originalQueue,
        state.originalQueueIds
      )
      if (state.currentIndex < 0) {
        const batchIds = songs.map(() => genQueueItemId())
        return {
          queue: [...state.queue, ...songs],
          originalQueue: [...state.originalQueue, ...songs],
          queueIds: [...qIds, ...batchIds],
          originalQueueIds: [...oIds, ...batchIds],
        }
      }
      const insertIndex = state.currentIndex + 1
      const batchIds = songs.map(() => genQueueItemId())
      const newQueue = [...state.queue]
      const newQueueIds = [...qIds]
      newQueue.splice(insertIndex, 0, ...songs)
      newQueueIds.splice(insertIndex, 0, ...batchIds)

      const newOriginalQueue = [...state.originalQueue]
      const newOriginalIds = [...oIds]
      const currentId = qIds[state.currentIndex]
      const origCurrentIndex = currentId ? oIds.indexOf(currentId) : -1
      const insertPos = origCurrentIndex >= 0 ? origCurrentIndex + 1 : newOriginalQueue.length
      newOriginalQueue.splice(insertPos, 0, ...songs)
      newOriginalIds.splice(insertPos, 0, ...batchIds)
      return {
        queue: newQueue,
        originalQueue: newOriginalQueue,
        queueIds: newQueueIds,
        originalQueueIds: newOriginalIds,
      }
    })
    logQueue('队列批量下一首播放', `${songs.length} 首`, {
      count: songs.length,
      queueSize: get().queue.length,
    })
    notifyQueueEdit()
  },

  removeFromQueue: (index) => {
    type RemovedCurrentAction = { kind: 'clear' } | { kind: 'switch'; index: number; song: Song }
    const removedAction: { current: RemovedCurrentAction | null } = { current: null }
    const removedSong = get().queue[index]

    set((state) => {
      if (index < 0 || index >= state.queue.length) return state

      const { queueIds: qIds, originalIds: oIds } = reconcileQueueIds(
        state.queue,
        state.queueIds,
        state.originalQueue,
        state.originalQueueIds
      )
      // 按条目 id 定位要删除的原始队列条目，避免同 path 重复项删错
      const removedId = qIds[index]
      const newQueue = state.queue.filter((_, i) => i !== index)
      const newQueueIds = qIds.filter((_, i) => i !== index)
      const origIndex = oIds.indexOf(removedId)
      const newOriginalQueue = [...state.originalQueue]
      const newOriginalIds = [...oIds]
      if (origIndex >= 0) {
        newOriginalQueue.splice(origIndex, 1)
        newOriginalIds.splice(origIndex, 1)
      }
      let newIndex = state.currentIndex

      if (index < state.currentIndex) {
        newIndex = state.currentIndex - 1
      } else if (index === state.currentIndex) {
        newIndex = Math.min(state.currentIndex, newQueue.length - 1)
        removedAction.current =
          newQueue.length === 0
            ? { kind: 'clear' }
            : { kind: 'switch', index: newIndex, song: newQueue[newIndex] }
      }

      const nextCurrentSong =
        newIndex >= 0 && newIndex < newQueue.length ? newQueue[newIndex] : null
      return {
        queue: newQueue,
        originalQueue: newOriginalQueue,
        queueIds: newQueueIds,
        originalQueueIds: newOriginalIds,
        currentIndex: newIndex,
        // 删除当前曲（尤其是暂停态）时同步 lastSongPath，避免退出后恢复已删除歌曲
        lastSongPath:
          index === state.currentIndex ? (nextCurrentSong?.path ?? null) : state.lastSongPath,
      }
    })

    // 队列 state 更新完成后再同步联动 playerStore：不再经过动态 import 的微任务窗口；
    // 暂停态删除当前曲时 currentSong 在当前调用栈内即落定为下一首，窗口内 togglePlay 走 playSong。
    if (removedSong) {
      logQueue('队列移除歌曲', removedSong.title, {
        title: removedSong.title,
        path: removedSong.path,
        index,
        queueSize: get().queue.length,
      })
    }
    const action = removedAction.current
    const bridge = queuePlayerBridge
    if (action && bridge) {
      if (action.kind === 'clear') {
        // C2 修复：队列空时停止后端并清空当前歌曲；releaseCurrent 同步落定未加载态
        bridge.releaseCurrent(null)
      } else if (bridge.getIsPlaying()) {
        // 播放中：切到新位置的歌并继续播放
        void bridge.playSongAtIndex(action.index)
      } else {
        // 暂停态：同步落定未加载后端，避免窗口内 togglePlay/resume 走 resumeSong
        // 恢复已删除旧曲；旧 stop 回写由 opId 代际守卫丢弃
        bridge.releaseCurrent(action.song)
      }
    }
    notifyQueueEdit()
  },

  clearQueue: () => {
    const previousSize = get().queue.length
    set({
      queue: [],
      originalQueue: [],
      queueIds: [],
      originalQueueIds: [],
      currentIndex: -1,
      lastSongPath: null,
      queueSource: 'local',
      queueSourceKey: null,
    })
    // 与 removeFromQueue 删除最后一首保持一致：队列清空后同步停止播放并清空
    // 当前歌曲。否则会出现「队列为空但音乐还在响」、且下一首/上一首全部失效
    // 的状态分裂。通过已注册桥同步联动，不经过动态 import 的微任务窗口。
    if (queuePlayerBridge?.getCurrentSong()) {
      // releaseCurrent 同步落定未加载态 + currentSong=null，再异步停止后端
      queuePlayerBridge.releaseCurrent(null)
    }
    if (previousSize > 0) {
      logQueue('清空播放队列', `${previousSize} 首`, { previousSize })
    }
    notifyQueueEdit()
  },

  clearUpcoming: () => {
    set((state) => {
      if (state.currentIndex < 0 || state.currentIndex >= state.queue.length - 1) return state
      const { queueIds: qIds, originalIds: oIds } = reconcileQueueIds(
        state.queue,
        state.queueIds,
        state.originalQueue,
        state.originalQueueIds
      )
      const keptQueue = state.queue.slice(0, state.currentIndex + 1)
      const keptQueueIds = qIds.slice(0, state.currentIndex + 1)
      const keptIdSet = new Set(keptQueueIds)
      // 原始队列只保留仍在保留段内的条目（按 id）；与保留段同 path 但属于被清空段的重复项一并删除
      const keptOriginalQueue: Song[] = []
      const keptOriginalIds: string[] = []
      state.originalQueue.forEach((song, i) => {
        if (keptIdSet.has(oIds[i])) {
          keptOriginalQueue.push(song)
          keptOriginalIds.push(oIds[i])
        }
      })
      return {
        queue: keptQueue,
        originalQueue: keptOriginalQueue,
        queueIds: keptQueueIds,
        originalQueueIds: keptOriginalIds,
      }
    })
    if (get().currentIndex >= 0 && get().queue.length > 0) {
      logQueue('清空待播放队列', undefined, { remaining: get().queue.length })
    }
    notifyQueueEdit()
  },

  keepCurrentOnly: () => {
    set((state) => {
      if (state.currentIndex < 0 || state.currentIndex >= state.queue.length) return state
      const { queueIds: qIds } = reconcileQueueIds(
        state.queue,
        state.queueIds,
        state.originalQueue,
        state.originalQueueIds
      )
      const current = state.queue[state.currentIndex]
      const currentId = qIds[state.currentIndex]
      return {
        queue: [current],
        originalQueue: [current],
        queueIds: [currentId],
        originalQueueIds: [currentId],
        currentIndex: 0,
      }
    })
    if (get().queue.length === 1) {
      logQueue('仅保留当前歌曲', get().queue[0]?.title)
    }
    notifyQueueEdit()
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
      queueIds: [...state.queueIds],
      originalQueueIds: [...state.originalQueueIds],
    }
  },

  restoreQueueSnapshot: (snapshot) => {
    const { queueIds, originalIds } = reconcileQueueIds(
      snapshot.queue,
      snapshot.queueIds,
      snapshot.originalQueue,
      snapshot.originalQueueIds
    )
    set({
      queue: [...snapshot.queue],
      currentIndex: snapshot.currentIndex,
      originalQueue: [...snapshot.originalQueue],
      queueSource: snapshot.queueSource,
      queueSourceKey: snapshot.queueSourceKey,
      lastSongPath: snapshot.lastSongPath,
      queueIds,
      originalQueueIds: originalIds,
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

      const { queueIds: qIds, originalIds: oIds } = reconcileQueueIds(
        state.queue,
        state.queueIds,
        state.originalQueue,
        state.originalQueueIds
      )
      const movedId = qIds[fromIndex]
      const targetId = qIds[toIndex]

      const newQueue = [...state.queue]
      const newQueueIds = [...qIds]
      const [removed] = newQueue.splice(fromIndex, 1)
      const [removedId] = newQueueIds.splice(fromIndex, 1)
      newQueue.splice(toIndex, 0, removed)
      newQueueIds.splice(toIndex, 0, removedId)

      const newOriginalQueue = [...state.originalQueue]
      const newOriginalIds = [...oIds]
      const origFromIndex = oIds.indexOf(movedId)
      if (origFromIndex >= 0) {
        const [origRemoved] = newOriginalQueue.splice(origFromIndex, 1)
        const [origRemovedId] = newOriginalIds.splice(origFromIndex, 1)
        // 按条目 id 定位目标歌曲在原始队列中的位置
        const origToIndex = targetId ? newOriginalIds.indexOf(targetId) : -1
        // fromIndex < toIndex 时，目标歌曲在 newOriginalQueue 中已左移，
        // 移动歌曲应插入到目标歌曲之后（origToIndex + 1）以保持与 queue 一致的相对顺序
        const insertPos =
          origToIndex >= 0
            ? fromIndex < toIndex
              ? origToIndex + 1
              : origToIndex
            : newOriginalQueue.length
        newOriginalQueue.splice(insertPos, 0, origRemoved)
        newOriginalIds.splice(insertPos, 0, origRemovedId)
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
        queueIds: newQueueIds,
        originalQueueIds: newOriginalIds,
        currentIndex: newIndex,
      }
    })
    const moved = get().queue[toIndex]
    logQueue('调整队列顺序', `${fromIndex} → ${toIndex}`, {
      fromIndex,
      toIndex,
      title: moved?.title,
      path: moved?.path,
    })
    notifyQueueEdit()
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
    return getNextSongInQueue(queue, currentIndex, mode)
  },

  getPrevSong: (mode) => {
    const { queue, currentIndex } = get()
    return getPrevSongInQueue(queue, currentIndex, mode)
  },

  moveToNext: (mode) => {
    const { queue, currentIndex } = get()
    if (queue.length === 0) return null
    const newIndex = resolveNextQueueIndex(currentIndex, queue.length, mode)
    const song = queue[newIndex]
    set({ currentIndex: newIndex, lastSongPath: song?.path || null })
    return song ?? null
  },

  moveToPrev: (mode) => {
    const { queue, currentIndex } = get()
    if (queue.length === 0) return null
    const newIndex = resolvePrevQueueIndex(currentIndex, queue.length, mode)
    const song = queue[newIndex]
    set({ currentIndex: newIndex, lastSongPath: song?.path || null })
    return song ?? null
  },

  shuffleQueue: () => {
    set((state) => {
      if (state.queue.length <= 1) return state
      const { queueIds: qIds, originalIds: oIds } = reconcileQueueIds(
        state.queue,
        state.queueIds,
        state.originalQueue,
        state.originalQueueIds
      )
      const shuffledItems = shuffleTracksKeepCurrent(toItems(state.queue, qIds), state.currentIndex)
      return {
        queue: shuffledItems.map((it) => it.song),
        queueIds: shuffledItems.map((it) => it.id),
        // 原始队列顺序与条目 id 在洗牌期间保持不变，供退出随机时还原
        originalQueue: state.originalQueue,
        originalQueueIds: oIds,
        // currentIndex < 0（未播放）时保持 -1，避免 shuffle 后错误选中第一首
        currentIndex: state.currentIndex < 0 ? -1 : 0,
      }
    })
    if (get().queue.length > 1)
      logQueue('随机打乱队列', undefined, { queueSize: get().queue.length })
    notifyQueueEdit()
  },

  weightedShuffleQueue: () => {
    set((state) => {
      if (state.queue.length <= 1) return state
      const { queueIds: qIds, originalIds: oIds } = reconcileQueueIds(
        state.queue,
        state.queueIds,
        state.originalQueue,
        state.originalQueueIds
      )
      const shuffledItems = weightedShuffleTracksKeepCurrent(
        toItems(state.queue, qIds),
        state.currentIndex
      )
      return {
        queue: shuffledItems.map((it) => it.song),
        queueIds: shuffledItems.map((it) => it.id),
        originalQueue: state.originalQueue,
        originalQueueIds: oIds,
        currentIndex: state.currentIndex < 0 ? -1 : 0,
      }
    })
    if (get().queue.length > 1)
      logQueue('随机热播重排队列', undefined, { queueSize: get().queue.length })
    notifyQueueEdit()
  },

  unshuffleQueue: () => {
    set((state) => {
      if (state.originalQueue.length === 0) return state
      const { queueIds: qIds, originalIds: oIds } = reconcileQueueIds(
        state.queue,
        state.queueIds,
        state.originalQueue,
        state.originalQueueIds
      )
      // 尚未开始播放（currentIndex=-1）保持「无当前歌曲」，由下方规则返回 -1
      const currentId = state.currentIndex >= 0 ? qIds[state.currentIndex] : undefined
      const origIndex = currentId ? oIds.indexOf(currentId) : -1
      const newIndex = state.currentIndex < 0 ? -1 : origIndex >= 0 ? origIndex : 0
      return {
        queue: [...state.originalQueue],
        originalQueue: [...state.originalQueue],
        queueIds: [...oIds],
        originalQueueIds: [...oIds],
        currentIndex: newIndex,
      }
    })
    if (get().queue.length > 1)
      logQueue('恢复原始队列顺序', undefined, { queueSize: get().queue.length })
    notifyQueueEdit()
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
    logQueue('切换播放模式', `${previousMode} → ${mode}`, {
      from: previousMode,
      to: mode,
    })
    // 播放模式变化（含 list/loop/shuffle/hot 切换）也可能改变下一首，统一通知撤销旧准备
    notifyQueueEdit()
    return mode
  },

  cyclePlayMode: () => {
    const { settings } = usePlayerSettingsStore.getState()
    return get().applyPlayMode(getNextPlayMode(settings.playMode))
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
}))

let startupSessionLastSong: Song | null = initialQueueSession.lastSong
let queueStructureHydrated = false
let suppressQueuePersistence = false

type PersistedSessionFields = Pick<
  PlayQueueState,
  'currentIndex' | 'lastSongPath' | 'queueSource' | 'queueSourceKey'
>

interface StructureReferences {
  queue: Song[]
  originalQueue: Song[]
  queueIds: string[]
  originalQueueIds: string[]
}

function pickPersistedSessionFields(state: PlayQueueState): PersistedSessionFields {
  return {
    currentIndex: state.currentIndex,
    lastSongPath: state.lastSongPath,
    queueSource: state.queueSource,
    queueSourceKey: state.queueSourceKey,
  }
}

function pickStructureReferences(state: PlayQueueState): StructureReferences {
  return {
    queue: state.queue,
    originalQueue: state.originalQueue,
    queueIds: state.queueIds,
    originalQueueIds: state.originalQueueIds,
  }
}

function resolveQueueSongForSession(state: PlayQueueState): Song | null {
  const { queue, currentIndex, lastSongPath } = state
  if (queue.length === 0) return null
  if (lastSongPath) {
    if (
      currentIndex >= 0 &&
      currentIndex < queue.length &&
      queue[currentIndex]?.path === lastSongPath
    ) {
      return queue[currentIndex]
    }
    const byPath = queue.find((song) => song.path === lastSongPath)
    if (byPath) return byPath
  }
  if (currentIndex >= 0 && currentIndex < queue.length) return queue[currentIndex]
  return queue[0] ?? null
}

function buildPersistedSessionPayload(state: PlayQueueState): PlayQueueSessionPayload {
  const queueSong = resolveQueueSongForSession(state)
  if (queueSong) {
    startupSessionLastSong = queueSong
  } else if (!state.lastSongPath) {
    startupSessionLastSong = null
  } else if (!startupSessionLastSong || startupSessionLastSong.path !== state.lastSongPath) {
    startupSessionLastSong = null
  }
  return {
    version: 1,
    currentIndex: state.currentIndex,
    lastSongPath: state.lastSongPath,
    queueSource: state.queueSource,
    queueSourceKey: state.queueSourceKey,
    lastSong: startupSessionLastSong,
  }
}

let lastStructureRefs = pickStructureReferences(usePlayQueueStore.getState())
let lastSessionFields = pickPersistedSessionFields(usePlayQueueStore.getState())

function syncPersistenceTrackers(): void {
  const state = usePlayQueueStore.getState()
  lastStructureRefs = pickStructureReferences(state)
  lastSessionFields = pickPersistedSessionFields(state)
}

usePlayQueueStore.subscribe((state) => {
  if (suppressQueuePersistence) return
  const structure = pickStructureReferences(state)
  const sessionFields = pickPersistedSessionFields(state)
  const structureChanged =
    structure.queue !== lastStructureRefs.queue ||
    structure.originalQueue !== lastStructureRefs.originalQueue ||
    structure.queueIds !== lastStructureRefs.queueIds ||
    structure.originalQueueIds !== lastStructureRefs.originalQueueIds
  const sessionChanged =
    sessionFields.currentIndex !== lastSessionFields.currentIndex ||
    sessionFields.lastSongPath !== lastSessionFields.lastSongPath ||
    sessionFields.queueSource !== lastSessionFields.queueSource ||
    sessionFields.queueSourceKey !== lastSessionFields.queueSourceKey
  if (!structureChanged && !sessionChanged) return

  if (structureChanged) {
    queueStructureHydrated = true
    writePersistedPlayQueueStructure({
      queue: state.queue,
      queueIds: state.queueIds,
      originalQueue: state.originalQueue,
      originalQueueIds: state.originalQueueIds,
    })
    lastStructureRefs = structure
  }
  writePersistedPlayQueueSession(buildPersistedSessionPayload(state))
  lastSessionFields = sessionFields
})

/** 启动 Mini 首帧读取的当前曲目（来自轻量会话快照，不触发结构快照解析） */
export function getPlayQueueStartupLastSong(): Song | null {
  return startupSessionLastSong
}

/**
 * 水合低频队列结构快照（兼容旧版 play-queue 一次性迁移）。
 * 主界面 restoreLastSong 与启动 Mini 首帧后的空闲任务调用；重复调用幂等。
 */
export function ensurePlayQueueHydrated(): boolean {
  if (queueStructureHydrated) return true
  const hydrated = loadPersistedPlayQueueStructure()
  queueStructureHydrated = true
  if (!hydrated) {
    syncPersistenceTrackers()
    return false
  }

  suppressQueuePersistence = true
  try {
    const current = usePlayQueueStore.getState()
    const queue = hydrated.queue
    let currentIndex = current.currentIndex
    if (queue.length === 0) {
      currentIndex = -1
    } else if (current.lastSongPath) {
      const matchesCurrent =
        currentIndex >= 0 &&
        currentIndex < queue.length &&
        queue[currentIndex]?.path === current.lastSongPath
      if (!matchesCurrent) {
        const byPath = queue.findIndex((song) => song.path === current.lastSongPath)
        if (byPath >= 0) currentIndex = byPath
        else if (!(currentIndex >= 0 && currentIndex < queue.length)) currentIndex = 0
      }
    } else if (!(currentIndex >= 0 && currentIndex < queue.length)) {
      currentIndex = 0
    }
    usePlayQueueStore.setState({
      queue,
      originalQueue: hydrated.originalQueue,
      queueIds: hydrated.queueIds,
      originalQueueIds: hydrated.originalQueueIds,
      currentIndex,
    })
    const hydratedSong = queue[currentIndex]
    if (
      hydratedSong &&
      (!startupSessionLastSong || startupSessionLastSong.path !== hydratedSong.path)
    ) {
      startupSessionLastSong = hydratedSong
    }
  } finally {
    suppressQueuePersistence = false
    syncPersistenceTrackers()
  }
  return true
}
