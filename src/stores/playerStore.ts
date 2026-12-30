import { create } from 'zustand'
import type { Song } from '../types'
import type { AutoMixMode } from '../config/automix'
import { normalizeAutomixModeFromSettings } from '@automix-runtime'
import * as api from '../api/modules'
import {
  usePlayerSettingsStore,
  onQueueEdit,
  registerQueuePlayerBridge,
  type QueueSource,
} from './playQueueStore'
import { debounce } from 'es-toolkit'
import { useOperationLogStore, type OperationLogMeta } from './operationLogStore'
import {
  bindPlayerQueueSupport,
  invalidateGaplessBackend,
  prepareGaplessNext,
  primeQueueChangeSignature,
  resetGaplessPrepare,
  syncGaplessAfterQueueChange,
} from './playerQueueSupport'
import {
  bindSystemMediaStore,
  initMediaSession as initSystemMediaSession,
  updateMediaSession as updateSystemMediaSession,
} from './playerSystemMedia'
import { bindCoverPlayerStore } from './coverPlayerBridge'
import * as playerSession from './playerSession'

// S5-18：系统媒体叶子模块抽离，保留同名 re-export 兼容既有调用方
export {
  setSystemMediaArtwork,
  syncSystemMediaState,
  initMediaSession,
  updateMediaSession,
} from './playerSystemMedia'

// S5-19：队列来源 / Gapless / 恢复库协同辅助抽离，保留同名 re-export 兼容既有调用方
export {
  queueChangeSignature,
  invalidateGaplessBackend,
  syncGaplessAfterQueueChange,
  prepareGaplessNext,
  resetGaplessPrepare,
  getSongsForRestore,
  getHiddenSetForQueue,
  loadQueueSongsForSource,
  trackInitialLibraryLoad,
} from './playerQueueSupport'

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

export interface PlayerStore {
  currentSong: Song | null
  isPlaying: boolean
  currentTime: number
  duration: number
  volume: number
  /** Gapless 预解码开关（从后端播放设置同步，设置页修改后调用 refreshPlaybackSettings） */
  gaplessEnabled: boolean
  /** AutoMix 档位（Pro 后端返回；标准版恒为 off） */
  automixMode: AutoMixMode
  /** 制作人模式开关（Pro 后端返回；开启且处于随机热播时按 BPM 锚点选下一首） */
  producerMode: boolean

