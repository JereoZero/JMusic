/**
 * 播放器播放会话动作与事件监听（S5-20）。
 *
 * 集中管理播放会话运行时状态（操作代际 / seek 守卫 / backendLoaded / 外部文件集合 /
 * 事件监听器）以及播放动作与 Tauri 事件监听；不直接依赖 playerStore，
 * 由 playerStore 创建 store 后通过 bindPlayerSession 注入状态读写桥，
 * usePlayerStore 保留统一入口并委托到本模块。
 */
import { listen } from '@tauri-apps/api/event'

import type { AppEdition } from '../config/edition'

declare const __APP_EDITION__: AppEdition
import * as api from '../api/modules'
import type { Song } from '../types'
import type { PlayerStore } from './playerStore'
import {
  ensurePlayQueueHydrated,
  usePlayQueueStore,
  usePlayerSettingsStore,
  type QueueSource,
} from './playQueueStore'
import {
  isSameTrackSet,
  findGaplessNextIndex,
  isSameTrackOrder,
  pickRandomIndex,
} from '../utils/playQueue'
import { useLibraryStore } from './libraryStore'
import { resetPlayHistoryCache } from '../utils/playHistoryCache'
import { useOperationLogStore, type OperationLogMeta } from './operationLogStore'
import { handleError } from '../utils/errorHandler'
import { toast } from 'sonner'
import {
  AUTOMIX_ADVANCED_EVENT,
  getNextPrepareLeadSeconds,
  shouldPrepareNextForPlayback,
} from '@automix-runtime'
import {
  getSongsForRestore,
  loadQueueSongsForSource,
  prepareGaplessNext,
  resetGaplessPrepare,
  resetPlayerQueueSupport,
} from './playerQueueSupport'
import {
  resetSystemMediaState,
  syncSystemMediaState,
  updateMediaSession,
} from './playerSystemMedia'

const log = (action: string, detail?: string, error?: string, meta?: OperationLogMeta) => {
  useOperationLogStore.getState().log(action, detail, error, meta)
}

interface PlayerSessionBridge {
  getState: () => PlayerStore
  setState: (partial: Partial<PlayerStore>) => void
}

let bridge: PlayerSessionBridge | null = null

export function bindPlayerSession(next: PlayerSessionBridge): void {
  bridge = next
}

function getPlayer(): PlayerStore {
  if (!bridge) throw new Error('播放会话尚未绑定 playerStore')
  return bridge.getState()
}

function setPlayer(partial: Partial<PlayerStore>): void {
  bridge?.setState(partial)
}

interface PlaybackProgressEvent {
  path: string
  position: number
  duration: number
}

let eventListenersInitialized = false
let eventUnlistenPromises: Promise<() => void>[] = []
let playOperationId = 0
// seek 操作专用 opId，避免并发 seek 互相不失效
let seekOpId = 0
// seek 成功后的短窗口：丢弃后端在 seek 生效前采集、但晚于 seek 返回的旧位置进度事件，
// 避免进度条先跳到目标位置又被旧事件拽回，出现“滚轮预览回弹”。
const SEEK_PROGRESS_GUARD_MS = 400
let seekProgressGuardUntil = 0
let backendLoaded = false

/**
 * 正在加载中的播放请求（S5-21）。
 * 首次起播 / 慢文件 / 加密格式解密期间 backendLoaded=false、isPlaying=false；
 * 此时再次点击播放/暂停或媒体暂停键，只切换 pauseRequested，不重新发起 playSong。
 * playSong 完成后按最终意图落定为播放或暂停，并补发 pauseSong 兜底早于
 * 后端领号到达的暂停请求。
 */
interface PendingPlayLoad {
  opId: number
  pauseRequested: boolean
}
let pendingPlayLoad: PendingPlayLoad | null = null

function getActivePlayLoad(): PendingPlayLoad | null {
  return pendingPlayLoad && pendingPlayLoad.opId === playOperationId ? pendingPlayLoad : null
}

// 外部文件（文件关联 / 右键打开，不在曲库中）
const externalSongPaths = new Set<string>()

export function isBackendLoaded(): boolean {
  return backendLoaded
}

export function isExternalSongPath(path: string): boolean {
  return externalSongPaths.has(path)
}

/**
 * 重置播放会话运行时状态（destroy / HMR 共用）。
 * 调用方负责在需要时传入音量防抖清理回调。
 */
export function resetPlayerSessionState(cancelVolume?: () => void): void {
  eventUnlistenPromises.forEach((p) => {
    p.then((fn) => fn()).catch(() => {})
  })
  eventUnlistenPromises = []
  eventListenersInitialized = false
  playOperationId = 0
  seekOpId = 0
  seekProgressGuardUntil = 0
  backendLoaded = false
  pendingPlayLoad = null
  externalSongPaths.clear()
  resetPlayerQueueSupport()
  resetSystemMediaState()
  cancelVolume?.()
}

function songFromExternalPath(path: string): Song {
  const fileName = path.split(/[\\/]/).pop() || path
  const title = fileName.replace(/\.[^.]+$/, '') || fileName
  return {
    id: `external:${path}`,
    title,
    artist: '',
    album: '',
    duration: 0,
    path,
    created_at: '',
  }
}

