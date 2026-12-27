/**
 * 播放器系统媒体集成（S5-18）：系统「正在播放」/ 锁屏控制中心同步与 MediaSession。
 *
 * 叶子模块：不直接依赖 playerStore，由 playerStore 创建后通过 bindSystemMediaStore
 * 注入状态读取与播放动作，避免循环依赖；playerStore 保留同名导出与 store 方法委托。
 */
import * as api from '../api/modules'
import type { Song } from '../types'
import { handleError } from '../utils/errorHandler'
import { reportFrontendLog } from '../utils/diagnostics'

export interface SystemMediaStateView {
  currentSong: Song | null
  currentTime: number
  duration: number
  isPlaying: boolean
}

export interface SystemMediaBridge {
  getState: () => SystemMediaStateView
  togglePlay: () => void | Promise<void>
  pause: () => void | Promise<void>
  playPrev: () => void | Promise<void>
  playNext: () => void | Promise<void>
  seek: (time: number) => void | Promise<void>
}

let bridge: SystemMediaBridge | null = null

export function bindSystemMediaStore(next: SystemMediaBridge): void {
  bridge = next
}

// 当前歌曲的系统「正在播放」封面（base64）。由 coverStore 加载完成后写入，
// 只在路径与当前曲一致时随元信息一起发送，避免切歌瞬间沿用上一首封面。
let systemMediaArtworkPath: string | null = null
let systemMediaArtworkCover: string | null = null
// 最近一次提交给后端的封面状态：同一首歌同一封面后续只更新播放状态字段。
// 省略 artwork 字段表示“沿用后端既有封面”，空字符串表示“明确清除封面”。
let lastSyncedArtworkSongPath: string | null = null
let lastSyncedArtwork: string | null = null

export function resetSystemMediaState(): void {
  systemMediaArtworkPath = null
  systemMediaArtworkCover = null
  lastSyncedArtworkSongPath = null
  lastSyncedArtwork = null
}

function reportSystemMediaFailure(channel: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error)
  // reportFrontendLog 内部自带同消息短窗去重，避免进度/状态高频同步失败刷屏
  reportFrontendLog('WARN', `系统媒体同步失败: ${channel}`, message)
}

export function setSystemMediaArtwork(path: string | null, cover: string | null): void {
  // 迟到的旧歌封面请求不能覆盖当前曲封面（快速切歌时 coverStore 仍可能有旧回调）
  const currentPath = bridge?.getState().currentSong?.path ?? null
  if (path !== null && path !== currentPath) return
  if (systemMediaArtworkPath === path && systemMediaArtworkCover === cover) return
  systemMediaArtworkPath = path
  systemMediaArtworkCover = cover
  syncSystemMediaState()
}

/** 把当前播放状态同步给系统「正在播放」/ 锁屏控制中心（失败静默，不影响播放） */
export function syncSystemMediaState(): void {
  const update = api.updateMediaControls
  const syncMenuTitle = api.setNowPlayingTitle
  const state = bridge?.getState()
  if (!state) return
  const song = state.currentSong
  if (typeof syncMenuTitle === 'function') {
    void Promise.resolve(syncMenuTitle(song?.title ?? '')).catch((err) => {
      reportSystemMediaFailure('标题', err)
    })
  }
  if (typeof update !== 'function') return
  if (!song) {
    const clear = api.clearMediaControls
    if (typeof clear === 'function') {
      lastSyncedArtworkSongPath = null
      lastSyncedArtwork = null
      void Promise.resolve(clear()).catch((err) => {
        reportSystemMediaFailure('清除', err)
      })
    }
    return
  }
  const duration = state.duration > 0 ? state.duration : song.duration > 0 ? song.duration : null
  const artwork =
    systemMediaArtworkPath === song.path && systemMediaArtworkCover
      ? systemMediaArtworkCover
      : null
  let artworkField: string | undefined
  let sentArtwork: string | null | undefined
  if (artwork) {
    if (lastSyncedArtworkSongPath !== song.path || lastSyncedArtwork !== artwork) {
      artworkField = artwork
      sentArtwork = artwork
    }
  } else if (lastSyncedArtwork !== null || lastSyncedArtworkSongPath !== song.path) {
    artworkField = ''
    sentArtwork = null
  }
  if (artworkField !== undefined) {
    lastSyncedArtworkSongPath = song.path
    lastSyncedArtwork = sentArtwork ?? null
  }
  void Promise.resolve(
    update({
      title: song.title,
      artist: song.artist || '',
      album: song.album || '',
      duration,
      position: state.currentTime,
      is_playing: state.isPlaying,
      artwork_base64: artworkField,
    })
  ).catch((err) => {
    // 本次携带封面变更的更新失败时回退记录，下一次同步会重新携带封面/清除标记
    if (artworkField !== undefined) {
      lastSyncedArtworkSongPath = null
      lastSyncedArtwork = null
    }
    reportSystemMediaFailure('更新', err)
  })
}

export function initMediaSession(): void {
  if (!('mediaSession' in navigator) || !navigator.mediaSession) return
  const currentBridge = bridge
  if (!currentBridge) return

  navigator.mediaSession.setActionHandler('play', () => {
    void currentBridge.togglePlay()
  })

  navigator.mediaSession.setActionHandler('pause', () => {
    void currentBridge.pause()
  })

  navigator.mediaSession.setActionHandler('previoustrack', () => {
    void currentBridge.playPrev()
  })

  navigator.mediaSession.setActionHandler('nexttrack', () => {
    void currentBridge.playNext()
  })

  navigator.mediaSession.setActionHandler('seekto', (details: { seekTime?: number }) => {
    if (details.seekTime !== undefined) {
      void currentBridge.seek(details.seekTime)
    }
  })
}

export function updateMediaSession(song: Song): void {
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
}