  playSong: (
    song: Song,
    queue?: Song[],
    source?: QueueSource,
    sourceKey?: string | null
  ) => Promise<void>
  playExternalPaths: (paths: string[]) => Promise<void>
  refreshPlaybackSettings: () => Promise<void>
  /** 切换制作人模式：持久化并作废旧预解码，播放中按新状态重新准备下一首 */
  setProducerMode: (enabled: boolean) => Promise<void>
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

export const usePlayerStore = create<PlayerStore>((set, get) => ({
  currentSong: null,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  volume: usePlayerSettingsStore.getState().settings.volume,
  gaplessEnabled: true,
  automixMode: 'off',
  producerMode: false,

  playSong: (song, queue, source, sourceKey) =>
    playerSession.playSong(song, queue, source, sourceKey),

  playExternalPaths: (paths) => playerSession.playExternalPaths(paths),

  refreshPlaybackSettings: async () => {
    const read = api.getPlaybackSettings
    if (typeof read !== 'function') return
    try {
      const settings = await read()
      set({
        gaplessEnabled: settings.gapless,
        automixMode: normalizeAutomixModeFromSettings(settings),
        producerMode: settings.producer_mode === true,
      })
      // 播放选项（Gapless / ReplayGain）或输出设备变化后，后端已清空预解码 / 调度，
      // 这里统一重置 key 并在播放中重新预解码下一首
      resetGaplessPrepare()
      if (get().isPlaying) void prepareGaplessNext()
    } catch (e) {
      log('读取播放设置失败', e instanceof Error ? e.message : String(e))
    }
  },

  setProducerMode: async (enabled) => {
    const write = api.setProducerMode
    if (typeof write !== 'function') {
      throw new Error('当前版本不支持制作人模式')
    }
    if (get().producerMode === enabled) return
    await write(enabled)
    set({ producerMode: enabled })
    log('修改制作人模式', enabled ? '开启' : '关闭')
    // 旧预解码可能来自普通热播/制作人选曲，必须连同后端已准备曲目一起作废；
    // 播放中立即按新模式重新准备，暂停时等恢复播放后的进度事件触发。
    invalidateGaplessBackend()
    if (get().isPlaying) void prepareGaplessNext()
  },

  playSongAtIndex: (index) => playerSession.playSongAtIndex(index),

  togglePlay: () => playerSession.togglePlay(),

  pause: () => playerSession.pause(),

  resume: () => playerSession.resume(),

  stop: () => playerSession.stop(),

  releaseCurrent: (nextSong) => playerSession.releaseCurrent(nextSong),

  seek: (time) => playerSession.seek(time),

  setVolume: async (volume) => {
    // 钳制到 [0, 1]，防止 UI 误传越界值到后端
    const clamped = Math.max(0, Math.min(1, volume))
    debouncedLogVolume(clamped, get().currentSong?.title ?? '')
    usePlayerSettingsStore.getState().setVolume(clamped)
    set({ volume: clamped })
    debouncedSetVolume(clamped)
  },

  playNext: () => playerSession.playNext(),

  playPrev: () => playerSession.playPrev(),

  initMediaSession: () => {
    initSystemMediaSession()
  },

  updateMediaSession: (song: Song) => {
    updateSystemMediaSession(song)
  },

  restoreLastSong: () => playerSession.restoreLastSong(),

  playRandomSong: () => playerSession.playRandomSong(),

  initEventListeners: () => playerSession.initEventListeners(),

  cleanupEventListeners: () => playerSession.cleanupEventListeners(),

  destroy: () =>
    playerSession.destroyPlayerSession(
      () => debouncedSetVolume.flush(),
      () => debouncedSetVolume.cancel()
    ),
}))

// S5-20：注入播放会话模块所需的 store 状态读写桥
playerSession.bindPlayerSession({
  getState: () => usePlayerStore.getState(),
  setState: (partial) => usePlayerStore.setState(partial),
})

// S5-18：注入系统媒体叶子模块所需的播放器状态读取与动作入口
bindSystemMediaStore({
  getState: () => usePlayerStore.getState(),
  togglePlay: () => usePlayerStore.getState().togglePlay(),
  pause: () => usePlayerStore.getState().pause(),
  playPrev: () => usePlayerStore.getState().playPrev(),
  playNext: () => usePlayerStore.getState().playNext(),
  seek: (time) => usePlayerStore.getState().seek(time),
})

// 注入封面 store 所需的当前歌曲读取与切歌订阅，消除 coverStore → playerStore 的运行时环
bindCoverPlayerStore({
  getCurrentSong: () => usePlayerStore.getState().currentSong,
  subscribeCurrentSongPath: (listener) => {
    let lastPath = usePlayerStore.getState().currentSong?.path ?? null
    return usePlayerStore.subscribe((state) => {
      const newPath = state.currentSong?.path ?? null
      if (newPath !== lastPath) {
        lastPath = newPath
        listener(newPath)
      }
    })
  },
})

// 注册队列编辑变更监听（模块加载一次）：删除 / 重排 / 清空 / 插入 / 洗牌 / 切模式时
// 撤销后端旧的 gapless 准备并按新队列按需重准备。回调注册表避免静态循环依赖。
bindPlayerQueueSupport({
  getState: () => usePlayerStore.getState(),
  isBackendLoaded: () => playerSession.isBackendLoaded(),
  isExternalSongPath: (path) => playerSession.isExternalSongPath(path),
})
primeQueueChangeSignature()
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
    playerSession.resetPlayerSessionState(() => debouncedSetVolume.cancel())
  })
}
