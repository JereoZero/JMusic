import { create } from 'zustand'
import { listen } from '@tauri-apps/api/event'
import type { Song } from '../types'
import * as api from '../api/modules'
import {
  usePlayQueueStore,
  usePlayerSettingsStore,
  onQueueEdit,
  registerQueuePlayerBridge,
  QueueSource,
} from './playQueueStore'
import {
  isSameTrackSet,
  findGaplessNextIndex,
  isSameTrackOrder,
  pickRandomIndex,
} from '../utils/playQueue'
import { useLibraryStore } from './libraryStore'
import { APP_CONFIG } from '../config'
import { albumKeyOfSong } from '../utils/albums'
import { songBelongsToArtist } from '../utils/artists'
import { playHistoryToSong } from '../utils/adapters'
import { resetPlayHistoryCache } from '../utils/playHistoryCache'
import { debounce } from 'es-toolkit'
import { useOperationLogStore, type OperationLogMeta } from './operationLogStore'
import { handleError } from '../utils/errorHandler'
import { toast } from 'sonner'

const log = (action: string, detail?: string, error?: string, meta?: OperationLogMeta) => {
  useOperationLogStore.getState().log(action, detail, error, meta)
}

const debouncedSetVolume = debounce(async (volume: number) => {
  try {
    await api.setVolume(volume)
  } catch (error) {
    log('设置音量失败', String(error))
  }
}, 100)

// 音量滑块/滚轮会连续触发：400ms 内只记录最终值，避免刷屏
const debouncedLogVolume = debounce((volume: number, songTitle: string) => {
  const volumePct = Math.round(volume * 100)
  log('调节音量', `${volumePct}%`, undefined, {
    fields: { volumePct, song: songTitle || undefined },
  })
}, 400)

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
  /** 删除/清空当前曲：同步落定为未加载后端（避免窗口内走 resumeSong 恢复旧曲），再异步停止后端；旧回写受 opId 代际守卫 */
  releaseCurrent: (nextSong: Song | null) => void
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

// 冷启动整库加载的共享 Promise：App 的初始 loadData 发起 fetchSongs 时登记，
// restoreLastSong 需要整库数据时 await 同一个请求，避免「App 拉一遍 + 兜底再拉一遍」
// 把整库重复拉取（库越大越明显）。
let libraryLoadPromise: Promise<unknown> | null = null

// 外部文件（文件关联 / 右键打开，不在曲库中）
const externalSongPaths = new Set<string>()
// Gapless 前端预解码状态：key 避免重复请求，seq 单调递增（后端按 seq 丢弃过期请求）
let gaplessPrepareSeq = 0
let gaplessPreparedKey: string | null = null
// 队列变更订阅去重签名
let lastQueueSignature: string | null = null

function resetGaplessPrepare() {
  gaplessPreparedKey = null
}

/** 队列内容 / 播放模式的派生签名：路径序列 + 模式，用于去重连续触发的队列变更 */
function queueChangeSignature(): string {
  const q = usePlayQueueStore.getState()
  const mode = usePlayerSettingsStore.getState().settings.playMode
  return `${q.queue.map((s) => s.path).join('\u0001')}\u0001${mode}`
}

/**
 * 作废前端 gapless 准备状态并通知后端撤销已 prepare/scheduled 的下一首。
 * seq 单调递增：旧在途请求晚到时后端按 seq 忽略，不会覆盖新准备（衔接 D6 #214）。
 */
function invalidateGaplessBackend() {
  gaplessPreparedKey = null
  const prepare = api.prepareNextSong
  if (typeof prepare !== 'function') return
  const seq = ++gaplessPrepareSeq
  void Promise.resolve(prepare(null, seq)).catch(() => {})
}

/**
 * 队列编辑 / 模式切换后的统一同步：先撤销后端旧准备；
 * 若仍在播放且新队列有下一首，再按新 next 重新预解码。
 * 签名未变化（无效操作 / 重复触发）时直接返回，避免 IPC 风暴。
 */
