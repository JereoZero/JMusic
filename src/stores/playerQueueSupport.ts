/**
 * 播放器队列来源与 Gapless 辅助（S5-19）。
 *
 * 叶子模块：集中管理队列变更签名、Gapless 预解码/撤销状态、冷启动整库加载 Promise
 * 与按队列来源重建歌曲列表；不直接依赖 playerStore，由 playerStore 通过
 * bindPlayerQueueSupport 注入状态与后端加载状态，playerStore 保留同名 re-export。
 */
import * as api from '../api/modules'
import type { AutoMixMode } from '../config/automix'
import { isAutoMixActive } from '@automix-runtime'
import type { Song } from '../types'
import { usePlayQueueStore, usePlayerSettingsStore, type QueueSource } from './playQueueStore'
import { useLibraryStore } from './libraryStore'
import { APP_CONFIG } from '../config'
import { albumKeyOfSong } from '../utils/albums'
import { songBelongsToArtist } from '../utils/artists'
import { playHistoryToSong } from '../utils/adapters'
import { useOperationLogStore } from './operationLogStore'

const log = (action: string, detail?: string, error?: string) => {
  useOperationLogStore.getState().log(action, detail, error)
}

export interface QueueSupportPlayerState {
  gaplessEnabled: boolean
  automixMode: AutoMixMode
  producerMode: boolean
  isPlaying: boolean
  currentSong: Song | null
}

export interface PlayerQueueSupportBridge {
  getState: () => QueueSupportPlayerState
  isBackendLoaded: () => boolean
  isExternalSongPath: (path: string) => boolean
}

let bridge: PlayerQueueSupportBridge | null = null

export function bindPlayerQueueSupport(next: PlayerQueueSupportBridge): void {
  bridge = next
}

// 冷启动整库加载的共享 Promise：App 的初始 loadData 发起 fetchSongs 时登记，
// restoreLastSong 需要整库数据时 await 同一个请求，避免「App 拉一遍 + 兜底再拉一遍」
// 把整库重复拉取（库越大越明显）。
let libraryLoadPromise: Promise<unknown> | null = null

// Gapless 前端预解码状态：key 避免重复请求，seq 单调递增（后端按 seq 丢弃过期请求）
let gaplessPrepareSeq = 0
let gaplessPreparedKey: string | null = null
// 制作人模式按「当前曲 + 模式」去重：选中并预解码后，同一当前曲不再重复随机选曲
let producerPreparedKey: string | null = null
// 队列变更订阅去重签名
let lastQueueSignature: string | null = null

export function resetGaplessPrepare(): void {
  gaplessPreparedKey = null
  producerPreparedKey = null
}

export function resetPlayerQueueSupport(): void {
  libraryLoadPromise = null
  gaplessPrepareSeq = 0
  gaplessPreparedKey = null
  producerPreparedKey = null
  lastQueueSignature = null
}

/** 队列内容 / 播放模式的派生签名：路径序列 + 模式，用于去重连续触发的队列变更 */
export function queueChangeSignature(): string {
  const q = usePlayQueueStore.getState()
  const mode = usePlayerSettingsStore.getState().settings.playMode
  return `${q.queue.map((s) => s.path).join('\u0001')}\u0001${mode}`
}

export function primeQueueChangeSignature(): void {
  lastQueueSignature = queueChangeSignature()
}

/**
 * 作废前端 gapless 准备状态并通知后端撤销已 prepare/scheduled 的下一首。
 * seq 单调递增：旧在途请求晚到时后端按 seq 忽略，不会覆盖新准备（衔接 D6 #214）。
 */
