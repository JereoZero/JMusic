import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import * as api from '../api/modules'
import * as agentApi from '../api/modules/agent'
import { APP_CONFIG } from '../config'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistStore } from '../stores/playlistStore'
import { usePlayerSettingsStore, usePlayQueueStore } from '../stores/playQueueStore'
import { usePlayerStore } from '../stores/playerStore'
import { useUiStore } from '../stores/uiStore'
import { muteVolume, toggleVolumeMute, unmuteVolume } from '../utils/volumeMute'
import type { Song, PlayMode } from '../types'
import { loadPinyinEngine } from '../utils/pinyinMatch'
import { searchSongs } from '../utils/searchService'
import {
  getImmersiveLyricsStyleNumber,
  isSupportedImmersiveLyricsStyleNumber,
  MAX_IMMERSIVE_LYRICS_STYLE_NUMBER,
  readImmersiveLyricsStyle,
  type ImmersiveLyricsStyleNumber,
} from '../utils/lyricsStyle'
import { getAgentUiHandlers, type AgentUiSnapshot, type AgentViewTarget } from './agentUiBridge'
import {
  artistKeyOfName,
  filterArtists,
  groupSongsByArtist,
  parseArtists,
  type Artist,
} from '../utils/artists'
import { filterAlbums, groupSongsByAlbum, type Album } from '../utils/albums'

export const AGENT_CONTROL_EVENT = 'agent-control-request'

export interface AgentErrorPayload {
  code: string
  message: string
}

export type AgentControlResponse =
  { ok: true; data: unknown } | { ok: false; error: AgentErrorPayload }

export interface AgentControlRequestEvent {
  request_id: string
  command: unknown
}

const PLAY_MODE_LABELS: Record<PlayMode, string> = {
  list: '顺序播放',
  loop: '单曲循环',
  shuffle: '随机播放',
  hot: '随机热播',
}

/** 「我喜欢」不在数据库歌单表里，Agent 侧用稳定的虚拟歌单 ID 暴露 */
const LIKED_PLAYLIST_ID = 'liked'
const LIKED_PLAYLIST_NAME = '我喜欢'
const LIKED_PLAYLIST_ALIASES = new Set([
  LIKED_PLAYLIST_ID,
  LIKED_PLAYLIST_NAME,
  '我喜欢的音乐',
  '我喜欢的歌',
])

function isLikedPlaylistId(playlistId: string): boolean {
  return LIKED_PLAYLIST_ALIASES.has(playlistId.trim())
}

const AGENT_VIEW_TARGETS = new Set<AgentViewTarget>([
  'liked',
  'history',
  'local',
  'albums',
  'artists',
  'playlists',
  'hidden',
  'settings',
])

/** 当前界面有「正在播放」定位按钮的视图（设置页没有） */
const AGENT_LOCATE_VIEWS = new Set<string>([
  'liked',
  'history',
  'local',
  'albums',
  'artists',
  'playlists',
  'hidden',
])

function requireOptionalString(value: unknown, field: string, maxChars: number): string {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') {
    throw new AgentCommandError('INVALID_ARGUMENT', `${field} 必须是字符串`)
  }
  const trimmed = value.trim()
  if (trimmed.length > maxChars) {
    throw new AgentCommandError('INVALID_ARGUMENT', `${field} 过长`)
  }
  return trimmed
}

/** 与本地 / 专辑视图同一口径：曲库中未隐藏的歌曲 */
function getVisibleLibrarySongs(): Song[] {
  const library = useLibraryStore.getState()
  return library.songs.filter((song) => !library.hiddenPaths.has(song.path))
}

function getVisibleArtists(): Artist[] {
  return groupSongsByArtist(getVisibleLibrarySongs())
}

function getVisibleAlbums(): Album[] {
  return groupSongsByAlbum(getVisibleLibrarySongs())
}

function findArtistMatches(input: string): Artist[] {
  const artists = getVisibleArtists()
  const lower = input.trim().toLowerCase()
  const exact = artists.filter(
    (artist) => artist.key === lower || artist.name.toLowerCase() === lower
  )
  if (exact.length > 0) return exact
  return filterArtists(artists, input)
}

function resolveArtist(input: string): Artist {
  const matches = findArtistMatches(input)
  if (matches.length === 0) {
    throw new AgentCommandError('NOT_FOUND', `没有找到歌手「${input}」`)
  }
  if (matches.length > 1) {
    const names = matches
      .slice(0, 5)
      .map((artist) => `${artist.name}（${artist.songs.length} 首）`)
      .join('、')
    throw new AgentCommandError(
      'AMBIGUOUS',
      `匹配到多位歌手：${names}；请提供更完整的歌手名，或先用 artists list 查看`
    )
  }
  return matches[0]
}