/**
 * stop / releaseCurrent 共用的后端停止收尾：
 * 调用 stopSong（S9-17：历史由后端播放会话统一结算）→ 仅当本次 opId 仍是最新播放操作时回写未播放态。
 * 调用方负责先递增 playOperationId 并按需同步落定 currentSong / backendLoaded，
 * 确保等待期间的新播放/切歌不会被旧停止流程覆盖。
 */
async function stopBackendForOp(opId: number): Promise<void> {
  try {
    await api.stopSong(opId)
    if (opId !== playOperationId) return
    backendLoaded = false
    resetGaplessPrepare()
    setPlayer({ isPlaying: false, currentTime: 0 })
    syncSystemMediaState()
  } catch (error) {
    log('停止失败', String(error))
    handleError(error, '停止')
  }
}

async function playSongInternal(song: Song, logAction: string): Promise<boolean | undefined> {
  const opId = ++playOperationId
  const pendingLoad: PendingPlayLoad = { opId, pauseRequested: false }
  pendingPlayLoad = pendingLoad
  const startedAt = Date.now()
  const songFields = {
    title: song.title,
    artist: song.artist,
    album: song.album,
    path: song.path,
  }
  log(logAction, song.title, undefined, { fields: songFields })

  const isExternal = externalSongPaths.has(song.path)
  try {
    if (isExternal) {
      const playExternal = api.playExternalFile
      if (typeof playExternal !== 'function') throw new Error('当前环境不支持播放外部文件')
      await playExternal(song.path, opId)
    } else {
      await api.playSong(song.path, opId)
    }
    // S9-17：播放次数与历史统一由后端结算并通过事件更新，前端不再直接写库/加内存计数。
    if (opId !== playOperationId) return
    // 加载期间用户已请求暂停：此时后端的 pending pause 可能早于本次 play_song 领号而
    // 没登记上，补发一次 pause_song 确保提交落定为暂停；等待期间用户若又点播放，
    // 重新读取 pendingLoad.pauseRequested 按最新意图提交。
    if (pendingLoad.pauseRequested) {
      log('加载完成', '按加载中暂停意图暂停', undefined, { fields: songFields })
      try {
        await api.pauseSong(opId)
      } catch (error) {
        log('加载完成后暂停失败', String(error))
      }
      if (opId !== playOperationId) return
    }
    if (pendingPlayLoad === pendingLoad) pendingPlayLoad = null
    backendLoaded = true

    const startPaused = pendingLoad.pauseRequested
    log(startPaused ? '加载完成（暂停）' : '播放成功', song.title, undefined, {
      fields: songFields,
      durationMs: Date.now() - startedAt,
    })
    setPlayer({
      currentSong: song,
      isPlaying: !startPaused,
      currentTime: 0,
      duration: song.duration,
    })
    usePlayQueueStore.getState().setLastSongPath(song.path)

    updateMediaSession(song)
    resetGaplessPrepare()
    syncSystemMediaState()
    if (!startPaused) void prepareGaplessNext()
    return true
  } catch (error) {
    if (opId !== playOperationId) return
    if (pendingPlayLoad === pendingLoad) pendingPlayLoad = null
    handleError(error, '播放歌曲')
    log('播放失败', String(error), undefined, {
      fields: songFields,
      durationMs: Date.now() - startedAt,
    })
    return false
  }
}

/** 播放队列状态快照：切歌失败时用于回滚，避免索引停在未能播放的歌曲上 */
interface QueueSnapshot {
  queue: Song[]
  originalQueue: Song[]
  currentIndex: number
  queueSource: QueueSource
  queueSourceKey: string | null
  lastSongPath: string | null
}

function snapshotQueue(): QueueSnapshot {
  const s = usePlayQueueStore.getState()
  return {
    queue: s.queue,
    originalQueue: s.originalQueue,
    currentIndex: s.currentIndex,
    queueSource: s.queueSource,
    queueSourceKey: s.queueSourceKey,
    lastSongPath: s.lastSongPath,
  }
}

function restoreQueue(snapshot: QueueSnapshot): void {
  usePlayQueueStore.setState(snapshot)
}

export async function playExternalPaths(paths: string[]): Promise<void> {
  const valid = paths.filter((p) => typeof p === 'string' && p.trim().length > 0)
  if (valid.length === 0) return
  const librarySongs = useLibraryStore.getState().songs
  const songs = valid.map((path) => {
    const inLibrary = librarySongs.find((s) => s.path === path)
    if (inLibrary) return inLibrary
    externalSongPaths.add(path)
    return songFromExternalPath(path)
  })
  const queueStore = usePlayQueueStore.getState()
  const snapshot = snapshotQueue()
  queueStore.setQueue(songs, 0, 'local')
  const ok = await playSongInternal(songs[0], '打开外部文件')
  if (ok === false) {
    // 队列恢复的同时保持队列来源一致
    restoreQueue(snapshot)
    toast.error('无法播放所选文件')
  }
}