export function invalidateGaplessBackend(): void {
  gaplessPreparedKey = null
  producerPreparedKey = null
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
export function syncGaplessAfterQueueChange(): void {
  const sig = queueChangeSignature()
  if (sig === lastQueueSignature) return
  lastQueueSignature = sig
  invalidateGaplessBackend()
  const state = bridge?.getState()
  if (
    bridge &&
    state &&
    (state.gaplessEnabled || isAutoMixActive(state)) &&
    state.isPlaying &&
    state.currentSong &&
    bridge.isBackendLoaded()
  ) {
    void prepareGaplessNext()
  }
}

/**
 * 预解码下一首（Gapless）。只在播放中且开关开启时工作；
 * 同一「当前曲 + 下一首 + 模式」只发一次请求，切歌 / 暂停恢复 / seek 后重置。
 */
export async function prepareGaplessNext(): Promise<void> {
  const prepare = api.prepareNextSong
  if (typeof prepare !== 'function') return
  const state = bridge?.getState()
  if (
    !bridge ||
    !state ||
    (!state.gaplessEnabled && !isAutoMixActive(state)) ||
    !state.isPlaying ||
    !state.currentSong ||
    !bridge.isBackendLoaded()
  ) {
    return
  }
  const currentPath = state.currentSong.path
  if (bridge.isExternalSongPath(currentPath)) return
  const queueStore = usePlayQueueStore.getState()
  const { playMode } = usePlayerSettingsStore.getState().settings
  const producerActive =
    playMode === 'hot' && state.producerMode && typeof api.pickProducerNextTrack === 'function'

  let nextPath: string | null = null
  let keySuffix = ''
  if (producerActive) {
    const selectionKey = `${currentPath}|${playMode}`
    if (producerPreparedKey === selectionKey) return
    const pendingKey = `${currentPath}|__producer_selecting__|${playMode}`
    if (gaplessPreparedKey === pendingKey) return
    producerPreparedKey = selectionKey
    gaplessPreparedKey = pendingKey
    const selectSeq = ++gaplessPrepareSeq
    try {
      const playCounts = useLibraryStore.getState().playCounts
      const candidates = queueStore.queue
        .filter((song) => song.path !== currentPath && !bridge!.isExternalSongPath(song.path))
        .map((song) => ({ path: song.path, playCount: playCounts.get(song.path) ?? 0 }))
      if (candidates.length > 0) {
        const pick = await api.pickProducerNextTrack(currentPath, candidates)
        // 期间发生切歌 / 暂停 / 队列变更时，丢弃这次在途选曲结果。
        if (
          gaplessPreparedKey !== pendingKey ||
          producerPreparedKey !== selectionKey ||
          selectSeq !== gaplessPrepareSeq
        ) {
          return
        }
        if (pick?.path && queueStore.queue.some((song) => song.path === pick.path)) {
          nextPath = pick.path
          keySuffix = '|producer'
          const keyNote =
            pick.keyCompatibility != null
              ? ` · 和声 ${Math.round(pick.keyCompatibility * 100)}%`
              : ''
          log(
            '制作人选曲',
            `${pick.reason} · ${pick.bpmA ?? '?'} → ${pick.bpmB ?? '?'} BPM${keyNote}`,
          )
        }
      } else if (
        gaplessPreparedKey !== pendingKey ||
        producerPreparedKey !== selectionKey ||
        selectSeq !== gaplessPrepareSeq
      ) {
        return
      }
    } catch (e) {
      if (
        gaplessPreparedKey !== pendingKey ||
        producerPreparedKey !== selectionKey ||
        selectSeq !== gaplessPrepareSeq
      ) {
        return
      }
      log('制作人选曲失败，回退随机热播', e instanceof Error ? e.message : String(e))
    }
    if (!nextPath) {
      // 选曲失败 / 候选为空：退回队列下一首（普通随机热播排序结果），保证不中断预解码。
      const fallback = queueStore.getNextSong(playMode)
      nextPath = fallback && !bridge.isExternalSongPath(fallback.path) ? fallback.path : null
    }
    if (!nextPath) {
      if (gaplessPreparedKey === pendingKey) gaplessPreparedKey = null
      return
    }
  } else {
    const next = queueStore.getNextSong(playMode)
    nextPath = next && !bridge.isExternalSongPath(next.path) ? next.path : null
  }
  if (!nextPath) return
  const key = `${currentPath}|${nextPath}|${playMode}${keySuffix}`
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
export async function getSongsForRestore(): Promise<Song[]> {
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

export async function getHiddenSetForQueue(): Promise<Set<string>> {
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
export async function loadQueueSongsForSource(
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