function resolveAlbum(albumInput: string, artistInput: string): Album {
  const albums = getVisibleAlbums()
  const lower = albumInput.trim().toLowerCase()
  let candidates = albums.filter((album) => album.name.toLowerCase() === lower)
  if (candidates.length === 0) {
    candidates = filterAlbums(albums, albumInput)
  }
  if (artistInput) {
    const artistKeys = new Set(findArtistMatches(artistInput).map((artist) => artist.key))
    if (artistKeys.size === 0) {
      throw new AgentCommandError('NOT_FOUND', `没有找到歌手「${artistInput}」`)
    }
    candidates = candidates.filter((album) =>
      parseArtists(album.artist).some((name) => artistKeys.has(artistKeyOfName(name)))
    )
    if (candidates.length === 0) {
      throw new AgentCommandError(
        'NOT_FOUND',
        `没有找到歌手「${artistInput}」的专辑「${albumInput}」`
      )
    }
  }
  if (candidates.length === 0) {
    throw new AgentCommandError('NOT_FOUND', `没有找到专辑「${albumInput}」`)
  }
  if (candidates.length > 1) {
    const names = candidates
      .slice(0, 5)
      .map((album) => `${album.name} - ${album.artist}（${album.songs.length} 首）`)
      .join('、')
    throw new AgentCommandError(
      'AMBIGUOUS',
      `匹配到多张专辑：${names}；请同时指定歌手（--artist / artist 参数）`
    )
  }
  return candidates[0]
}

async function resolvePlaylist(input: string): Promise<{
  liked: boolean
  playlist: { id: string; name: string; song_count: number } | null
  matches: Array<{ playlist_id: string; name: string; song_count: number }>
}> {
  if (isLikedPlaylistId(input)) {
    return { liked: true, playlist: null, matches: [] }
  }
  const playlists = await api.getPlaylists()
  const lower = input.trim().toLowerCase()
  let candidates = playlists.filter(
    (playlist) =>
      playlist.id.trim().toLowerCase() === lower || playlist.name.trim().toLowerCase() === lower
  )
  if (candidates.length === 0) {
    candidates = playlists.filter((playlist) => playlist.name.toLowerCase().includes(lower))
  }
  return {
    liked: false,
    playlist: candidates.length === 1 ? candidates[0] : null,
    matches: candidates.map((playlist) => ({
      playlist_id: playlist.id,
      name: playlist.name,
      song_count: playlist.song_count,
    })),
  }
}

function artistSummary(artist: Artist) {
  return {
    artist_id: artist.key,
    name: artist.name,
    song_count: artist.songs.length,
    album_count: artist.albumCount,
    total_duration_seconds: round2(artist.totalDuration),
  }
}

function albumSummary(album: Album) {
  return {
    album: album.name,
    artist: album.artist,
    song_count: album.songs.length,
    total_duration_seconds: round2(album.totalDuration),
  }
}

function sortBySongCount<
  T extends { name?: string; album?: string; artist?: string; songs: Song[] },
>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const countDiff = b.songs.length - a.songs.length
    if (countDiff !== 0) return countDiff
    const aLabel = a.name ?? a.album ?? ''
    const bLabel = b.name ?? b.album ?? ''
    return aLabel.localeCompare(bLabel, 'zh-Hans-CN')
  })
}

/** 与「我喜欢」视图同一口径：曲库中已喜欢且未隐藏的歌曲 */
function getVisibleLikedSongs(): Song[] {
  const { songs, likedPaths, hiddenPaths } = useLibraryStore.getState()
  return songs.filter((song) => likedPaths.has(song.path) && !hiddenPaths.has(song.path))
}

class AgentCommandError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requireString(value: unknown, field: string, minChars: number, maxChars: number): string {
  if (typeof value !== 'string') {
    throw new AgentCommandError('INVALID_ARGUMENT', `${field} 必须是字符串`)
  }
  const trimmed = value.trim()
  if (trimmed.length < minChars) {
    throw new AgentCommandError('INVALID_ARGUMENT', `${field} 不能为空`)
  }
  if (trimmed.length > maxChars) {
    throw new AgentCommandError('INVALID_ARGUMENT', `${field} 过长`)
  }
  return trimmed
}

function requireInt(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new AgentCommandError('INVALID_ARGUMENT', `${field} 必须是整数`)
  }
  if (value < min || value > max) {
    throw new AgentCommandError('INVALID_ARGUMENT', `${field} 超出允许范围`)
  }
  return value
}

function requireBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new AgentCommandError('INVALID_ARGUMENT', `${field} 必须是布尔值`)
  }
  return value
}

function requireFiniteNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new AgentCommandError('INVALID_ARGUMENT', `${field} 必须是有限数字`)
  }
  return value
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function songSummary(song: Song) {
  // 不返回 path / created_at 等本机信息，只暴露控制所需的展示字段与稳定 ID
  return {
    song_id: song.id,
    title: song.title,
    artist: song.artist,
    album: song.album,
    duration_seconds: song.duration,
  }
}

function getLyricsStyleNumber(): ImmersiveLyricsStyleNumber {
  return getImmersiveLyricsStyleNumber(readImmersiveLyricsStyle())
}

function currentUi(): AgentUiSnapshot {
  const ui = getAgentUiHandlers()
  if (!ui) throw new AgentCommandError('UI_NOT_READY', 'JlocalMusic 界面尚未准备就绪')
  return ui.getUiState()
}

