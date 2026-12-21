import { create } from 'zustand'
import { listen } from '@tauri-apps/api/event'
import type { Song } from '../types'
import * as api from '../api/modules'
import {
  usePlayQueueStore,
  usePlayerSettingsStore,
  isSameTrackSet,
  isSameTrackOrder,
  QueueSource,
} from './playQueueStore'
import { useLibraryStore } from './libraryStore'
import { APP_CONFIG } from '../config'
import { albumKeyOfSong } from '../utils/albums'
import { songBelongsToArtist } from '../utils/artists'
import { playHistoryToSong } from '../utils/adapters'
import { debounce } from 'es-toolkit'
import { mutex } from 'async-mutex-lite'
import { useOperationLogStore } from './operationLogStore'
import { handleError } from '../utils/errorHandler'
import { toast } from 'sonner'

const log = (action: string, detail?: string, error?: string) => {
  useOperationLogStore.getState().log(action, detail, error)
}

const debouncedSetVolume = debounce(async (volume: number) => {
  try {
    await api.setVolume(volume)
  } catch (error) {
    log('设置音量失败', String(error))
  }
}, 100)

interface PlaybackProgressEvent {
  path: string
  position: number
  duration: number
}

interface PlayerStore {
  currentSong: Song | null
  isPlaying: boolean
  currentTime: number
  duration: number
  volume: number
  /** Gapless 预解码开关（从后端播放设置同步，设置页修改后调用 refreshPlaybackSettings） */
  gaplessEnabled: boolean

  playSong: (
    song: Song,
    queue?: Song[],
    source?: QueueSource,
    sourceKey?: string | null
  ) => Promise<void>
  playExternalPaths: (paths: string[]) => Promise<void>
  refreshPlaybackSettings: () => Promise<void>
  playSongAtIndex: (index: number) => Promise<void>
  togglePlay: () => Promise<void>
  pause: () => Promise<void>
  resume: () => Promise<void>
  stop: () => Promise<void>
  seek: (time: number) => Promise<void>
  setVolume: (volume: number) => Promise<void>
  playNext: () => Promise<void>
  playPrev: () => Promise<void>
  initMediaSession: () => void
  updateMediaSession: (song: Song) => void
  restoreLastSong: () => Promise<void>
  playRandomSong: () => Promise<void>
  initEventListeners: () => void
  cleanupEventListeners: () => void
  destroy: () => void
}

let animationFrameId: number | null = null
let lastUpdateTime = 0
let lastBackendSyncTime = 0
let eventListenersInitialized = false
let eventUnlistenPromises: Promise<() => void>[] = []
let currentPlayPath: string | null = null
let accumulatedPlayedMs = 0
let playOperationId = 0
// seek 操作专用 opId，避免并发 seek 互相不失效
let seekOpId = 0
let backendLoaded = false
// 进度推进的本地锚点：每帧按真实时间累加，而不是从被 100ms 节流的 store.currentTime
// 重新起算（那样每 100ms 只会前进一帧 delta，进度条以约 1/6 速度爬行）。
// 外部改变播放位置（播放/seek/后端校准）时由 startProgressTimer 或监听器重新对齐。
let progressAnchorTime = 0

// 冷启动整库加载的共享 Promise：App 的初始 loadData 发起 fetchSongs 时登记，
// restoreLastSong 需要整库数据时 await 同一个请求，避免「App 拉一遍 + 兜底再拉一遍」
// 把整库重复拉取（库越大越明显）。
let libraryLoadPromise: Promise<unknown> | null = null

// 外部文件（文件关联 / 右键打开，不在曲库中）
const externalSongPaths = new Set<string>()
// Gapless 前端预解码状态：key 避免重复请求，seq 单调递增（后端按 seq 丢弃过期请求）
let gaplessPrepareSeq = 0
let gaplessPreparedKey: string | null = null