export async function playSong(
  song: Song,
  queue?: Song[],
  source: QueueSource = 'local',
  sourceKey: string | null = null
): Promise<void> {
  ensurePlayQueueHydrated()
  const snapshot = snapshotQueue()
  const queueStore = usePlayQueueStore.getState()

  if (queue && queue.length > 0) {
    const startIndex = queue.findIndex((s) => s.path === song.path)
    const targetIndex = startIndex >= 0 ? startIndex : 0
    const playMode = usePlayerSettingsStore.getState().settings.playMode
    const isRandomMode = playMode === 'shuffle' || playMode === 'hot'
    const sameSource = queueStore.queueSource === source && queueStore.queueSourceKey === sourceKey
    const sourceList =
      queueStore.originalQueue.length > 0 ? queueStore.originalQueue : queueStore.queue
    const sameSet = queueStore.queue.length > 0 && isSameTrackSet(sourceList, queue)

    if (sameSource && sameSet) {
      if (isRandomMode) {
        // 随机模式沿用已打乱的队列，不因点击同一批歌曲重新洗牌；
        // 若列表排序变了，同步 originalQueue，退出随机时使用最新顺序。
        const existingIndex = queueStore.queue.findIndex((s) => s.path === song.path)
        if (existingIndex >= 0) {
          if (!isSameTrackOrder(queueStore.originalQueue, queue)) {
            usePlayQueueStore.setState({ originalQueue: queue })
          }
          queueStore.setQueueSource(source, sourceKey)
          queueStore.setCurrentIndex(existingIndex)
        } else {
          queueStore.setQueue(queue, targetIndex, source, sourceKey)
        }
      } else if (isSameTrackOrder(queueStore.originalQueue, queue)) {
        // 顺序模式且列表顺序未变：只移动当前索引，不重置队列
        const existingIndex = queueStore.queue.findIndex((s) => s.path === song.path)
        if (existingIndex >= 0) {
          queueStore.setQueueSource(source, sourceKey)
          queueStore.setCurrentIndex(existingIndex)
        } else {
          queueStore.setQueue(queue, targetIndex, source, sourceKey)
        }
      } else {
        // 顺序模式下列表已重新排序：队列同步成当前可见顺序，避免“界面新排序、下一首旧顺序”
        queueStore.setQueue(queue, targetIndex, source, sourceKey)
      }
    } else {
      queueStore.setQueue(queue, targetIndex, source, sourceKey)
    }
  }

  const ok = await playSongInternal(song, '点击播放')
  // 播放失败（仍保留上一首状态）：回滚队列索引/来源，避免「当前在播 A、
  // 队列却指向 B」导致下一首/上一首从错误位置跳转
  if (ok === false) restoreQueue(snapshot)
}

export async function playSongAtIndex(index: number): Promise<void> {
  ensurePlayQueueHydrated()
  const queueStore = usePlayQueueStore.getState()
  const song = queueStore.queue[index]
  if (!song) return

  const snapshot = snapshotQueue()
  queueStore.setCurrentIndex(index)
  const ok = await playSongInternal(song, `播放列表项 ${index}`)
  if (ok === false) restoreQueue(snapshot)
}

export async function togglePlay(): Promise<void> {
  ensurePlayQueueHydrated()
  const activeLoad = getActivePlayLoad()
  if (activeLoad) {
    activeLoad.pauseRequested = !activeLoad.pauseRequested
    const shouldPause = activeLoad.pauseRequested
    log('点击播放/暂停', shouldPause ? '加载中：登记暂停意图' : '加载中：恢复加载意图')
    try {
      if (shouldPause) {
        await api.pauseSong(activeLoad.opId)
        if (getActivePlayLoad() === activeLoad && activeLoad.pauseRequested) {
          setPlayer({ isPlaying: false })
          resetGaplessPrepare()
          syncSystemMediaState()
        }
      } else {
        await api.resumeSong(activeLoad.opId)
      }
    } catch (error) {
      log('操作失败', String(error))
      handleError(error, '播放切换')
    }
    return
  }

  const { isPlaying, currentSong } = getPlayer()

  log('点击播放/暂停', `当前状态: ${isPlaying ? '播放中' : '暂停中'}`)

  if (!currentSong) {
    const queueStore = usePlayQueueStore.getState()
    const firstQueueSong = queueStore.queue[0]
    if (firstQueueSong) {
      log('无当前歌曲', `从队列第一首开始: ${firstQueueSong.title}`)
      await playSongAtIndex(0)
      return
    }
    log('无当前歌曲', '播放随机歌曲')
    await playRandomSong()
    return
  }

  const opId = ++playOperationId

  try {
    if (isPlaying) {
      log('后台执行', 'pauseSong()')
      await api.pauseSong(opId)
      if (opId !== playOperationId) return
      setPlayer({ isPlaying: false })
      resetGaplessPrepare()
      syncSystemMediaState()
      log('暂停成功', undefined, undefined, {
        fields: { path: getPlayer().currentSong?.path },
      })
    } else {
      if (!backendLoaded) {
        log('后台执行', 'playSong() - 首次加载音频')
        await playSong(currentSong)
      } else {
        log('后台执行', 'resumeSong()')
        await api.resumeSong(opId)
        if (opId !== playOperationId) return
        setPlayer({ isPlaying: true })
        resetGaplessPrepare()
        syncSystemMediaState()
        void prepareGaplessNext()
        log('恢复成功', undefined, undefined, {
          fields: { path: getPlayer().currentSong?.path },
        })
      }
    }
  } catch (error) {
    if (opId !== playOperationId) return
    log('操作失败', String(error))
    handleError(error, '播放切换')
  }
}