function playbackStatus() {
  const player = usePlayerStore.getState()
  const settings = usePlayerSettingsStore.getState().settings
  const queue = usePlayQueueStore.getState()
  const duration = player.duration > 0 ? player.duration : (player.currentSong?.duration ?? 0)
  return {
    state: player.currentSong ? (player.isPlaying ? 'playing' : 'paused') : 'idle',
    is_playing: player.isPlaying,
    current_song: player.currentSong ? songSummary(player.currentSong) : null,
    progress_seconds: round2(player.currentTime),
    duration_seconds: round2(duration),
    volume_percent: Math.round(player.volume * 100),
    is_muted: useUiStore.getState().volumeMuted,
    play_mode: settings.playMode,
    play_mode_label: PLAY_MODE_LABELS[settings.playMode],
    queue_length: queue.queue.length,
  }
}

function requireCurrentSong() {
  const player = usePlayerStore.getState()
  if (!player.currentSong) {
    throw new AgentCommandError('NO_CURRENT_SONG', '当前没有正在播放的歌曲')
  }
  return player
}

async function setCurrentSongLiked(desired: boolean) {
  const song = requireCurrentSong().currentSong!
  const before = useLibraryStore.getState()
  const wasLiked = before.likedPaths.has(song.path)
  const wasHidden = before.hiddenPaths.has(song.path)
  if (wasLiked === desired) {
    return {
      song: songSummary(song),
      liked: desired,
      changed: false,
      hidden: wasHidden,
    }
  }
  // 走与界面爱心按钮相同的 store 逻辑：乐观更新、失败回滚、隐藏歌曲喜欢时自动恢复
  await useLibraryStore.getState().toggleLike(song.path, true)
  const after = useLibraryStore.getState()
  if (after.likedPaths.has(song.path) !== desired) {
    throw new AgentCommandError(
      'ACTION_FAILED',
      desired ? '喜欢当前歌曲失败' : '取消喜欢当前歌曲失败'
    )
  }
  const hidden = after.hiddenPaths.has(song.path)
  return {
    song: songSummary(song),
    liked: desired,
    changed: true,
    hidden,
    restored_from_hidden: desired && wasHidden && !hidden,
  }
}

async function setCurrentSongHidden(desiredHidden: boolean) {
  const song = requireCurrentSong().currentSong!
  const before = useLibraryStore.getState()
  const wasHidden = before.hiddenPaths.has(song.path)
  if (wasHidden === desiredHidden) {
    return {
      song: songSummary(song),
      hidden: desiredHidden,
      changed: false,
      liked: before.likedPaths.has(song.path),
    }
  }
  // 只修改软件内隐藏状态，不触碰本地歌曲文件
  await useLibraryStore.getState().toggleHidden(song.path)
  const after = useLibraryStore.getState()
  if (after.hiddenPaths.has(song.path) !== desiredHidden) {
    throw new AgentCommandError(
      'ACTION_FAILED',
      desiredHidden ? '隐藏当前歌曲失败' : '恢复当前歌曲失败'
    )
  }
  return {
    song: songSummary(song),
    hidden: desiredHidden,
    changed: true,
    liked: after.likedPaths.has(song.path),
  }
}

async function addCurrentSongToPlaylist(playlistInput: string) {
  const song = requireCurrentSong().currentSong!
  const resolved = await resolvePlaylist(playlistInput)
  if (resolved.liked) {
    throw new AgentCommandError(
      'INVALID_ARGUMENT',
      '「我喜欢」不是普通歌单，收藏正在播放的歌曲请使用 current like'
    )
  }
  if (!resolved.playlist) {
    if (resolved.matches.length === 0) {
      throw new AgentCommandError('NOT_FOUND', `没有找到歌单「${playlistInput}」`)
    }
    const names = resolved.matches
      .slice(0, 5)
      .map((item) => `${item.name}（ID: ${item.playlist_id}）`)
      .join('、')
    throw new AgentCommandError('AMBIGUOUS', `匹配到多个歌单：${names}；请使用歌单 ID 指定`)
  }
  const wasHidden = useLibraryStore.getState().hiddenPaths.has(song.path)
  let added: number
  try {
    added = await usePlaylistStore.getState().addSongsToPlaylist(resolved.playlist.id, [song.path])
  } catch (error) {
    const message = error instanceof Error ? error.message : '加入歌单失败'
    throw new AgentCommandError('ACTION_FAILED', `加入歌单失败：${message}`)
  }
  const after = useLibraryStore.getState()
  const hidden = after.hiddenPaths.has(song.path)
  return {
    song: songSummary(song),
    playlist_id: resolved.playlist.id,
    playlist_name: resolved.playlist.name,
    added,
    already_in_playlist: added === 0,
    hidden,
    restored_from_hidden: added > 0 && wasHidden && !hidden,
  }
}

function applyVolume(percent: number) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)))
  usePlayerStore.getState().setVolume(clamped / 100)
  // 音量被调高时自动解除静音（与音量条拖动一致）
  if (clamped > 0) useUiStore.getState().setVolumeMuted(false)
  return { volume_percent: clamped, is_muted: useUiStore.getState().volumeMuted }
}

function requireUi() {
  const ui = getAgentUiHandlers()
  if (!ui) throw new AgentCommandError('UI_NOT_READY', 'JlocalMusic 界面尚未准备就绪')
  return ui
}