function resetGaplessPrepare() {
  gaplessPreparedKey = null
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

/** 把当前播放状态同步给系统「正在播放」/ 锁屏控制中心（失败静默，不影响播放） */
function syncSystemMediaState() {
  const update = api.updateMediaControls
  if (typeof update !== 'function') return
  const state = usePlayerStore.getState()
  const song = state.currentSong
  if (!song) {
    const clear = api.clearMediaControls
    if (typeof clear === 'function') {
      void Promise.resolve(clear()).catch(() => {})
    }
    return
  }
  const duration = state.duration > 0 ? state.duration : song.duration > 0 ? song.duration : null
  void Promise.resolve(
    update({
      title: song.title,
      artist: song.artist || '',
      album: song.album || '',
      duration,
      position: state.currentTime,
      is_playing: state.isPlaying,
    })
  ).catch(() => {})
}

/**
 * 预解码下一首（Gapless）。只在播放中且开关开启时工作；
 * 同一「当前曲 + 下一首 + 模式」只发一次请求，切歌 / 暂停恢复 / seek 后重置。
 */
async function prepareGaplessNext() {
  const prepare = api.prepareNextSong
  if (typeof prepare !== 'function') return
  const state = usePlayerStore.getState()
  if (!state.gaplessEnabled || !state.isPlaying || !state.currentSong || !backendLoaded) return
  if (externalSongPaths.has(state.currentSong.path)) return
  const queueStore = usePlayQueueStore.getState()
  const { playMode } = usePlayerSettingsStore.getState().settings
  const next = queueStore.getNextSong(playMode)
  const nextPath = next && !externalSongPaths.has(next.path) ? next.path : null
  if (!nextPath) return
  const key = `${state.currentSong.path}|${nextPath}|${playMode}`
  if (key === gaplessPreparedKey) return
  gaplessPreparedKey = key
  const seq = ++gaplessPrepareSeq
  try {
    await prepare(nextPath, seq)
  } catch (e) {
    // 预解码失败不影响正常播放。保留 key，避免临近结尾时每条进度事件都重试；
    // 切歌 / 暂停恢复 / seek 会重置 key 并重新尝试。
    log('Gapless 预解码失败', e instanceof Error ? e.message : String(e))
  }
}

/**
 * 登记 App 启动时的整库加载 Promise（fetchSongs/liked/hidden 的 Promise.all）。
 * 仅由 App 调用；restoreLastSong 会复用同一请求而不是重复调用 api.getSongs()。
 */
export function trackInitialLibraryLoad<T>(promise: Promise<T>): Promise<T> {
  libraryLoadPromise = promise
  return promise
}

/**
 * 为 restoreLastSong 获取整库歌曲数据，优先复用 libraryStore 以避免重复 api.getSongs()：
 * - 已有数据 → 直接复用，零请求；
 * - 数据为空但有 App 登记的整库加载 Promise → await 同一请求后再读，既不会把
 *   「首次加载尚未完成」误判成「曲库为空」，也不会额外发请求；
 * - 无在途加载（单测/异常路径）或整库加载失败 → 直连 api.getSongs() 兜底，保证数据可用。
 */
async function getSongsForRestore(): Promise<Song[]> {
  const cached = useLibraryStore.getState().songs
  if (cached.length > 0) return cached
  if (libraryLoadPromise) {
    try {
      await libraryLoadPromise
    } catch (e) {
      log('整库加载失败', e instanceof Error ? e.message : String(e))
    }
    const state = useLibraryStore.getState()
    // 加载成功（含已确认的空库）→ 复用其结果；加载失败（error 仍在）→ 落回直连兜底
    if (state.songs.length > 0 || !state.error) return state.songs
  }
  return api.getSongs()
}

async function getHiddenSetForQueue(): Promise<Set<string>> {
  const cached = useLibraryStore.getState().hiddenPaths
  if (cached.size > 0) return cached
  if (typeof api.getHiddenPaths !== 'function') return cached
  try {
    return new Set(await api.getHiddenPaths())
  } catch (e) {
    log('读取隐藏列表失败', e instanceof Error ? e.message : String(e))
    return cached
  }
}

/**
 * 按队列来源与上下文重建歌曲列表（恢复旧版本队列 / 清空队列后随机播放共用）。
 * 隐藏歌曲不进入队列，与各视图展示口径一致。
 */
async function loadQueueSongsForSource(
  source: QueueSource,
  sourceKey: string | null | undefined
): Promise<{ songs: Song[]; source: QueueSource; sourceKey: string | null }> {
  const [allSongs, hiddenSet] = await Promise.all([getSongsForRestore(), getHiddenSetForQueue()])
  const visible = allSongs.filter((s) => !hiddenSet.has(s.path))

  if (source === 'liked') {
    try {
      const likedSongs = (await api.getLikedSongs())?.songs ?? []
      const liked = likedSongs.filter((s) => !hiddenSet.has(s.path))
      if (liked.length > 0) return { songs: liked, source: 'liked', sourceKey: null }
    } catch (e) {
      log('加载喜欢列表失败', e instanceof Error ? e.message : String(e))
    }
  } else if (source === 'hidden') {
    const hiddenSongs = allSongs.filter((s) => hiddenSet.has(s.path))
    if (hiddenSongs.length > 0) return { songs: hiddenSongs, source: 'hidden', sourceKey: null }
  } else if (source === 'playlist' && sourceKey) {
    try {
      const playlistSongs = await api.getPlaylistSongs(sourceKey)
      const filtered = playlistSongs.filter((s) => !hiddenSet.has(s.path))
      if (filtered.length > 0) {
        return { songs: filtered, source: 'playlist', sourceKey }
      }
    } catch (e) {
      log('加载歌单队列失败', e instanceof Error ? e.message : String(e))
    }
  } else if (source === 'album' && sourceKey) {
    const albumSongs = visible.filter((s) => albumKeyOfSong(s) === sourceKey)
    if (albumSongs.length > 0) return { songs: albumSongs, source: 'album', sourceKey }
  } else if (source === 'artist' && sourceKey) {
    const artistSongs = visible.filter((s) => songBelongsToArtist(s, sourceKey))
    if (artistSongs.length > 0) return { songs: artistSongs, source: 'artist', sourceKey }
  } else if (source === 'history' && typeof api.getPlayHistory === 'function') {
    try {
      const history = await api.getPlayHistory(APP_CONFIG.ui.historyFetchLimit)
      const historySongs = history.map(playHistoryToSong).filter((s) => !hiddenSet.has(s.path))
      if (historySongs.length > 0) {
        return { songs: historySongs, source: 'history', sourceKey: null }
      }
    } catch (e) {
      log('加载播放历史队列失败', e instanceof Error ? e.message : String(e))
    }
  }

  if (visible.length > 0) return { songs: visible, source: 'local', sourceKey: null }
  return { songs: allSongs, source: 'local', sourceKey: null }
}

function resetModuleState() {
  stopProgressTimer()
  eventUnlistenPromises.forEach((p) => {
    p.then((fn) => fn()).catch(() => {})
  })
  eventUnlistenPromises = []
  eventListenersInitialized = false
  currentPlayPath = null
  accumulatedPlayedMs = 0
  playOperationId = 0
  seekOpId = 0
  backendLoaded = false
  libraryLoadPromise = null
  lastUpdateTime = 0
  lastBackendSyncTime = 0
  lastSetStateTime = 0
  progressAnchorTime = 0
  externalSongPaths.clear()
  gaplessPrepareSeq = 0
  gaplessPreparedKey = null
  debouncedSetVolume.cancel()
}

async function finalizePlayHistory(completed: boolean) {
  const path = currentPlayPath
  if (!path) return
  // 立即快照并清空，避免并发调用（如 playSongInternal 连续触发）重复记录同一首歌
  const elapsed = Math.floor(accumulatedPlayedMs / 1000)
  currentPlayPath = null
  accumulatedPlayedMs = 0
  // 外部打开的文件不在曲库中，跳过历史写入（后端无对应歌曲外键）
  if (externalSongPaths.has(path)) return
  const addHistory = api.addPlayHistory
  if (typeof addHistory !== 'function') return
  // addPlayHistory 串行执行，保证历史记录写入顺序
  await mutex('play-history', async () => {
    try {
      await addHistory(path, elapsed, completed)
    } catch (e) {
      handleError(e, '记录播放历史')
    }
  })
}

// M3 优化：setState 节流到 100ms（10fps），与 ProgressBar 内部节流对齐
// rAF 仍保持 60fps 计算 accumulatedPlayedMs（播放历史精度），但 setState 频率降 6 倍
let lastSetStateTime = 0
const SET_STATE_INTERVAL_MS = 100

function updateProgress() {
  const store = usePlayerStore.getState()
  if (!store.isPlaying || !store.currentSong) {
    animationFrameId = null
    return
  }

  const now = performance.now()
  const delta = (now - lastUpdateTime) / 1000
  lastUpdateTime = now

  accumulatedPlayedMs += delta * 1000

  // 以本地锚点累加真实时间。store.currentTime 每 100ms 才更新一次，
  // 若每帧用 `store.currentTime + delta` 计算，两次 setState 之间的帧都在
  // 重复「上次落盘值 + 一帧」，进度每 100ms 只前进约 16ms（约 1/6 速度），
  // 只能靠后端每 250ms 的进度事件强行拉回，表现为进度条一顿一顿地跳。
  progressAnchorTime += delta
  const newTime = progressAnchorTime
  // `||` 而非 `??`：duration 为 0 表示「未知」，应回退到歌曲元数据里的时长
  const maxTime = store.duration || store.currentSong.duration || 0

  if (maxTime <= 0) {
    // 时长未知（元数据提取失败但文件可解码，duration 记为 0.0）：
    // 此时推进 currentTime 无意义，必须停止调度而不是继续 rAF 自旋
    // （原实现每帧重新 requestAnimationFrame 却从不 setState，导致 60fps 空转
    //   且 accumulatedPlayedMs 无界累加）。
    // 后端 playback_progress 事件仍会更新 currentTime，并在 duration 变为已知时
    // 由监听器重新启动本循环，因此不会丢失进度与 track_finished。
    animationFrameId = null
    return
  }

  if (newTime >= maxTime) {
    animationFrameId = null
    progressAnchorTime = maxTime
    usePlayerStore.setState({ currentTime: maxTime })
  } else {
    // 节流 setState：100ms 才通知订阅者，减少 83% 的 store 通知开销
    if (now - lastSetStateTime >= SET_STATE_INTERVAL_MS) {
      lastSetStateTime = now
      usePlayerStore.setState({ currentTime: newTime })
    }
    animationFrameId = requestAnimationFrame(updateProgress)
  }
}

function startProgressTimer() {
  if (animationFrameId !== null) return

  // 每次启动都以当前 state 为锚点：调用方（播放/seek/后端校准）刚更新过 currentTime
  progressAnchorTime = usePlayerStore.getState().currentTime
  lastUpdateTime = performance.now()
  animationFrameId = requestAnimationFrame(updateProgress)
}

function stopProgressTimer() {
  if (animationFrameId !== null) {
    cancelAnimationFrame(animationFrameId)
    animationFrameId = null
  }
}

async function playSongInternal(song: Song, logAction: string): Promise<boolean | undefined> {
  const opId = ++playOperationId
  log(logAction, song.title)

  const isExternal = externalSongPaths.has(song.path)
  try {
    if (isExternal) {
      const playExternal = api.playExternalFile
      if (typeof playExternal !== 'function') throw new Error('当前环境不支持播放外部文件')
      await playExternal(song.path)
    } else {
      await api.playSong(song.path)
    }
    // 后端 play_song 成功时已递增 play_counts；这里只同步内存里的次数，不做额外查询
    if (!isExternal) useLibraryStore.getState().incrementPlayCount(song.path)
    if (opId !== playOperationId) return
    // 切歌成功后再结算上一首的播放历史。此前在调用 api.playSong 之前就结算，
    // 而解码失败/越权时后端会保留上一首继续播放（旧 handle 未被动过）——
    // 提前结算会把上一首的累计时长截断，后续继续播放的时段也不再计入历史。
    await finalizePlayHistory(false)
    if (opId !== playOperationId) return
    backendLoaded = true

    log('播放成功', song.title)
    usePlayerStore.setState({
      currentSong: song,
      isPlaying: true,
      currentTime: 0,
      duration: song.duration,
    })
    usePlayQueueStore.getState().setLastSongPath(song.path)
    lastUpdateTime = performance.now()
    currentPlayPath = song.path
    startProgressTimer()

    usePlayerStore.getState().updateMediaSession(song)
    resetGaplessPrepare()
    syncSystemMediaState()
    void prepareGaplessNext()
    return true
  } catch (error) {
    if (opId !== playOperationId) return
    handleError(error, '播放歌曲')
    log('播放失败', String(error))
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

function restoreQueue(snapshot: QueueSnapshot) {
  usePlayQueueStore.setState(snapshot)
}

export const usePlayerStore = create<PlayerStore>((set, get) => ({
  currentSong: null,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  volume: usePlayerSettingsStore.getState().settings.volume,
  gaplessEnabled: true,

  refreshPlaybackSettings: async () => {
    const read = api.getPlaybackSettings
    if (typeof read !== 'function') return
    try {
      const settings = await read()
      set({ gaplessEnabled: settings.gapless })
      // 播放选项（Gapless / ReplayGain）或输出设备变化后，后端已清空预解码 / 调度，
      // 这里统一重置 key 并在播放中重新预解码下一首
      resetGaplessPrepare()
      if (get().isPlaying) void prepareGaplessNext()
    } catch (e) {
      log('读取播放设置失败', e instanceof Error ? e.message : String(e))
    }
  },

  playExternalPaths: async (paths) => {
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
  },

  playSong: async (song, queue, source = 'local', sourceKey = null) => {
    const snapshot = snapshotQueue()
    const queueStore = usePlayQueueStore.getState()

    if (queue && queue.length > 0) {
      const startIndex = queue.findIndex((s) => s.path === song.path)
      const targetIndex = startIndex >= 0 ? startIndex : 0
      const playMode = usePlayerSettingsStore.getState().settings.playMode
      const isRandomMode = playMode === 'shuffle' || playMode === 'hot'
      const sameSource =
        queueStore.queueSource === source && queueStore.queueSourceKey === sourceKey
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
  },

  playSongAtIndex: async (index) => {
    const queueStore = usePlayQueueStore.getState()
    const song = queueStore.queue[index]
    if (!song) return

    const snapshot = snapshotQueue()
    queueStore.setCurrentIndex(index)
    const ok = await playSongInternal(song, `播放列表项 ${index}`)
    if (ok === false) restoreQueue(snapshot)
  },

  togglePlay: async () => {
    const { isPlaying, currentSong } = get()

    log('点击播放/暂停', `当前状态: ${isPlaying ? '播放中' : '暂停中'}`)

    if (!currentSong) {
      const queueStore = usePlayQueueStore.getState()
      const firstQueueSong = queueStore.queue[0]
      if (firstQueueSong) {
        log('无当前歌曲', `从队列第一首开始: ${firstQueueSong.title}`)
        await get().playSongAtIndex(0)
        return
      }
      log('无当前歌曲', '播放随机歌曲')
      await get().playRandomSong()
      return
    }

    const opId = ++playOperationId

    try {
      if (isPlaying) {
        log('后台执行', 'pauseSong()')
        await api.pauseSong()
        if (opId !== playOperationId) return
        stopProgressTimer()
        set({ isPlaying: false })
        resetGaplessPrepare()
        syncSystemMediaState()
        log('暂停成功')
      } else {
        if (!backendLoaded) {
          log('后台执行', 'playSong() - 首次加载音频')
          await get().playSong(currentSong)
        } else {
          log('后台执行', 'resumeSong()')
          await api.resumeSong()
          if (opId !== playOperationId) return
          lastUpdateTime = performance.now()
          startProgressTimer()
          set({ isPlaying: true })
          resetGaplessPrepare()
          syncSystemMediaState()
          void prepareGaplessNext()
          log('恢复成功')
        }
      }
    } catch (error) {
      if (opId !== playOperationId) return
      log('操作失败', String(error))
      handleError(error, '播放切换')
    }
  },

  pause: async () => {
    if (!get().currentSong) return
    log('暂停播放')
    const opId = ++playOperationId
    try {
      await api.pauseSong()
      if (opId !== playOperationId) return
      log('后台执行', 'pauseSong()')
      stopProgressTimer()
      set({ isPlaying: false })
      resetGaplessPrepare()
      syncSystemMediaState()
    } catch (error) {
      if (opId !== playOperationId) return
      log('暂停失败', String(error))
      handleError(error, '暂停')
    }
  },

  resume: async () => {
    const opId = ++playOperationId
    const { currentSong } = get()
    if (!currentSong) {
      await get().playRandomSong()
      return
    }

    if (!backendLoaded) {
      log('后台执行', 'playSong() - resume时首次加载音频')
      await get().playSong(currentSong)
      return
    }

    log('恢复播放')

    try {
      await api.resumeSong()
      if (opId !== playOperationId) return
      log('后台执行', 'resumeSong()')
      lastUpdateTime = performance.now()
      startProgressTimer()
      set({ isPlaying: true })
      resetGaplessPrepare()
      syncSystemMediaState()
      void prepareGaplessNext()
    } catch (error) {
      if (opId !== playOperationId) return
      log('恢复失败', String(error))
      handleError(error, '恢复播放')
    }
  },

  stop: async () => {
    log('停止播放')
    ++playOperationId
    await finalizePlayHistory(false)
    try {
      await api.stopSong()
      backendLoaded = false
      log('后台执行', 'stopSong()')
      stopProgressTimer()
      progressAnchorTime = 0
      resetGaplessPrepare()
      set({ isPlaying: false, currentTime: 0 })
      syncSystemMediaState()
    } catch (error) {
      log('停止失败', String(error))
      handleError(error, '停止')
    }
  },

  seek: async (time) => {
    if (!get().currentSong) return
    // seek 专用 opId：并发 seek 互相失效；同时检查 playOperationId 应对切歌
    const opId = ++seekOpId
    const playOpId = playOperationId
    log('拖动进度条', `${time.toFixed(1)}s`)
    const prevTime = usePlayerStore.getState().currentTime
    try {
      await api.seekSong(time)
      // 切歌或更新的 seek 发生后放弃旧 seek 结果
      if (opId !== seekOpId || playOpId !== playOperationId) return
      log('后台执行', `seekSong(${time.toFixed(1)})`)
      stopProgressTimer()
      set({ currentTime: time })
      // 重置累计播放时长为 seek 位置，避免 seek 期间的时间差被错误计入
      accumulatedPlayedMs = time * 1000
      lastUpdateTime = performance.now()
      startProgressTimer()
      resetGaplessPrepare()
      syncSystemMediaState()
      void prepareGaplessNext()
    } catch (error) {
      if (opId !== seekOpId || playOpId !== playOperationId) return
      log('跳转失败', String(error))
      // 回滚到跳转前的位置
      set({ currentTime: prevTime })
      // seek 失败后若仍在播放，重启进度计时器
      if (usePlayerStore.getState().isPlaying) {
        lastUpdateTime = performance.now()
        startProgressTimer()
      }
    }
  },

  setVolume: async (volume) => {
    // 钳制到 [0, 1]，防止 UI 误传越界值到后端
    const clamped = Math.max(0, Math.min(1, volume))
    log('调节音量', `${Math.round(clamped * 100)}%`)
    usePlayerSettingsStore.getState().setVolume(clamped)
    set({ volume: clamped })
    debouncedSetVolume(clamped)
  },

  playNext: async () => {
    log('点击下一首')
    const queueStore = usePlayQueueStore.getState()
    const { playMode } = usePlayerSettingsStore.getState().settings

    if (playMode === 'loop') {
      const current = get().currentSong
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
  },

  playPrev: async () => {
    log('点击上一首')
    const queueStore = usePlayQueueStore.getState()
    const { playMode } = usePlayerSettingsStore.getState().settings

    // 符合 macOS Music / Spotify 习惯：播放超过 3s 时"上一首"先回到本曲开头，
    // 只有在开头几秒才真正跳到上一首
    if (get().currentTime > 3) {
      log('回退到开头', '播放进度>3s')
      await get().seek(0)
      return
    }

    if (playMode === 'loop') {
      const current = get().currentSong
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
  },

  initMediaSession: () => {
    if (!('mediaSession' in navigator) || !navigator.mediaSession) return

    navigator.mediaSession.setActionHandler('play', () => {
      get().togglePlay()
    })

    navigator.mediaSession.setActionHandler('pause', () => {
      get().pause()
    })

    navigator.mediaSession.setActionHandler('previoustrack', () => {
      get().playPrev()
    })

    navigator.mediaSession.setActionHandler('nexttrack', () => {
      get().playNext()
    })

    navigator.mediaSession.setActionHandler('seekto', (details: { seekTime?: number }) => {
      if (details.seekTime !== undefined) {
        get().seek(details.seekTime)
      }
    })
  },

  updateMediaSession: (song: Song) => {
    if (!('mediaSession' in navigator) || !navigator.mediaSession) return
    if (typeof MediaMetadata === 'undefined') return

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artist,
        album: song.album,
      })

      // duration 未知（0 / 非法值）时跳过 setPositionState：
      // 规范要求 duration 为正数，传 0 在部分 WebView 会抛 TypeError，
      // 导致每次切到未知时长歌曲都弹一次错误 toast
      if (Number.isFinite(song.duration) && song.duration > 0) {
        navigator.mediaSession.setPositionState?.({
          duration: song.duration,
          position: 0,
        })
      }
    } catch (e) {
      handleError(e, '更新MediaSession')
    }
  },

  restoreLastSong: async () => {
    // 记录恢复开始时的 opId，用于检测用户是否在恢复期间已开始播放
    const initialOpId = playOperationId
    const isStillInitial = () => playOperationId === initialOpId

    const queueStore = usePlayQueueStore.getState()
    const {
      lastSongPath,
      queueSource,
      queueSourceKey,
      queue: persistedQueue,
      originalQueue: persistedOriginalQueue,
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
            set({
              currentSong: songs[songIndex],
              currentTime: 0,
              duration: songs[songIndex].duration,
              isPlaying: false,
            })
            get().updateMediaSession(songs[songIndex])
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
        const restoredQueue = persistedQueue
          .map((s) => byPath.get(s.path))
          .filter((s): s is Song => Boolean(s))
        const restoredOriginal = persistedOriginalQueue
          .map((s) => byPath.get(s.path))
          .filter((s): s is Song => Boolean(s))
        const restoredIndex = restoredQueue.findIndex((s) => s.path === lastSongPath)
        if (restoredIndex >= 0) {
          usePlayQueueStore.setState({
            queue: restoredQueue,
            originalQueue: restoredOriginal.length > 0 ? restoredOriginal : restoredQueue,
            currentIndex: restoredIndex,
            queueSource,
            queueSourceKey,
            lastSongPath,
          })
          const song = restoredQueue[restoredIndex]
          set({
            currentSong: song,
            currentTime: 0,
            duration: song.duration,
            isPlaying: false,
          })
          get().updateMediaSession(song)
          log('恢复播放队列', song.title)
          return
        }
      }

      // 旧版本没有队列快照，或快照中的歌曲已被移出曲库：按来源与上下文重建
      const { songs, source, sourceKey } = await loadQueueSongsForSource(
        queueSource,
        queueSourceKey
      )

      if (!isStillInitial()) return // 用户已开始播放，放弃恢复

      const songIndex = songs.findIndex((s) => s.path === lastSongPath)
      if (songIndex >= 0) {
        const song = songs[songIndex]
        queueStore.setQueue(songs, songIndex, source, sourceKey)
        set({ currentSong: song, currentTime: 0, duration: song.duration, isPlaying: false })
        get().updateMediaSession(song)
        log('恢复歌曲(仅本地状态)', song.title)
      } else {
        log('上次歌曲未找到', '仅恢复本地状态')
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '恢复上次歌曲失败'
      log('恢复上次歌曲失败', message)
    }
  },

  playRandomSong: async () => {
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

    const randomIndex = Math.floor(Math.random() * songs.length)
    const song = songs[randomIndex]

    const snapshot = snapshotQueue()
    queueStore.setQueue(songs, randomIndex, source, sourceKey)
    const ok = await playSongInternal(song, '随机播放')
    if (ok === false) restoreQueue(snapshot)
  },

  initEventListeners: () => {
    if (eventListenersInitialized) return
    eventListenersInitialized = true

    const unsubProgress = listen<PlaybackProgressEvent>('playback_progress', (event) => {
      const { position, duration } = event.payload
      const store = usePlayerStore.getState()

      if (store.isPlaying && store.currentSong) {
        const now = performance.now()
        const gap = Math.abs(position - store.currentTime)
        // rAF 是主要进度来源，后端仅作漂移校准：
        // - gap > 0.3s：偏差过大，强制同步
        // - 每 3s 定期校准一次，防止 rAF 累积漂移
        const shouldSync = gap > 0.3 || now - lastBackendSyncTime > 3000

        if (shouldSync) {
          lastUpdateTime = now
          lastBackendSyncTime = now
          // 后端校准后同步本地锚点，否则下一帧会把旧锚点 + delta 写回，覆盖校准值
          progressAnchorTime = position
          if (duration > 0) {
            set({ currentTime: position, duration })
          } else {
            set({ currentTime: position })
          }
        } else if (duration > 0 && duration !== store.duration) {
          set({ duration })
        }

        // duration 由未知(0)变为已知时，恢复 rAF 平滑推进
        // （updateProgress 在 maxTime<=0 时会停止调度，见其内注释）
        if (duration > 0) {
          startProgressTimer()
        }

        // 临近结尾兜底触发 Gapless 预解码（队列 / 播放模式中途变化时也能补上；
        // prepareGaplessNext 内部按 key 去重，不会高频请求）
        const effectiveDuration = duration > 0 ? duration : store.duration
        if (
          usePlayerStore.getState().gaplessEnabled &&
          effectiveDuration > 0 &&
          effectiveDuration - position <= 4 &&
          effectiveDuration - position >= -0.5
        ) {
          void prepareGaplessNext()
        }
      }
    })
    eventUnlistenPromises.push(unsubProgress)

    const unsubFinished = listen('track_finished', async () => {
      const pathToFinish = usePlayerStore.getState().currentSong?.path
      // 捕获 await 前的 opId，await 后若变化说明用户已主动切歌，放弃自动推进
      const playOpIdBeforeAwait = playOperationId
      log('歌曲播放完成')
      stopProgressTimer()
      resetGaplessPrepare()
      // 立即标记为非播放状态：后端已重置 state，前端需同步，
      // 避免 playNext 失败/队列空时 UI 残留"播放中"
      set({ isPlaying: false })
      syncSystemMediaState()
      // 重置 backendLoaded：后端 track 已结束（state=Stopped），
      // 若不重置，playNext 失败后用户点 togglePlay 会走 resume 分支，
      // 后端 resume() 在 Stopped 态静默返回 Ok 但不播放，导致 UI 显示"播放中"但无声音
      backendLoaded = false
      await finalizePlayHistory(true)
      // 仅当当前歌曲未在 finalize 期间被用户主动切换时才自动推进
      const curPath = usePlayerStore.getState().currentSong?.path
      if (curPath === pathToFinish && playOpIdBeforeAwait === playOperationId) {
        ++playOperationId
        usePlayerStore.getState().playNext()
      }
    })
    eventUnlistenPromises.push(unsubFinished)

    // 监听音频输出流故障，同步前端状态
    const unsubError = listen('playback_error', () => {
      log('音频输出流故障，重置播放状态')
      stopProgressTimer()
      backendLoaded = false
      resetGaplessPrepare()
      // 记录出错歌曲的播放历史并重置 currentPlayPath/accumulatedPlayedMs，
      // 避免残留时长污染下一首的历史记录
      void finalizePlayHistory(false)
      // 重置 currentSong 避免播放失败后 UI 残留失败歌曲，
      // 防止用户点击播放重复触发同一首歌的失败循环
      set({ isPlaying: false, currentTime: 0, currentSong: null, duration: 0 })
      syncSystemMediaState()
    })
    eventUnlistenPromises.push(unsubError)

    // Gapless：后端把预解码的下一首无缝接上（不会发 track_finished）
    const unsubGapless = listen<{ path: string; duration: number }>('gapless_advanced', (event) => {
      const { path, duration } = event.payload
      const queueStore = usePlayQueueStore.getState()
      const queue = queueStore.queue
      const start = queueStore.currentIndex
      let nextIndex = -1
      for (let offset = 1; offset <= queue.length; offset++) {
        const idx = (start + offset) % queue.length
        if (queue[idx]?.path === path) {
          nextIndex = idx
          break
        }
      }
      if (nextIndex < 0) nextIndex = queue.findIndex((s) => s.path === path)
      const nextSong =
        nextIndex >= 0
          ? queue[nextIndex]
          : (useLibraryStore.getState().songs.find((s) => s.path === path) ?? null)
      if (!nextSong) {
        log('Gapless 切歌失败', '队列中找不到下一首')
        return
      }
      log('Gapless 无缝切歌', nextSong.title)
      // 上一首按完整播放结算（finalizePlayHistory 同步快照并清空当前路径）
      const historyDone = finalizePlayHistory(true)
      if (nextIndex >= 0) queueStore.setCurrentIndex(nextIndex)
      if (!externalSongPaths.has(nextSong.path)) {
        useLibraryStore.getState().incrementPlayCount(nextSong.path)
      }
      usePlayQueueStore.getState().setLastSongPath(nextSong.path)
      const nextDuration = duration > 0 ? duration : nextSong.duration
      backendLoaded = true
      currentPlayPath = nextSong.path
      accumulatedPlayedMs = 0
      progressAnchorTime = 0
      lastUpdateTime = performance.now()
      lastBackendSyncTime = lastUpdateTime
      // 切歌瞬间重新计时进度节流窗口，避免上一首残留的 lastSetStateTime
      // 让新曲在下一帧就写入非零 currentTime。
      lastSetStateTime = lastUpdateTime
      resetGaplessPrepare()
      usePlayerStore.setState({
        currentSong: nextSong,
        isPlaying: true,
        currentTime: 0,
        duration: nextDuration,
      })
      usePlayerStore.getState().updateMediaSession(nextSong)
      syncSystemMediaState()
      startProgressTimer()
      void prepareGaplessNext()
      void historyDone
    })
    eventUnlistenPromises.push(unsubGapless)

    // 系统媒体键 / 控制中心 / 锁屏
    const unsubMediaControl = listen<{ action: string; position?: number }>(
      'media_control',
      (event) => {
        const { action, position } = event.payload
        const state = usePlayerStore.getState()
        switch (action) {
          case 'play':
            if (!state.isPlaying) void state.resume()
            break
          case 'pause':
            if (state.isPlaying) void state.pause()
            break
          case 'toggle':
            void state.togglePlay()
            break
          case 'stop':
            void state.stop()
            break
          case 'next':
            void state.playNext()
            break
          case 'previous':
            void state.playPrev()
            break
          case 'seek':
            if (typeof position === 'number' && Number.isFinite(position)) {
              void state.seek(position)
            }
            break
        }
      }
    )
    eventUnlistenPromises.push(unsubMediaControl)

    // 托盘菜单：播放/暂停、上一首、下一首
    const unsubTray = listen<{ action: string }>('tray_action', (event) => {
      const { action } = event.payload
      const state = usePlayerStore.getState()
      if (action === 'toggle') void state.togglePlay()
      else if (action === 'previous') void state.playPrev()
      else if (action === 'next') void state.playNext()
    })
    eventUnlistenPromises.push(unsubTray)

    // 文件关联 / 单实例转交：打开外部音频文件
    const unsubOpenFile = listen<{ paths: string[] }>('open_audio_file', (event) => {
      const paths = Array.isArray(event.payload?.paths) ? event.payload.paths : []
      if (paths.length > 0) void usePlayerStore.getState().playExternalPaths(paths)
    })
    eventUnlistenPromises.push(unsubOpenFile)

    // 冷启动时后端暂存的待打开文件（在监听器注册后取走，避免竞态丢失）
    const takePending = api.takePendingOpenFiles
    if (typeof takePending === 'function') {
      void takePending()
        .then((paths) => {
          if (Array.isArray(paths) && paths.length > 0) {
            void usePlayerStore.getState().playExternalPaths(paths)
          }
        })
        .catch(() => {})
    }

    log('事件监听器初始化完成')
  },

  cleanupEventListeners: () => {
    eventUnlistenPromises.forEach((p) => {
      p.then((fn) => fn()).catch(() => {})
    })
    eventUnlistenPromises = []
    eventListenersInitialized = false

    if (animationFrameId !== null) {
      cancelAnimationFrame(animationFrameId)
      animationFrameId = null
    }

    // 清理 mediaSession action handlers，避免销毁后仍持有 store 引用
    if ('mediaSession' in navigator && navigator.mediaSession) {
      navigator.mediaSession.setActionHandler('play', null)
      navigator.mediaSession.setActionHandler('pause', null)
      navigator.mediaSession.setActionHandler('previoustrack', null)
      navigator.mediaSession.setActionHandler('nexttrack', null)
      navigator.mediaSession.setActionHandler('seekto', null)
    }

    log('事件监听器已清理')
  },

  destroy: () => {
    // 销毁前尝试保存播放历史（fire-and-forget，HMR/app关闭时无法 await）
    // finalizePlayHistory 内部已捕获 path/elapsed 快照，即使 currentPlayPath 随后被重置也能正确记录
    finalizePlayHistory(false)
    // flush 待发送的音量到后端，避免 destroy 时丢失最后一次调节
    debouncedSetVolume.flush()
    resetModuleState()
    set({
      currentSong: null,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
    })
    log('播放器已销毁')
  },
}))

// Vite HMR 热更新时重置模块级状态，避免旧状态泄漏
if ((import.meta as unknown as { hot?: { dispose: (cb: () => void) => void } }).hot) {
  ;(import.meta as unknown as { hot: { dispose: (cb: () => void) => void } }).hot.dispose(() => {
    resetModuleState()
  })
}