export async function pause(): Promise<void> {
  const activeLoad = getActivePlayLoad()
  if (activeLoad) {
    activeLoad.pauseRequested = true
    log('暂停播放', '加载中：登记暂停意图')
    try {
      await api.pauseSong(activeLoad.opId)
      if (getActivePlayLoad() === activeLoad && activeLoad.pauseRequested) {
        setPlayer({ isPlaying: false })
        resetGaplessPrepare()
        syncSystemMediaState()
      }
    } catch (error) {
      log('暂停失败', String(error))
      handleError(error, '暂停')
    }
    return
  }

  if (!getPlayer().currentSong) return
  log('暂停播放')
  const opId = ++playOperationId
  try {
    await api.pauseSong(opId)
    if (opId !== playOperationId) return
    log('后台执行', 'pauseSong()')
    setPlayer({ isPlaying: false })
    resetGaplessPrepare()
    syncSystemMediaState()
  } catch (error) {
    if (opId !== playOperationId) return
    log('暂停失败', String(error))
    handleError(error, '暂停')
  }
}

export async function resume(): Promise<void> {
  ensurePlayQueueHydrated()
  const activeLoad = getActivePlayLoad()
  if (activeLoad) {
    activeLoad.pauseRequested = false
    log('恢复播放', '加载中：撤销暂停意图')
    try {
      await api.resumeSong(activeLoad.opId)
    } catch (error) {
      log('恢复失败', String(error))
      handleError(error, '恢复播放')
    }
    return
  }

  const opId = ++playOperationId
  const { currentSong } = getPlayer()
  if (!currentSong) {
    await playRandomSong()
    return
  }

  if (!backendLoaded) {
    log('后台执行', 'playSong() - resume时首次加载音频')
    await playSong(currentSong)
    return
  }

  log('恢复播放', undefined, undefined, {
    fields: { path: getPlayer().currentSong?.path },
  })

  try {
    await api.resumeSong(opId)
    if (opId !== playOperationId) return
    log('后台执行', 'resumeSong()')
    setPlayer({ isPlaying: true })
    resetGaplessPrepare()
    syncSystemMediaState()
    void prepareGaplessNext()
  } catch (error) {
    if (opId !== playOperationId) return
    log('恢复失败', String(error))
    handleError(error, '恢复播放')
  }
}

export async function stop(): Promise<void> {
  log('停止播放')
  const opId = ++playOperationId
  // 已有更新的 play/pause/resume/seek/切歌操作时，旧 stop 的状态回写由 stopBackendForOp 丢弃
  await stopBackendForOp(opId)
}

export function releaseCurrent(nextSong: Song | null): void {
  // 同步落定：后端视为未加载，窗口内 togglePlay/resume 会走 playSong 加载新歌，
  // 而不是 resumeSong 恢复已被删除的旧曲。
  const opId = ++playOperationId
  backendLoaded = false
  resetGaplessPrepare()
  setPlayer({
    currentSong: nextSong,
    duration: nextSong?.duration ?? 0,
    isPlaying: false,
    currentTime: 0,
  })
  // 与 stop 共用后端停止收尾；完成后若已有更新操作则丢弃回写，不覆盖新状态/backendLoaded
  void stopBackendForOp(opId)
}

export async function seek(time: number): Promise<void> {
  if (!getPlayer().currentSong) return
  // 后端尚未加载当前曲目（自然结束/删除当前曲后）时 seekSong 没有 handle 可作用，
  // 直接返回避免前端位置被改写却在下一次播放时从 0 开始。
  if (!backendLoaded) {
    log('忽略拖动进度条', `当前歌曲未加载到后端: ${time.toFixed(1)}s`, undefined, {
      fields: { positionSec: time.toFixed(1), path: getPlayer().currentSong?.path },
    })
    return
  }
  // seek 专用 opId：并发 seek 互相失效；同时检查 playOperationId 应对切歌
  const opId = ++seekOpId
  const playOpId = playOperationId
  log('拖动进度条', `${time.toFixed(1)}s`, undefined, {
    fields: { positionSec: time.toFixed(1), path: getPlayer().currentSong?.path },
  })
  const prevTime = getPlayer().currentTime
  try {
    await api.seekSong(time)
    // 切歌或更新的 seek 发生后放弃旧 seek 结果
    if (opId !== seekOpId || playOpId !== playOperationId) return
    log('后台执行', `seekSong(${time.toFixed(1)})`)
    seekProgressGuardUntil = Date.now() + SEEK_PROGRESS_GUARD_MS
    setPlayer({ currentTime: time })
    resetGaplessPrepare()
    syncSystemMediaState()
    void prepareGaplessNext()
  } catch (error) {
    if (opId !== seekOpId || playOpId !== playOperationId) return
    log('跳转失败', String(error))
    seekProgressGuardUntil = 0
    // 回滚到跳转前的位置
    setPlayer({ currentTime: prevTime })
  }
}