async function dispatchCommand(raw: unknown): Promise<unknown> {
  if (!isRecord(raw) || typeof raw.command !== 'string') {
    throw new AgentCommandError('UNSUPPORTED', '不支持的控制命令')
  }
  const cmd = raw.command

  // 固定白名单分发：只有以下显式分支，其他命令一律 UNSUPPORTED
  switch (cmd) {
    case 'status': {
      const ui = currentUi()
      const style = getLyricsStyleNumber()
      return {
        app_version: APP_CONFIG.version,
        playback: playbackStatus(),
        ui: {
          lyrics_open: ui.lyricsOpen,
          mini_lyrics_open: ui.miniLyricsOpen,
          mini_queue_open: ui.miniQueueOpen,
          lyrics_style: style,
          mini: ui.mini,
          current_view: ui.currentView,
          sidebar_collapsed: ui.sidebarCollapsed,
          queue_open: ui.queuePanelOpen,
        },
      }
    }

    case 'search': {
      const query = requireString(raw.query, 'query', 1, 100)
      const limit = requireInt(raw.limit, 'limit', 1, 20)
      const library = useLibraryStore.getState()
      const visible = library.songs.filter((song) => !library.hiddenPaths.has(song.path))
      const matches = searchSongs(visible, query)
      return {
        query,
        total: matches.length,
        items: matches.slice(0, limit).map(songSummary),
      }
    }

    case 'playlists_list': {
      const playlists = await api.getPlaylists()
      const likedCount = getVisibleLikedSongs().length
      return {
        items: [
          {
            playlist_id: LIKED_PLAYLIST_ID,
            name: LIKED_PLAYLIST_NAME,
            song_count: likedCount,
          },
          ...playlists.map((playlist) => ({
            playlist_id: playlist.id,
            name: playlist.name,
            song_count: playlist.song_count,
          })),
        ],
      }
    }

    case 'playlists_show': {
      const playlistId = requireString(raw.playlist_id, 'playlist_id', 1, 128)
      const limit = requireInt(raw.limit, 'limit', 1, 200)
      if (isLikedPlaylistId(playlistId)) {
        const visible = getVisibleLikedSongs()
        return {
          playlist_id: LIKED_PLAYLIST_ID,
          name: LIKED_PLAYLIST_NAME,
          total: visible.length,
          items: visible.slice(0, limit).map(songSummary),
        }
      }
      const [playlists, songs] = await Promise.all([
        api.getPlaylists(),
        api.getPlaylistSongs(playlistId),
      ])
      const playlist = playlists.find((item) => item.id === playlistId)
      if (!playlist) {
        throw new AgentCommandError('NOT_FOUND', '歌单不存在')
      }
      const hidden = useLibraryStore.getState().hiddenPaths
      const visible = songs.filter((song) => !hidden.has(song.path))
      return {
        playlist_id: playlist.id,
        name: playlist.name,
        total: visible.length,
        items: visible.slice(0, limit).map(songSummary),
      }
    }

    case 'play_song': {
      const songId = requireString(raw.song_id, 'song_id', 1, 128)
      const library = useLibraryStore.getState()
      const song = library.songs.find(
        (item) => item.id === songId && !library.hiddenPaths.has(item.path)
      )
      if (!song) {
        throw new AgentCommandError('NOT_FOUND', '歌曲不存在或已隐藏')
      }
      const player = usePlayerStore.getState()
      await player.playSong(song, [song], 'local', null)
      if (usePlayerStore.getState().currentSong?.id !== song.id) {
        throw new AgentCommandError('PLAYBACK_FAILED', '切换歌曲失败')
      }
      return {
        song: songSummary(song),
        queue_length: 1,
      }
    }

    case 'play_playlist': {
      const playlistId = requireString(raw.playlist_id, 'playlist_id', 1, 128)
      if (isLikedPlaylistId(playlistId)) {
        const visible = getVisibleLikedSongs()
        if (visible.length === 0) {
          throw new AgentCommandError('EMPTY_PLAYLIST', '「我喜欢」里还没有可播放的歌曲')
        }
        const player = usePlayerStore.getState()
        await player.playSong(visible[0], visible, 'liked')
        if (usePlayerStore.getState().currentSong?.id !== visible[0].id) {
          throw new AgentCommandError('PLAYBACK_FAILED', '播放「我喜欢」失败')
        }
        return {
          playlist_id: LIKED_PLAYLIST_ID,
          name: LIKED_PLAYLIST_NAME,
          queue_length: visible.length,
          started_with: songSummary(visible[0]),
        }
      }
      const [playlists, songs] = await Promise.all([
        api.getPlaylists(),
        api.getPlaylistSongs(playlistId),
      ])
      const playlist = playlists.find((item) => item.id === playlistId)
      if (!playlist) {
        throw new AgentCommandError('NOT_FOUND', '歌单不存在')
      }
      const hidden = useLibraryStore.getState().hiddenPaths
      const visible = songs.filter((song) => !hidden.has(song.path))
      if (visible.length === 0) {
        throw new AgentCommandError('EMPTY_PLAYLIST', '歌单为空，无法播放')
      }
      const player = usePlayerStore.getState()
      await player.playSong(visible[0], visible, 'playlist', playlist.id)
      if (usePlayerStore.getState().currentSong?.id !== visible[0].id) {
        throw new AgentCommandError('PLAYBACK_FAILED', '播放歌单失败')
      }
      return {
        playlist_id: playlist.id,
        name: playlist.name,
        queue_length: visible.length,
        started_with: songSummary(visible[0]),
      }
    }

    case 'playlists_open': {
      const playlistInput = requireString(raw.playlist, 'playlist', 1, 128)
      const ui = requireUi()
      if (isLikedPlaylistId(playlistInput)) {
        const songCount = getVisibleLikedSongs().length
        ui.openView('liked')
        return {
          playlist_id: LIKED_PLAYLIST_ID,
          name: LIKED_PLAYLIST_NAME,
          song_count: songCount,
          view: 'liked',
        }
      }
      const resolved = await resolvePlaylist(playlistInput)
      if (!resolved.playlist) {
        if (resolved.matches.length === 0) {
          throw new AgentCommandError('NOT_FOUND', `没有找到歌单「${playlistInput}」`)
        }
        const names = resolved.matches
          .slice(0, 5)
          .map((item) => `${item.name}（ID: ${item.playlist_id}）`)
          .join('、')
        throw new AgentCommandError(
          'AMBIGUOUS',
          `匹配到多个歌单：${names}；请使用 playlists open <歌单ID>`
        )
      }
      ui.openPlaylist(resolved.playlist.id)
      return {
        playlist_id: resolved.playlist.id,
        name: resolved.playlist.name,
        song_count: resolved.playlist.song_count,
      }
    }

    case 'view_open': {
      const view = raw.view
      if (typeof view !== 'string' || !AGENT_VIEW_TARGETS.has(view as AgentViewTarget)) {
        throw new AgentCommandError('INVALID_ARGUMENT', '不支持的界面')
      }
      const target = view as AgentViewTarget
      const ui = requireUi()
      ui.openView(target)
      return { view: target }
    }

    case 'sidebar_set': {
      const collapsed = requireBoolean(raw.collapsed, 'collapsed')
      const ui = requireUi()
      ui.setSidebarCollapsed(collapsed)
      return { sidebar_collapsed: ui.getUiState().sidebarCollapsed }
    }

    case 'sidebar_toggle': {
      const ui = requireUi()
      const next = !ui.getUiState().sidebarCollapsed
      ui.setSidebarCollapsed(next)
      return { sidebar_collapsed: ui.getUiState().sidebarCollapsed }
    }

    case 'queue_set': {
      const open = requireBoolean(raw.open, 'open')
      const ui = requireUi()
      const before = ui.getUiState()
      ui.setQueuePanelOpen(open)
      const after = ui.getUiState()
      return {
        queue_open: after.queuePanelOpen,
        // mini 里打开队列会先退出 mini，状态在下一帧才反映到快照，这里按实际动作返回
        mini: open && before.mini ? false : after.mini,
      }
    }

    case 'queue_toggle': {
      const ui = requireUi()
      const before = ui.getUiState()
      const nextOpen = !before.queuePanelOpen
      ui.setQueuePanelOpen(nextOpen)
      const after = ui.getUiState()
      return {
        queue_open: after.queuePanelOpen,
        mini: nextOpen && before.mini ? false : after.mini,
      }
    }

    case 'locate_current': {
      const ui = requireUi()
      const snapshot = ui.getUiState()
      if (snapshot.mini) {
        throw new AgentCommandError('ACTION_UNAVAILABLE', 'mini 模式下没有「正在播放」定位入口')
      }
      if (snapshot.lyricsOpen) {
        throw new AgentCommandError('ACTION_UNAVAILABLE', '全屏歌词界面中不能定位正在播放')
      }
      if (!AGENT_LOCATE_VIEWS.has(snapshot.currentView)) {
        throw new AgentCommandError('ACTION_UNAVAILABLE', '当前界面没有「正在播放」定位入口')
      }
      const player = requireCurrentSong()
      ui.locateCurrent()
      return {
        view: snapshot.currentView,
        current_song: songSummary(player.currentSong!),
      }
    }

    case 'artists_list': {
      const query = requireOptionalString(raw.query, 'query', 100)
      const limit = raw.limit === undefined ? 30 : requireInt(raw.limit, 'limit', 1, 100)
      const artists = query ? filterArtists(getVisibleArtists(), query) : getVisibleArtists()
      const sorted = sortBySongCount(artists)
      return {
        query,
        total: sorted.length,
        items: sorted.slice(0, limit).map(artistSummary),
      }
    }

    case 'artists_show': {
      const artistName = requireString(raw.artist, 'artist', 1, 100)
      const limit = raw.limit === undefined ? 100 : requireInt(raw.limit, 'limit', 1, 200)
      const artist = resolveArtist(artistName)
      return {
        ...artistSummary(artist),
        total: artist.songs.length,
        items: artist.songs.slice(0, limit).map(songSummary),
      }
    }

    case 'albums_list': {
      const query = requireOptionalString(raw.query, 'query', 100)
      const limit = raw.limit === undefined ? 30 : requireInt(raw.limit, 'limit', 1, 100)
      const albums = query ? filterAlbums(getVisibleAlbums(), query) : getVisibleAlbums()
      const sorted = sortBySongCount(albums)
      return {
        query,
        total: sorted.length,
        items: sorted.slice(0, limit).map(albumSummary),
      }
    }

    case 'albums_show': {
      const albumName = requireString(raw.album, 'album', 1, 100)
      const artistName = requireOptionalString(raw.artist, 'artist', 100)
      const limit = raw.limit === undefined ? 100 : requireInt(raw.limit, 'limit', 1, 200)
      const album = resolveAlbum(albumName, artistName)
      return {
        ...albumSummary(album),
        total: album.songs.length,
        items: album.songs.slice(0, limit).map(songSummary),
      }
    }

    case 'artist_open': {
      const artistName = requireString(raw.artist, 'artist', 1, 100)
      const artist = resolveArtist(artistName)
      const ui = requireUi()
      ui.openArtist(artist.key)
      return artistSummary(artist)
    }

    case 'album_open': {
      const albumName = requireString(raw.album, 'album', 1, 100)
      const artistName = requireOptionalString(raw.artist, 'artist', 100)
      const album = resolveAlbum(albumName, artistName)
      const ui = requireUi()
      ui.openAlbum(album.key)
      return albumSummary(album)
    }

    case 'play_artist': {
      const artistName = requireString(raw.artist, 'artist', 1, 100)
      const artist = resolveArtist(artistName)
      if (artist.songs.length === 0) {
        throw new AgentCommandError('EMPTY_ARTIST', '该歌手没有可播放的歌曲')
      }
      const ui = requireUi()
      // 先进入歌手详情并停留在那里，再播放全部歌曲，和界面里「进入歌手 → 播放全部」一致
      ui.openArtist(artist.key)
      const firstSong = artist.songs[0]
      const player = usePlayerStore.getState()
      await player.playSong(firstSong, artist.songs, 'artist', artist.key)
      if (usePlayerStore.getState().currentSong?.id !== firstSong.id) {
        throw new AgentCommandError('PLAYBACK_FAILED', '播放歌手歌曲失败')
      }
      return {
        artist: artistSummary(artist),
        queue_length: artist.songs.length,
        started_with: songSummary(firstSong),
      }
    }

    case 'play_album': {
      const albumName = requireString(raw.album, 'album', 1, 100)
      const artistName = requireOptionalString(raw.artist, 'artist', 100)
      const album = resolveAlbum(albumName, artistName)
      if (album.songs.length === 0) {
        throw new AgentCommandError('EMPTY_ALBUM', '该专辑没有可播放的歌曲')
      }
      const ui = requireUi()
      ui.openAlbum(album.key)
      const firstSong = album.songs[0]
      const player = usePlayerStore.getState()
      await player.playSong(firstSong, album.songs, 'album', album.key)
      if (usePlayerStore.getState().currentSong?.id !== firstSong.id) {
        throw new AgentCommandError('PLAYBACK_FAILED', '播放专辑失败')
      }
      return {
        album: albumSummary(album),
        queue_length: album.songs.length,
        started_with: songSummary(firstSong),
      }
    }

    case 'current_like':
      return setCurrentSongLiked(true)

    case 'current_unlike':
      return setCurrentSongLiked(false)

    case 'current_hide':
      return setCurrentSongHidden(true)

    case 'current_unhide':
      return setCurrentSongHidden(false)

    case 'current_add_to_playlist': {
      const playlist = requireString(raw.playlist, 'playlist', 1, 128)
      return addCurrentSongToPlaylist(playlist)
    }

    case 'pause': {
      const player = requireCurrentSong()
      await player.pause()
      if (usePlayerStore.getState().isPlaying) {
        throw new AgentCommandError('PLAYBACK_FAILED', '暂停失败')
      }
      return { is_playing: false }
    }

    case 'resume': {
      const player = requireCurrentSong()
      await player.resume()
      if (!usePlayerStore.getState().isPlaying) {
        throw new AgentCommandError('PLAYBACK_FAILED', '恢复播放失败')
      }
      return { is_playing: true }
    }

    case 'toggle': {
      const player = requireCurrentSong()
      await player.togglePlay()
      return { is_playing: usePlayerStore.getState().isPlaying }
    }

    case 'next': {
      requireCurrentSong()
      await usePlayerStore.getState().playNext()
      const current = usePlayerStore.getState().currentSong
      return { current_song: current ? songSummary(current) : null }
    }

    case 'prev': {
      requireCurrentSong()
      await usePlayerStore.getState().playPrev()
      const current = usePlayerStore.getState().currentSong
      return { current_song: current ? songSummary(current) : null }
    }

    case 'volume_set': {
      const percent = requireInt(raw.percent, 'percent', 0, 100)
      return applyVolume(percent)
    }

    case 'volume_adjust': {
      const delta = requireInt(raw.delta, 'delta', -100, 100)
      if (delta === 0) {
        throw new AgentCommandError('INVALID_ARGUMENT', 'delta 不能为 0')
      }
      const currentPercent = Math.round(usePlayerStore.getState().volume * 100)
      return applyVolume(currentPercent + delta)
    }

    case 'mute_set': {
      const muted = requireBoolean(raw.muted, 'muted')
      if (muted) {
        const result = await muteVolume()
        return { ...result, is_muted: result.muted }
      }
      const result = await unmuteVolume()
      return { ...result, is_muted: result.muted }
    }

    case 'mute_toggle': {
      const result = await toggleVolumeMute()
      return { ...result, is_muted: result.muted }
    }

    case 'seek_abs': {
      const seconds = requireFiniteNumber(raw.seconds, 'seconds')
      if (seconds < 0 || seconds > 86_400) {
        throw new AgentCommandError('INVALID_ARGUMENT', 'seconds 超出允许范围')
      }
      const player = requireCurrentSong()
      const duration = player.duration > 0 ? player.duration : player.currentSong!.duration
      if (!(duration > 0)) {
        throw new AgentCommandError('SEEK_UNAVAILABLE', '当前歌曲时长未知，无法跳转')
      }
      const target = Math.max(0, Math.min(duration, seconds))
      await player.seek(target)
      const after = usePlayerStore.getState()
      return {
        progress_seconds: round2(after.currentTime),
        duration_seconds: round2(duration),
        requested_seconds: round2(target),
      }
    }

    case 'seek_rel': {
      const delta = requireFiniteNumber(raw.delta_seconds, 'delta_seconds')
      if (delta === 0 || Math.abs(delta) > 86_400) {
        throw new AgentCommandError('INVALID_ARGUMENT', 'delta_seconds 超出允许范围')
      }
      const player = requireCurrentSong()
      const duration = player.duration > 0 ? player.duration : player.currentSong!.duration
      if (!(duration > 0)) {
        throw new AgentCommandError('SEEK_UNAVAILABLE', '当前歌曲时长未知，无法跳转')
      }
      const target = Math.max(0, Math.min(duration, player.currentTime + delta))
      await player.seek(target)
      const after = usePlayerStore.getState()
      return {
        progress_seconds: round2(after.currentTime),
        duration_seconds: round2(duration),
        requested_seconds: round2(target),
      }
    }

    case 'mode_set': {
      const mode = raw.mode
      if (mode !== 'list' && mode !== 'loop' && mode !== 'shuffle' && mode !== 'hot') {
        throw new AgentCommandError('INVALID_ARGUMENT', '不支持的播放模式')
      }
      const applied = usePlayQueueStore.getState().applyPlayMode(mode)
      return { play_mode: applied, play_mode_label: PLAY_MODE_LABELS[applied] }
    }

    case 'mode_next': {
      const applied = usePlayQueueStore.getState().cyclePlayMode()
      return { play_mode: applied, play_mode_label: PLAY_MODE_LABELS[applied] }
    }

    case 'lyrics_open': {
      const ui = requireUi()
      // mini 模式内不再退出 mini 去开全屏，而是打开专辑底部的 mini 歌词
      if (ui.getUiState().mini) {
        ui.openMiniLyrics()
        return {
          lyrics_open: false,
          mini_lyrics_open: true,
          mini: true,
          lyrics_style: getLyricsStyleNumber(),
        }
      }
      ui.openLyrics()
      return {
        lyrics_open: true,
        mini_lyrics_open: false,
        mini: false,
        lyrics_style: getLyricsStyleNumber(),
      }
    }

    case 'lyrics_close': {
      const ui = requireUi()
      const style = getLyricsStyleNumber()
      if (ui.getUiState().mini) {
        ui.closeMiniLyrics()
        return { lyrics_open: false, mini_lyrics_open: false, mini: true, lyrics_style: style }
      }
      ui.closeLyrics()
      ui.closeMiniLyrics()
      return { lyrics_open: false, mini_lyrics_open: false, mini: false, lyrics_style: style }
    }

    case 'lyrics_style': {
      const style = requireInt(raw.style, 'style', 1, MAX_IMMERSIVE_LYRICS_STYLE_NUMBER)
      if (!isSupportedImmersiveLyricsStyleNumber(style)) {
        throw new AgentCommandError(
          'INVALID_ARGUMENT',
          'style 必须是当前构建支持的全屏歌词样式编号'
        )
      }
      const ui = requireUi()
      ui.setLyricsStyle(style)
      return { lyrics_open: true, mini_lyrics_open: false, mini: false, lyrics_style: style }
    }

    case 'mini_lyrics_open': {
      const ui = requireUi()
      // 不在 mini 时先进入 mini，再打开 mini 歌词；全程不打开全屏歌词
      if (!ui.getUiState().mini) ui.enterMini()
      ui.openMiniLyrics()
      return {
        mini: true,
        mini_lyrics_open: true,
        lyrics_open: false,
        lyrics_style: getLyricsStyleNumber(),
      }
    }

    case 'mini_lyrics_close': {
      const ui = requireUi()
      ui.closeMiniLyrics()
      return {
        mini: ui.getUiState().mini,
        mini_lyrics_open: false,
        lyrics_open: false,
        lyrics_style: getLyricsStyleNumber(),
      }
    }

    case 'mini_queue_open': {
      const ui = requireUi()
      // 不在 mini 时先进入 mini，再打开正在播放列表；打开列表会收起 mini 歌词
      if (!ui.getUiState().mini) ui.enterMini()
      ui.openMiniQueue()
      return {
        mini: true,
        mini_queue_open: true,
        mini_lyrics_open: false,
        lyrics_open: false,
        lyrics_style: getLyricsStyleNumber(),
      }
    }

    case 'mini_queue_close': {
      const ui = requireUi()
      ui.closeMiniQueue()
      const state = ui.getUiState()
      return {
        mini: state.mini,
        mini_queue_open: false,
        mini_lyrics_open: state.miniLyricsOpen,
        lyrics_open: false,
        lyrics_style: getLyricsStyleNumber(),
      }
    }

    case 'mini_queue_toggle': {
      const ui = requireUi()
      const state = ui.getUiState()
      if (!state.mini) {
        ui.enterMini()
        ui.openMiniQueue()
        return {
          mini: true,
          mini_queue_open: true,
          mini_lyrics_open: false,
          lyrics_open: false,
          lyrics_style: getLyricsStyleNumber(),
        }
      }
      if (state.miniQueueOpen) {
        ui.closeMiniQueue()
        return {
          mini: true,
          mini_queue_open: false,
          mini_lyrics_open: state.miniLyricsOpen,
          lyrics_open: false,
          lyrics_style: getLyricsStyleNumber(),
        }
      }
      ui.openMiniQueue()
      return {
        mini: true,
        mini_queue_open: true,
        mini_lyrics_open: false,
        lyrics_open: false,
        lyrics_style: getLyricsStyleNumber(),
      }
    }

    case 'mini_enter': {
      const ui = requireUi()
      ui.enterMini()
      // 进入 mini 会恢复歌词开关，正在播放列表固定默认收起，按真实状态返回
      const state = ui.getUiState()
      return {
        mini: true,
        mini_lyrics_open: state.miniLyricsOpen,
        mini_queue_open: state.miniQueueOpen,
      }
    }

    case 'mini_exit': {
      const ui = requireUi()
      // 退出 mini 只收起底部面板；歌词开关记忆保留，正在播放列表下次进入仍默认收起
      ui.exitMini()
      return { mini: false, mini_lyrics_open: false }
    }

    default: {
      throw new AgentCommandError('UNSUPPORTED', '不支持的控制命令')
    }
  }
}