function syncGaplessAfterQueueChange() {
  const sig = queueChangeSignature()
  if (sig === lastQueueSignature) return
  lastQueueSignature = sig
  invalidateGaplessBackend()
  const state = usePlayerStore.getState()
  if (state.gaplessEnabled && state.isPlaying && state.currentSong && backendLoaded) {
    void prepareGaplessNext()
  }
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

// 当前歌曲的系统「正在播放」封面（base64）。由 coverStore 加载完成后写入，
// 只在路径与当前曲一致时随元信息一起发送，避免切歌瞬间沿用上一首封面。
let systemMediaArtworkPath: string | null = null
let systemMediaArtworkCover: string | null = null

export function setSystemMediaArtwork(path: string | null, cover: string | null): void {
  // 迟到的旧歌封面请求不能覆盖当前曲封面（快速切歌时 coverStore 仍可能有旧回调）
  const currentPath = usePlayerStore.getState().currentSong?.path ?? null
  if (path !== null && path !== currentPath) return
  if (systemMediaArtworkPath === path && systemMediaArtworkCover === cover) return
  systemMediaArtworkPath = path
  systemMediaArtworkCover = cover
  syncSystemMediaState()
}

/** 把当前播放状态同步给系统「正在播放」/ 锁屏控制中心（失败静默，不影响播放） */
function syncSystemMediaState() {
  const update = api.updateMediaControls
  const syncMenuTitle = api.setNowPlayingTitle
  const state = usePlayerStore.getState()
  const song = state.currentSong
  if (typeof syncMenuTitle === 'function') {
    void Promise.resolve(syncMenuTitle(song?.title ?? '')).catch(() => {})
  }
  if (typeof update !== 'function') return
  if (!song) {
    const clear = api.clearMediaControls
    if (typeof clear === 'function') {
      void Promise.resolve(clear()).catch(() => {})
    }
    return
  }
  const duration = state.duration > 0 ? state.duration : song.duration > 0 ? song.duration : null
  const artwork =
    systemMediaArtworkPath === song.path && systemMediaArtworkCover
      ? systemMediaArtworkCover
      : undefined
  void Promise.resolve(
    update({
      title: song.title,
      artist: song.artist || '',
      album: song.album || '',
      duration,
      position: state.currentTime,
      is_playing: state.isPlaying,
      artwork_base64: artwork,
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
  let state = useLibraryStore.getState()
  // 已同步过就复用结果：空集合也是有效结果，不能用 size > 0 判断是否加载过
  if (state.hiddenPathsLoaded) return state.hiddenPaths
  // 冷启动 App 已登记整库加载（含 fetchHiddenPaths）；恢复队列时等同一个 Promise，
  // 避免隐藏列表为空时在初始请求之外再发一次 get_hidden_paths
  if (libraryLoadPromise) {
    try {
      await libraryLoadPromise
    } catch (e) {
      log('等待整库加载失败', e instanceof Error ? e.message : String(e))
    }
    state = useLibraryStore.getState()
    if (state.hiddenPathsLoaded) return state.hiddenPaths
  }
  if (typeof api.getHiddenPaths !== 'function') return state.hiddenPaths
  try {
    return new Set(await api.getHiddenPaths())
  } catch (e) {
    log('读取隐藏列表失败', e instanceof Error ? e.message : String(e))
    return state.hiddenPaths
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
  libraryLoadPromise = null
  externalSongPaths.clear()
  gaplessPrepareSeq = 0
  gaplessPreparedKey = null
  lastQueueSignature = null
  systemMediaArtworkPath = null
  systemMediaArtworkCover = null
  debouncedSetVolume.cancel()
}

/**
 * stop / releaseCurrent 共用的后端停止收尾：
 * 调用 stopSong（S9-17：历史由后端播放会话统一结算）→ 仅当本次 opId 仍是最新播放操作时回写未播放态。
 * 调用方负责先递增 playOperationId 并按需同步落定 currentSong / backendLoaded，
 * 确保等待期间的新播放/切歌不会被旧停止流程覆盖。
 */
async function stopBackendForOp(opId: number): Promise<void> {
  try {
    await api.stopSong()
    if (opId !== playOperationId) return
    backendLoaded = false
    resetGaplessPrepare()
    usePlayerStore.setState({ isPlaying: false, currentTime: 0 })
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
      await playExternal(song.path)
    } else {
      await api.playSong(song.path)
    }
    // S9-17：播放次数与历史统一由后端结算并通过事件更新，前端不再直接写库/加内存计数。
    if (opId !== playOperationId) return
    // 加载期间用户已请求暂停：此时后端的 pending pause 可能早于本次 play_song 领号而
    // 没登记上，补发一次 pause_song 确保提交落定为暂停；等待期间用户若又点播放，
    // 重新读取 pendingLoad.pauseRequested 按最新意图提交。
    if (pendingLoad.pauseRequested) {
      log('加载完成', '按加载中暂停意图暂停', undefined, { fields: songFields })
      try {
        await api.pauseSong()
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
    usePlayerStore.setState({
      currentSong: song,
      isPlaying: !startPaused,
      currentTime: 0,
      duration: song.duration,
    })
    usePlayQueueStore.getState().setLastSongPath(song.path)

    usePlayerStore.getState().updateMediaSession(song)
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
    const activeLoad = getActivePlayLoad()
    if (activeLoad) {
      activeLoad.pauseRequested = !activeLoad.pauseRequested
      const shouldPause = activeLoad.pauseRequested
      log('点击播放/暂停', shouldPause ? '加载中：登记暂停意图' : '加载中：恢复加载意图')
      try {
        if (shouldPause) {
          await api.pauseSong()
          if (getActivePlayLoad() === activeLoad && activeLoad.pauseRequested) {
            set({ isPlaying: false })
            resetGaplessPrepare()
            syncSystemMediaState()
          }
        } else {
          await api.resumeSong()
        }
      } catch (error) {
        log('操作失败', String(error))
        handleError(error, '播放切换')
      }
      return
    }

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
        set({ isPlaying: false })
        resetGaplessPrepare()
        syncSystemMediaState()
        log('暂停成功', undefined, undefined, {
          fields: { path: usePlayerStore.getState().currentSong?.path },
        })
      } else {
        if (!backendLoaded) {
          log('后台执行', 'playSong() - 首次加载音频')
          await get().playSong(currentSong)
        } else {
          log('后台执行', 'resumeSong()')
          await api.resumeSong()
          if (opId !== playOperationId) return
          set({ isPlaying: true })
          resetGaplessPrepare()
          syncSystemMediaState()
          void prepareGaplessNext()
          log('恢复成功', undefined, undefined, {
            fields: { path: usePlayerStore.getState().currentSong?.path },
          })
        }
      }
    } catch (error) {
      if (opId !== playOperationId) return
      log('操作失败', String(error))
      handleError(error, '播放切换')
    }
  },

  pause: async () => {
    const activeLoad = getActivePlayLoad()
    if (activeLoad) {
      activeLoad.pauseRequested = true
      log('暂停播放', '加载中：登记暂停意图')
      try {
        await api.pauseSong()
        if (getActivePlayLoad() === activeLoad && activeLoad.pauseRequested) {
          set({ isPlaying: false })
          resetGaplessPrepare()
          syncSystemMediaState()
        }
      } catch (error) {
        log('暂停失败', String(error))
        handleError(error, '暂停')
      }
      return
    }

    if (!get().currentSong) return
    log('暂停播放')
    const opId = ++playOperationId
    try {
      await api.pauseSong()
      if (opId !== playOperationId) return
      log('后台执行', 'pauseSong()')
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
    const activeLoad = getActivePlayLoad()
    if (activeLoad) {
      activeLoad.pauseRequested = false
      log('恢复播放', '加载中：撤销暂停意图')
      try {
        await api.resumeSong()
      } catch (error) {
        log('恢复失败', String(error))
        handleError(error, '恢复播放')
      }
      return
    }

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

    log('恢复播放', undefined, undefined, {
      fields: { path: get().currentSong?.path },
    })

    try {
      await api.resumeSong()
      if (opId !== playOperationId) return
      log('后台执行', 'resumeSong()')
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
    const opId = ++playOperationId
    // 已有更新的 play/pause/resume/seek/切歌操作时，旧 stop 的状态回写由 stopBackendForOp 丢弃
    await stopBackendForOp(opId)
  },

  releaseCurrent: (nextSong) => {
    // 同步落定：后端视为未加载，窗口内 togglePlay/resume 会走 playSong 加载新歌，
    // 而不是 resumeSong 恢复已被删除的旧曲。
    const opId = ++playOperationId
    backendLoaded = false
    resetGaplessPrepare()
    set({
      currentSong: nextSong,
      duration: nextSong?.duration ?? 0,
      isPlaying: false,
      currentTime: 0,
    })
    // 与 stop 共用后端停止收尾；完成后若已有更新操作则丢弃回写，不覆盖新状态/backendLoaded
    void stopBackendForOp(opId)
  },

  seek: async (time) => {
    if (!get().currentSong) return
    // seek 专用 opId：并发 seek 互相失效；同时检查 playOperationId 应对切歌
    const opId = ++seekOpId
    const playOpId = playOperationId
    log('拖动进度条', `${time.toFixed(1)}s`, undefined, {
      fields: { positionSec: time.toFixed(1), path: get().currentSong?.path },
    })
    const prevTime = usePlayerStore.getState().currentTime
    try {
      await api.seekSong(time)
      // 切歌或更新的 seek 发生后放弃旧 seek 结果
      if (opId !== seekOpId || playOpId !== playOperationId) return
      log('后台执行', `seekSong(${time.toFixed(1)})`)
      seekProgressGuardUntil = Date.now() + SEEK_PROGRESS_GUARD_MS
      set({ currentTime: time })
      resetGaplessPrepare()
      syncSystemMediaState()
      void prepareGaplessNext()
    } catch (error) {
      if (opId !== seekOpId || playOpId !== playOperationId) return
      log('跳转失败', String(error))
      seekProgressGuardUntil = 0
      // 回滚到跳转前的位置
      set({ currentTime: prevTime })
    }
  },

  setVolume: async (volume) => {
    // 钳制到 [0, 1]，防止 UI 误传越界值到后端
    const clamped = Math.max(0, Math.min(1, volume))
    debouncedLogVolume(clamped, get().currentSong?.title ?? '')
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
    // 启动即 Mini 时当前曲目/封面已经恢复，用户也可能已在 Mini 里开始播放；
    // 完整主界面挂载后这里不再重复恢复，避免把正在播放的状态重置回暂停。
    if (get().currentSong || backendLoaded) return
    // 记录恢复开始时的 opId，用于检测用户是否在恢复期间已开始播放
    const initialOpId = playOperationId
    // 启动即 Mini 会在完整 App 挂载后同步恢复当前曲；异步恢复若发现已有 currentSong
    // 也必须让位，避免完整曲库返回后把 Mini 首屏已显示的歌曲重置或覆盖队列。
    const isStillInitial = () => playOperationId === initialOpId && !get().currentSong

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

    const randomIndex = pickRandomIndex(songs.length)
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
        // seek 成功后短时间内忽略旧位置的进度事件（后端 250ms 推送可能早于 seek 生效采集），
        // 防止进度条回弹；窗口结束后恢复正常事件驱动。
        if (Date.now() < seekProgressGuardUntil) return
        // 后端每 250ms 推送一次真实播放位置；前端不再维护 60fps rAF 循环，
        // currentTime 直接由该事件驱动，ProgressBar 用 CSS transform 过渡平滑显示。
        if (duration > 0) {
          set({ currentTime: position, duration })
        } else {
          set({ currentTime: position })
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

    const unsubFinished = listen('track_finished', () => {
      const pathToFinish = usePlayerStore.getState().currentSong?.path
      const playOpIdBefore = playOperationId
      log('歌曲播放完成')
      resetGaplessPrepare()
      // 立即标记为非播放状态：后端已重置 state，前端需同步，
      // 避免 playNext 失败/队列空时 UI 残留"播放中"
      set({ isPlaying: false })
      syncSystemMediaState()
      // 重置 backendLoaded：后端 track 已结束（state=Stopped），
      // 若不重置，playNext 失败后用户点 togglePlay 会走 resume 分支，
      // 后端 resume() 在 Stopped 态静默返回 Ok 但不播放，导致 UI 显示"播放中"但无声音
      backendLoaded = false
      // S9-17：自然结束的历史已由后端结算；仅当当前歌曲未被用户主动切换时才自动推进
      const curPath = usePlayerStore.getState().currentSong?.path
      if (curPath === pathToFinish && playOpIdBefore === playOperationId) {
        ++playOperationId
        usePlayerStore.getState().playNext()
      }
    })
    eventUnlistenPromises.push(unsubFinished)

    // 监听音频输出流/设备类故障（S5-22）：保留当前歌曲、时长与队列位置，
    // 仅停止播放并提示错误；backendLoaded 置 false，用户点击播放可重新加载重试。
    // 切歌加载失败仍由 playSongInternal 的 catch 返回 false，由调用方回滚队列，
    // 保持既有“保留上一首 + 回滚队列索引”语义。
    const unsubError = listen<{ error?: string }>('playback_error', (event) => {
      const message = event.payload?.error?.trim() || '音频输出流故障'
      log('播放故障，停止播放并保留当前歌曲', message)
      backendLoaded = false
      resetGaplessPrepare()
      set({ isPlaying: false, currentTime: 0 })
      toast.error(message)
      syncSystemMediaState()
    })
    eventUnlistenPromises.push(unsubError)

    // Gapless：后端把预解码的下一首无缝接上（不会发 track_finished）
    const unsubGapless = listen<{ path: string; duration: number }>('gapless_advanced', (event) => {
      const { path, duration } = event.payload
      const queueStore = usePlayQueueStore.getState()
      const queue = queueStore.queue
      const nextIndex = findGaplessNextIndex(queue, queueStore.currentIndex, path)
      const nextSong =
        nextIndex >= 0
          ? queue[nextIndex]
          : (useLibraryStore.getState().songs.find((s) => s.path === path) ?? null)
      if (!nextSong) {
        log('Gapless 切歌失败', '队列中找不到下一首')
        return
      }
      log('Gapless 无缝切歌', nextSong.title)
      // S9-17：后端 advance_session 已统一结算上一首历史并为下一首计数；
      // 前端只消费后端结算事件（play_counted）更新内存，不再本地写历史/加计数。
      if (nextIndex >= 0) queueStore.setCurrentIndex(nextIndex)
      usePlayQueueStore.getState().setLastSongPath(nextSong.path)
      const nextDuration = duration > 0 ? duration : nextSong.duration
      backendLoaded = true
      resetGaplessPrepare()
      usePlayerStore.setState({
        currentSong: nextSong,
        isPlaying: true,
        currentTime: 0,
        duration: nextDuration,
      })
      usePlayerStore.getState().updateMediaSession(nextSong)
      syncSystemMediaState()
      void prepareGaplessNext()
    })
    eventUnlistenPromises.push(unsubGapless)

    // S9-17：后端播放次数落库成功后的事件，前端只更新内存计数/最近播放。
    const unsubPlayCounted = listen<{ sessionId: number; path: string }>(
      'play_counted',
      (event) => {
        const { path } = event.payload
        if (typeof path !== 'string' || !path) return
        if (externalSongPaths.has(path)) return
        useLibraryStore.getState().incrementPlayCount(path)
      }
    )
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
        const state = usePlayerStore.getState()
        switch (action) {
          case 'play':
            if (!state.isPlaying) void state.resume()
            break
          case 'pause':
            if (state.isPlaying || getActivePlayLoad()) void state.pause()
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
    // S9-17：播放历史由后端播放会话结算（应用退出由后端 RunEvent::Exit 结算并落盘），
    // 前端销毁不再写库，只清理本地状态并 flush 音量。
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

// 注册队列编辑变更监听（模块加载一次）：删除 / 重排 / 清空 / 插入 / 洗牌 / 切模式时
// 撤销后端旧的 gapless 准备并按新队列按需重准备。回调注册表避免静态循环依赖。
lastQueueSignature = queueChangeSignature()
onQueueEdit(syncGaplessAfterQueueChange)
// 队列删除/清空当前曲时同步联动播放器（替代 playQueueStore 侧动态 import，消除微任务窗口）
registerQueuePlayerBridge({
  getIsPlaying: () => usePlayerStore.getState().isPlaying,
  getCurrentSong: () => usePlayerStore.getState().currentSong,
  playSongAtIndex: (index) => usePlayerStore.getState().playSongAtIndex(index),
  releaseCurrent: (nextSong) => usePlayerStore.getState().releaseCurrent(nextSong),
})

// Vite HMR 热更新时重置模块级状态，避免旧状态泄漏
if ((import.meta as unknown as { hot?: { dispose: (cb: () => void) => void } }).hot) {
  ;(import.meta as unknown as { hot: { dispose: (cb: () => void) => void } }).hot.dispose(() => {
    resetModuleState()
  })
}