export async function playNext(): Promise<void> {
  ensurePlayQueueHydrated()
  log('点击下一首')
  const queueStore = usePlayQueueStore.getState()
  const { playMode } = usePlayerSettingsStore.getState().settings

  if (playMode === 'loop') {
    const current = getPlayer().currentSong
    if (current) {
      await playSongInternal(current, '下一首(单曲循环)')
    }
    return
  }

  const snapshot = snapshotQueue()
  const nextSong = queueStore.moveToNext(playMode)
  if (!nextSong) {
    log('没有下一首')
    return
  }

  const ok = await playSongInternal(nextSong, '下一首')
  if (ok === false) restoreQueue(snapshot)
}

export async function playPrev(): Promise<void> {
  ensurePlayQueueHydrated()
  log('点击上一首')
  const queueStore = usePlayQueueStore.getState()
  const { playMode } = usePlayerSettingsStore.getState().settings

  // 符合 macOS Music / Spotify 习惯：播放超过 3s 时"上一首"先回到本曲开头，
  // 只有在开头几秒才真正跳到上一首
  if (getPlayer().currentTime > 3) {
    log('回退到开头', '播放进度>3s')
    await seek(0)
    return
  }

  if (playMode === 'loop') {
    const current = getPlayer().currentSong
    if (current) {
      await playSongInternal(current, '上一首(单曲循环)')
    }
    return
  }

  const snapshot = snapshotQueue()
  const prevSong = queueStore.moveToPrev(playMode)
  if (!prevSong) {
    log('没有上一首')
    return
  }

  const ok = await playSongInternal(prevSong, '上一首')
  if (ok === false) restoreQueue(snapshot)
}