/**
 * 唯一命令入口：任何异常都会转成统一错误信封，不抛出到事件循环之外。
 * 导出用于测试与白名单校验。
 */
export async function executeAgentCommand(raw: unknown): Promise<AgentControlResponse> {
  try {
    // 拼音词典按需加载：首次 agent 搜索 / 歌手 / 专辑解析也具备拼音匹配能力（失败保持原文降级）
    await loadPinyinEngine().catch(() => {})
    const data = await dispatchCommand(raw)
    return { ok: true, data }
  } catch (error) {
    if (error instanceof AgentCommandError) {
      return { ok: false, error: { code: error.code, message: error.message } }
    }
    console.error('Agent command failed:', error)
    return {
      ok: false,
      error: { code: 'INTERNAL', message: 'JlocalMusic 内部执行失败' },
    }
  }
}

async function handleAgentEvent(event: { payload: AgentControlRequestEvent }) {
  const payload = event?.payload
  if (!payload || typeof payload.request_id !== 'string' || !payload.request_id) return
  const response = await executeAgentCommand(payload.command)
  if (typeof agentApi.agentControlRespond !== 'function') return
  try {
    await agentApi.agentControlRespond(payload.request_id, response)
  } catch (error) {
    console.warn('Agent control response failed:', error)
  }
}