export async function restoreLastSong(): Promise<void> {
  ensurePlayQueueHydrated()
  // 启动即 Mini 时当前曲目/封面已经恢复，用户也可能已在 Mini 里开始播放；
  // 完整主界面挂载后这里不再重复恢复，避免把正在播放的状态重置回暂停。
  if (getPlayer().currentSong || backendLoaded) return
  // 记录恢复开始时的 opId，用于检测用户是否在恢复期间已开始播放
  const initialOpId = playOperationId
  // 启动即 Mini 会在完整 App 挂载后同步恢复当前曲；异步恢复若发现已有 currentSong
  // 也必须让位，避免完整曲库返回后把 Mini 首屏已显示的歌曲重置或覆盖队列。
  const isStillInitial = () => playOperationId === initialOpId && !getPlayer().currentSong

  const queueStore = usePlayQueueStore.getState()
  const {
    lastSongPath,
    queueSource,
    queueSourceKey,
    queue: persistedQueue,
    originalQueue: persistedOriginalQueue,
    queueIds: persistedQueueIds,
    originalQueueIds: persistedOriginalQueueIds,
  } = queueStore

  if (!lastSongPath) {
    // 前端无记录，尝试后端兜底（play_counts.last_played）
    try {
      const lastSong = await api.getLastPlayedSong()
      if (!isStillInitial()) return // 用户已开始播放，放弃恢复
      if (lastSong) {
        const songs = await getSongsForRestore()
        if (!isStillInitial()) return // 用户已开始播放，放弃恢复
        const songIndex = songs.findIndex((s) => s.path === lastSong.path)
        if (songIndex >= 0) {
          queueStore.setQueue(songs, songIndex, 'local')
          setPlayer({
            currentSong: songs[songIndex],
            currentTime: 0,
            duration: songs[songIndex].duration,
            isPlaying: false,
          })
          updateMediaSession(songs[songIndex])
          log('后端兜底恢复歌曲', songs[songIndex].title)
        }
      } else {
        log('无上次播放记录', '前后端均无记录')
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '后端兜底恢复失败'
      log('后端兜底恢复失败', message)
    }
    return
  }

  try {
    // 优先恢复持久化的队列快照：保留歌单 / 专辑 / 歌手 / 历史的队列上下文、
    // 自定义队列顺序与随机洗牌状态；用当前曲库的 Song 对象重建元数据。
    if (persistedQueue.length > 0) {
      const librarySongs = await getSongsForRestore()
      if (!isStillInitial()) return
      const byPath = new Map(librarySongs.map((s) => [s.path, s]))
      // 重建 Song 引用时同步按下标搬运持久化条目 id，缺失歌曲与其 id 一起丢弃；
      // 两侧 ids 全部带齐后交给 restoreQueueSnapshot，在引用重建后仍能对齐重复项身份。
      const restoredQueue: Song[] = []
      const restoredQueueIds: string[] = []
      persistedQueue.forEach((s, i) => {
        const song = byPath.get(s.path)
        if (!song) return
        restoredQueue.push(song)
        restoredQueueIds.push(persistedQueueIds?.[i] ?? '')
      })
      const restoredOriginal: Song[] = []
      const restoredOriginalIds: string[] = []
      persistedOriginalQueue.forEach((s, i) => {
        const song = byPath.get(s.path)
        if (!song) return
        restoredOriginal.push(song)
        restoredOriginalIds.push(persistedOriginalQueueIds?.[i] ?? '')
      })
      const restoredIndex = restoredQueue.findIndex((s) => s.path === lastSongPath)
      if (restoredIndex >= 0) {
        const hasRestoredOriginal = restoredOriginal.length > 0
        queueStore.restoreQueueSnapshot({
          queue: restoredQueue,
          queueIds: restoredQueueIds,
          originalQueue: hasRestoredOriginal ? restoredOriginal : restoredQueue,
          originalQueueIds: hasRestoredOriginal ? restoredOriginalIds : restoredQueueIds,
          currentIndex: restoredIndex,
          queueSource,
          queueSourceKey,
          lastSongPath,
        })
        const song = restoredQueue[restoredIndex]
        setPlayer({
          currentSong: song,
          currentTime: 0,
          duration: song.duration,
          isPlaying: false,
        })
        updateMediaSession(song)
        log('恢复播放队列', song.title)
        return
      }
    }

    // 旧版本没有队列快照，或快照中的歌曲已被移出曲库：按来源与上下文重建
    const { songs, source, sourceKey } = await loadQueueSongsForSource(queueSource, queueSourceKey)

    if (!isStillInitial()) return // 用户已开始播放，放弃恢复

    const songIndex = songs.findIndex((s) => s.path === lastSongPath)
    if (songIndex >= 0) {
      const song = songs[songIndex]
      queueStore.setQueue(songs, songIndex, source, sourceKey)
      setPlayer({ currentSong: song, currentTime: 0, duration: song.duration, isPlaying: false })
      updateMediaSession(song)
      log('恢复歌曲(仅本地状态)', song.title)
    } else {
      log('上次歌曲未找到', '仅恢复本地状态')
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : '恢复上次歌曲失败'
    log('恢复上次歌曲失败', message)
  }
}

export async function playRandomSong(): Promise<void> {
  const queueStore = usePlayQueueStore.getState()
  let sourceSongs: Awaited<ReturnType<typeof loadQueueSongsForSource>>
  try {
    sourceSongs = await loadQueueSongsForSource(queueStore.queueSource, queueStore.queueSourceKey)
  } catch (e) {
    handleError(e, '加载歌曲列表')
    return
  }
  const { songs, source, sourceKey } = sourceSongs

  if (songs.length === 0) {
    toast('暂无歌曲，请先扫描音乐文件夹')
    return
  }

  const randomIndex = pickRandomIndex(songs.length)
  const song = songs[randomIndex]

  const snapshot = snapshotQueue()
  queueStore.setQueue(songs, randomIndex, source, sourceKey)
  const ok = await playSongInternal(song, '随机播放')
  if (ok === false) restoreQueue(snapshot)
}

export function initEventListeners(): void {
  if (eventListenersInitialized) return
  eventListenersInitialized = true

  const unsubProgress = listen<PlaybackProgressEvent>('playback_progress', (event) => {
    const { position, duration } = event.payload
    const store = getPlayer()

    if (store.isPlaying && store.currentSong) {
      // seek 成功后短时间内忽略旧位置的进度事件（后端 250ms 推送可能早于 seek 生效采集），
      // 防止进度条回弹；窗口结束后恢复正常事件驱动。
      if (Date.now() < seekProgressGuardUntil) return
      // 后端每 250ms 推送一次真实播放位置；前端不再维护 60fps rAF 循环，
      // currentTime 直接由该事件驱动，ProgressBar 用 CSS transform 过渡平滑显示。
      if (duration > 0) {
        setPlayer({ currentTime: position, duration })
      } else {
        setPlayer({ currentTime: position })
      }

      // 临近结尾兜底触发下一首预解码（队列 / 播放模式中途变化时也能补上；
      // prepareGaplessNext 内部按 key 去重，不会高频请求）。
      const effectiveDuration = duration > 0 ? duration : store.duration
      const prepareLead = getNextPrepareLeadSeconds(getPlayer())
      if (
        shouldPrepareNextForPlayback(getPlayer()) &&
        effectiveDuration > 0 &&
        effectiveDuration - position <= prepareLead &&
        effectiveDuration - position >= -0.5
      ) {
        void prepareGaplessNext()
      }
    }
  })
  eventUnlistenPromises.push(unsubProgress)

  const unsubFinished = listen<{ duration?: number; path?: string | null }>(
    'track_finished',
    (event) => {
      const playerAtFinish = getPlayer()
      const pathToFinish = playerAtFinish.currentSong?.path
      const finishedPath =
        typeof event.payload?.path === 'string' && event.payload.path ? event.payload.path : null
      // 旧曲的延迟完成事件：当前歌曲已切到别的曲目，直接忽略，避免误推进/清状态
      if (finishedPath && pathToFinish && finishedPath !== pathToFinish) {
        log('忽略过期的播放完成事件', `完成: ${finishedPath}，当前: ${pathToFinish}`)
        return
      }
      // 用户正在切歌/加载新曲：旧曲的完成事件不得再自动 playNext 多跳一首
      if (getActivePlayLoad()) {
        log('歌曲播放完成', '当前有切歌/加载操作，跳过自动下一首')
        resetGaplessPrepare()
        setPlayer({ isPlaying: false })
        backendLoaded = false
        syncSystemMediaState()
        return
      }
      log('歌曲播放完成')
      resetGaplessPrepare()
      // 立即标记为非播放状态：后端已重置 state，前端需同步，
      // 避免 playNext 失败/队列空时 UI 残留"播放中"
      setPlayer({ isPlaying: false })
      syncSystemMediaState()
      // 重置 backendLoaded：后端 track 已结束（state=Stopped），
      // 若不重置，playNext 失败后用户点 togglePlay 会走 resume 分支，
      // 后端 resume() 在 Stopped 态静默返回 Ok 但不播放，导致 UI 显示"播放中"但无声音
      backendLoaded = false
      // S9-17：自然结束的历史已由后端结算；当前曲目仍匹配时自动推进下一首
      if (pathToFinish && (!finishedPath || finishedPath === pathToFinish)) {
        void playNext()
      }
    }
  )
  eventUnlistenPromises.push(unsubFinished)

  // 监听音频输出流/设备类故障（S5-22）：保留当前歌曲、时长与队列位置，
  // 仅停止播放；backendLoaded 置 false，用户点击播放可重新加载重试。
  // 失败提示统一由发起命令的 catch（handleError/设置页错误处理）弹出：
  // 后端每次 playback_error 事件都对应一个返回 Err 的命令，监听器不再重复 toast。
  // 事件携带前端播放操作代号，只接受与当前操作一致的事件，避免迟到的旧事件
  // 把新歌误重置为停止/未加载状态（设备切换恢复失败由后端回传当前操作代号）。
  // 切歌加载失败仍由 playSongInternal 的 catch 返回 false，由调用方回滚队列，
  // 保持既有“保留上一首 + 回滚队列索引”语义。
  const unsubError = listen<{ error?: string; operationId?: number }>('playback_error', (event) => {
    const eventOpId = event.payload?.operationId
    // 旧播放操作的失败事件可能晚于新播放成功到达：只接受当前操作代号的事件，
    // 避免把新歌重置为未播放/未加载状态。
    if (typeof eventOpId === 'number' && eventOpId !== playOperationId) {
      log('忽略过期的播放故障事件', `事件操作 ${eventOpId}，当前操作 ${playOperationId}`)
      return
    }
    const message = event.payload?.error?.trim() || '音频输出流故障'
    log('播放故障，停止播放并保留当前歌曲', message)
    backendLoaded = false
    resetGaplessPrepare()
    setPlayer({ isPlaying: false, currentTime: 0 })
    syncSystemMediaState()
  })
  eventUnlistenPromises.push(unsubError)

  // Gapless：后端把预解码的下一首无缝接上（不会发 track_finished）
  // Gapless 后端调度/起播失败：预解码已被消费，重置 key 让进度兜底重新 prepare（C-18）
  const unsubGaplessFailed = listen<{ path?: string }>('gapless_schedule_failed', (event) => {
    log('Gapless 预排失败', event.payload?.path ?? '')
    resetGaplessPrepare()
  })
  eventUnlistenPromises.push(unsubGaplessFailed)

  // 后端自动切到下一首（Gapless 或 AutoMix）后的统一消费：结算由后端完成，
  // 前端只更新队列位置、当前歌曲与进度，并立即准备再下一首。
  const handleAutoAdvanced = (
    payload: { path: string; duration: number; position?: number; mode?: string },
    sourceLabel: string
  ) => {
    const { path, duration, mode } = payload
    const startAt =
      typeof payload.position === 'number' &&
      Number.isFinite(payload.position) &&
      payload.position > 0
        ? payload.position
        : 0
    const queueStore = usePlayQueueStore.getState()
    const queue = queueStore.queue
    const nextIndex = findGaplessNextIndex(queue, queueStore.currentIndex, path)
    const nextSong =
      nextIndex >= 0
        ? queue[nextIndex]
        : (useLibraryStore.getState().songs.find((s) => s.path === path) ?? null)
    if (!nextSong) {
      log('自动切歌失败', '队列中找不到下一首')
      return
    }
    log(sourceLabel, mode ? `${nextSong.title}（${mode}）` : nextSong.title)
    // S9-17：后端 advance_session 已统一结算上一首历史并为下一首计数；
    // 前端只消费后端结算事件（play_counted）更新内存，不再本地写历史/加计数。
    if (nextIndex >= 0) queueStore.setCurrentIndex(nextIndex)
    usePlayQueueStore.getState().setLastSongPath(nextSong.path)
    const nextDuration = duration > 0 ? duration : nextSong.duration
    backendLoaded = true
    resetGaplessPrepare()
    setPlayer({
      currentSong: nextSong,
      isPlaying: true,
      currentTime: startAt,
      duration: nextDuration,
    })
    updateMediaSession(nextSong)
    syncSystemMediaState()
    void prepareGaplessNext()
  }

  // Gapless：后端把预解码的下一首无缝接上（不会发 track_finished）
  const unsubGapless = listen<{ path: string; duration: number }>('gapless_advanced', (event) => {
    handleAutoAdvanced(event.payload, 'Gapless 无缝切歌')
  })
  eventUnlistenPromises.push(unsubGapless)

  // AutoMix：后端在重叠过渡中把下一首提升为当前曲目（标准版不注册该监听）
  const autoMixEvent = __APP_EDITION__ === 'pro' ? AUTOMIX_ADVANCED_EVENT : null
  if (autoMixEvent) {
    const { eventName, logLabel } = autoMixEvent
    const unsubAutoMix = listen<{
      path: string
      duration: number
      position?: number
      mode?: string
    }>(eventName, (event) => {
      handleAutoAdvanced(event.payload, logLabel)
    })
    eventUnlistenPromises.push(unsubAutoMix)
  }

  // S9-17：后端播放次数落库成功后的事件，前端只更新内存计数/最近播放。
  const unsubPlayCounted = listen<{ sessionId: number; path: string }>('play_counted', (event) => {
    const { path } = event.payload
    if (typeof path !== 'string' || !path) return
    if (externalSongPaths.has(path)) return
    useLibraryStore.getState().incrementPlayCount(path)
  })
  eventUnlistenPromises.push(unsubPlayCounted)

  // S9-17：后端播放历史落库成功后的事件，失效缓存让历史视图下次读取最新数据。
  const unsubPlayHistorySettled = listen<{
    sessionId: number
    path: string
    duration: number
    completed: boolean
  }>('play_history_settled', (event) => {
    const { path } = event.payload
    if (typeof path !== 'string' || !path) return
    resetPlayHistoryCache()
  })
  eventUnlistenPromises.push(unsubPlayHistorySettled)

  // 系统媒体键 / 控制中心 / 锁屏
  const unsubMediaControl = listen<{ action: string; position?: number }>(
    'media_control',
    (event) => {
      const { action, position } = event.payload
      const state = getPlayer()
      switch (action) {
        case 'play':
          if (!state.isPlaying) void resume()
          break
        case 'pause':
          if (state.isPlaying || getActivePlayLoad()) void pause()
          break
        case 'toggle':
          void togglePlay()
          break
        case 'stop':
          void stop()
          break
        case 'next':
          void playNext()
          break
        case 'previous':
          void playPrev()
          break
        case 'seek':
          if (typeof position === 'number' && Number.isFinite(position)) {
            void seek(position)
          }
          break
      }
    }
  )
  eventUnlistenPromises.push(unsubMediaControl)

  // 托盘菜单：播放/暂停、上一首、下一首
  const unsubTray = listen<{ action: string }>('tray_action', (event) => {
    const { action } = event.payload
    if (action === 'toggle') void togglePlay()
    else if (action === 'previous') void playPrev()
    else if (action === 'next') void playNext()
  })
  eventUnlistenPromises.push(unsubTray)

  // 文件关联 / 单实例转交：打开外部音频文件
  const unsubOpenFile = listen<{ paths: string[] }>('open_audio_file', (event) => {
    const paths = Array.isArray(event.payload?.paths) ? event.payload.paths : []
    if (paths.length > 0) void playExternalPaths(paths)
  })
  eventUnlistenPromises.push(unsubOpenFile)

  // 冷启动时后端暂存的待打开文件（在监听器注册后取走，避免竞态丢失）
  const takePending = api.takePendingOpenFiles
  if (typeof takePending === 'function') {
    void takePending()
      .then((paths) => {
        if (Array.isArray(paths) && paths.length > 0) {
          void playExternalPaths(paths)
        }
      })
      .catch(() => {})
  }

  log('事件监听器初始化完成')
}

export function cleanupEventListeners(): void {
  eventUnlistenPromises.forEach((p) => {
    p.then((fn) => fn()).catch(() => {})
  })
  eventUnlistenPromises = []
  eventListenersInitialized = false

  // 清理 mediaSession action handlers，避免销毁后仍持有 store 引用
  if ('mediaSession' in navigator && navigator.mediaSession) {
    navigator.mediaSession.setActionHandler('play', null)
    navigator.mediaSession.setActionHandler('pause', null)
    navigator.mediaSession.setActionHandler('previoustrack', null)
    navigator.mediaSession.setActionHandler('nexttrack', null)
    navigator.mediaSession.setActionHandler('seekto', null)
  }

  log('事件监听器已清理')
}

export function destroyPlayerSession(flushVolume: () => void, cancelVolume: () => void): void {
  // S9-17：播放历史由后端播放会话结算（应用退出由后端 RunEvent::Exit 结算并落盘），
  // 前端销毁不再写库，只清理本地状态并 flush 音量。
  // flush 待发送的音量到后端，避免 destroy 时丢失最后一次调节
  flushVolume()
  resetPlayerSessionState(cancelVolume)
  setPlayer({
    currentSong: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
  })
  log('播放器已销毁')
}