interface ListenerSlot {
  promise: Promise<UnlistenFn>
  refs: number
}

let listenerSlot: ListenerSlot | null = null
let uiReadyWanted = false
let uiReadyNotified = false

async function flushAgentControlReady(): Promise<void> {
  if (!uiReadyWanted || uiReadyNotified) return
  const slot = listenerSlot
  if (!slot) return
  try {
    await slot.promise
  } catch {
    return
  }
  if (!uiReadyWanted || uiReadyNotified || listenerSlot !== slot) return
  if (typeof agentApi.agentControlReady !== 'function') return
  try {
    await agentApi.agentControlReady()
    uiReadyNotified = true
  } catch (error) {
    console.warn('Agent control ready notification failed:', error)
  }
}

/**
 * 界面监听与曲库首屏都就绪后通知 Rust 控制服务：冷启动的 jlocal-cli 会等到这个信号
 * 才发送命令，避免事件在 WebView 注册监听之前丢失。
 */
export function notifyAgentControlUiReady(): Promise<void> {
  uiReadyWanted = true
  return flushAgentControlReady()
}

/** 引用计数式监听：兼容 React StrictMode 的挂载-卸载-再挂载顺序 */
export function acquireAgentControlListener(): () => void {
  if (!listenerSlot) {
    const promise = listen<AgentControlRequestEvent>(AGENT_CONTROL_EVENT, (event) => {
      void handleAgentEvent(event)
    })
    listenerSlot = { promise, refs: 0 }
    // 监听 promise 解析后若曲库已就绪，flush 会自动通知 ready
    void flushAgentControlReady()
  }
  const slot = listenerSlot
  slot.refs += 1
  let released = false
  return () => {
    if (released) return
    released = true
    slot.refs -= 1
    if (slot.refs <= 0) {
      if (listenerSlot === slot) {
        listenerSlot = null
        uiReadyNotified = false
      }
      void slot.promise.then((unlisten) => unlisten()).catch(() => {})
    }
  }
}
