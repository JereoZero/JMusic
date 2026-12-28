import type { Song } from '../types'
import { readStorageString, removeStorageItem, writeStorageJSON } from '../utils/storage'
import { pickStartupMiniQueueIndex } from '../utils/startupMiniQueue'

export type PersistedQueueSource =
  'liked' | 'local' | 'history' | 'hidden' | 'album' | 'artist' | 'playlist'

const QUEUE_SOURCES: ReadonlySet<string> = new Set([
  'liked',
  'local',
  'history',
  'hidden',
  'album',
  'artist',
  'playlist',
])

/** 旧版 Zustand persist 整包队列快照 key（升级时一次性迁移） */
export const PLAY_QUEUE_LEGACY_KEY = 'play-queue'
/** 高频小状态快照：当前曲目、索引与来源上下文，切歌只写这个 key */
export const PLAY_QUEUE_SESSION_KEY = 'play-queue-session'
/** 低频结构快照：紧凑队列条目与曲目展示元数据，仅队列结构变化时写入 */
export const PLAY_QUEUE_STRUCTURE_KEY = 'play-queue-structure'

const SESSION_VERSION = 1
const STRUCTURE_VERSION = 2

export interface PlayQueueSessionPayload {
  version: typeof SESSION_VERSION
  currentIndex: number
  lastSongPath: string | null
  queueSource: PersistedQueueSource
  queueSourceKey: string | null
  lastSong: Song | null
}

export interface PlayQueueStructureInput {
  queue: Song[]
  queueIds: string[]
  originalQueue: Song[]
  originalQueueIds: string[]
}

interface PlayQueueStructurePayload {
  version: typeof STRUCTURE_VERSION
  /** 去重后的曲目元数据：[path, id, title, artist, album, duration, album_artist?] */
  songs: CompactSongTuple[]
  /** 队列条目：[条目唯一 id, songs 数组下标] */
  queue: CompactQueueEntry[]
  /** 原始队列条目：[条目唯一 id, songs 数组下标] */
  original: CompactQueueEntry[]
}

type CompactSongTuple = [string, string, string, string, string, number, string?]
type CompactQueueEntry = [string, number]

interface LegacyQueueState {
  queue?: unknown
  originalQueue?: unknown
  currentIndex?: unknown
  lastSongPath?: unknown
  queueSource?: unknown
  queueSourceKey?: unknown
  queueIds?: unknown
  originalQueueIds?: unknown
}

const DEFAULT_SESSION: PlayQueueSessionPayload = {
  version: SESSION_VERSION,
  currentIndex: -1,
  lastSongPath: null,
  queueSource: 'local',
  queueSourceKey: null,
  lastSong: null,
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function parseJSON(raw: string | null): unknown {
  if (!raw) return null
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return null
  }
}

function normalizeQueueSource(value: unknown): PersistedQueueSource {
  return typeof value === 'string' && QUEUE_SOURCES.has(value)
    ? (value as PersistedQueueSource)
    : 'local'
}

function normalizeQueueSourceKey(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function normalizeSong(raw: unknown): Song | null {
  if (!isRecord(raw) || typeof raw.path !== 'string' || raw.path.length === 0) return null
  const song: Song = {
    id: typeof raw.id === 'string' ? raw.id : '',
    title: typeof raw.title === 'string' ? raw.title : '',
    artist: typeof raw.artist === 'string' ? raw.artist : '',
    album: typeof raw.album === 'string' ? raw.album : '',
    duration: typeof raw.duration === 'number' && Number.isFinite(raw.duration) ? raw.duration : 0,
    path: raw.path,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : '',
  }
  if (typeof raw.album_artist === 'string' || raw.album_artist === null) {
    song.album_artist = raw.album_artist
  }
  if (typeof raw.file_mtime === 'number' && Number.isFinite(raw.file_mtime)) {
    song.file_mtime = raw.file_mtime
  }
  if (typeof raw.track_number === 'number' && Number.isFinite(raw.track_number)) {
    song.track_number = raw.track_number
  }
  return song
}

function compactSong(song: Song): CompactSongTuple {
  const tuple: CompactSongTuple = [
    song.path,
    typeof song.id === 'string' ? song.id : '',
    typeof song.title === 'string' ? song.title : '',
    typeof song.artist === 'string' ? song.artist : '',
    typeof song.album === 'string' ? song.album : '',
    typeof song.duration === 'number' && Number.isFinite(song.duration) ? song.duration : 0,
  ]
  if (typeof song.album_artist === 'string' && song.album_artist.length > 0) {
    tuple.push(song.album_artist)
  }
  return tuple
}

function expandCompactSong(raw: unknown): Song | null {
  if (!Array.isArray(raw) || typeof raw[0] !== 'string' || raw[0].length === 0) return null
  const path = raw[0]
  const id = typeof raw[1] === 'string' ? raw[1] : ''
  const title = typeof raw[2] === 'string' ? raw[2] : ''
  const artist = typeof raw[3] === 'string' ? raw[3] : ''
  const album = typeof raw[4] === 'string' ? raw[4] : ''
  const duration = typeof raw[5] === 'number' && Number.isFinite(raw[5]) ? raw[5] : 0
  const song: Song = { id, title, artist, album, duration, path, created_at: '' }
  if (typeof raw[6] === 'string' && raw[6].length > 0) song.album_artist = raw[6]
  return song
}

function encodeStructure(input: PlayQueueStructureInput): PlayQueueStructurePayload {
  const songs: CompactSongTuple[] = []
  const songIndexByPath = new Map<string, number>()

  const encodeEntries = (list: Song[], ids: string[]): CompactQueueEntry[] => {
    const entries: CompactQueueEntry[] = []
    for (let i = 0; i < list.length; i++) {
      const song = list[i]
      if (!song || typeof song.path !== 'string' || song.path.length === 0) continue
      let songIndex = songIndexByPath.get(song.path)
      if (songIndex === undefined) {
        songIndex = songs.length
        songIndexByPath.set(song.path, songIndex)
        songs.push(compactSong(song))
      }
      const entryId = typeof ids[i] === 'string' ? ids[i] : ''
      entries.push([entryId, songIndex])
    }
    return entries
  }

  return {
    version: STRUCTURE_VERSION,
    songs,
    queue: encodeEntries(input.queue, input.queueIds),
    original: encodeEntries(input.originalQueue, input.originalQueueIds),
  }
}

function decodeStructure(raw: unknown): PlayQueueStructureInput | null {
  if (!isRecord(raw) || raw.version !== STRUCTURE_VERSION) return null
  if (!Array.isArray(raw.songs) || !Array.isArray(raw.queue) || !Array.isArray(raw.original)) {
    return null
  }
  const songs: Song[] = []
  for (const item of raw.songs) {
    const song = expandCompactSong(item)
    if (!song) return null
    songs.push(song)
  }
  const decodeEntries = (entries: unknown[]): { list: Song[]; ids: string[] } | null => {
    const list: Song[] = []
    const ids: string[] = []
    for (const entry of entries) {
      if (!Array.isArray(entry)) return null
      const id = typeof entry[0] === 'string' ? entry[0] : ''
      const songIndex = entry[1]
      if (!Number.isInteger(songIndex) || songIndex < 0 || songIndex >= songs.length) return null
      list.push(songs[songIndex])
      ids.push(id)
    }
    return { list, ids }
  }
  const queue = decodeEntries(raw.queue)
  const original = decodeEntries(raw.original)
  if (!queue || !original) return null
  return {
    queue: queue.list,
    queueIds: queue.ids,
    originalQueue: original.list,
    originalQueueIds: original.ids,
  }
}

function parseSession(raw: unknown): PlayQueueSessionPayload | null {
  if (!isRecord(raw) || raw.version !== SESSION_VERSION) return null
  const currentIndex =
    typeof raw.currentIndex === 'number' && Number.isInteger(raw.currentIndex)
      ? raw.currentIndex
      : -1
  const lastSongPath =
    typeof raw.lastSongPath === 'string' && raw.lastSongPath.length > 0 ? raw.lastSongPath : null
  return {
    version: SESSION_VERSION,
    currentIndex,
    lastSongPath,
    queueSource: normalizeQueueSource(raw.queueSource),
    queueSourceKey: normalizeQueueSourceKey(raw.queueSourceKey),
    lastSong: normalizeSong(raw.lastSong),
  }
}

function parseLegacyState(raw: unknown): LegacyQueueState | null {
  if (!isRecord(raw)) return null
  const state = isRecord(raw.state) ? raw.state : raw
  if ('queue' in state || 'originalQueue' in state) return state as LegacyQueueState
  return null
}

function normalizeSongArray(raw: unknown, rawIds: unknown): { list: Song[]; ids: string[] } {
  const list: Song[] = []
  const ids: string[] = []
  if (!Array.isArray(raw)) return { list, ids }
  const idList = Array.isArray(rawIds) ? rawIds : []
  raw.forEach((item, index) => {
    const song = normalizeSong(item)
    if (!song) return
    list.push(song)
    ids.push(typeof idList[index] === 'string' ? idList[index] : '')
  })
  return { list, ids }
}

function migrateLegacyState(raw: unknown): {
  session: PlayQueueSessionPayload
  structure: PlayQueueStructureInput
} | null {
  const legacy = parseLegacyState(raw)
  if (!legacy) return null
  const queue = normalizeSongArray(legacy.queue, legacy.queueIds)
  const originalQueue = normalizeSongArray(legacy.originalQueue, legacy.originalQueueIds)
  const requestedIndex =
    typeof legacy.currentIndex === 'number' && Number.isInteger(legacy.currentIndex)
      ? legacy.currentIndex
      : -1
  const requestedPath =
    typeof legacy.lastSongPath === 'string' && legacy.lastSongPath.length > 0
      ? legacy.lastSongPath
      : null
  let currentIndex = requestedIndex
  let lastSongPath = requestedPath
  let lastSong: Song | null = null
  if (queue.list.length > 0) {
    const picked = pickStartupMiniQueueIndex({
      queue: queue.list,
      lastSongPath: requestedPath,
      currentIndex: requestedIndex,
    })
    if (picked >= 0) {
      currentIndex = picked
      lastSong = queue.list[picked]
      lastSongPath = lastSong.path
    }
  }
  const structure: PlayQueueStructureInput = {
    queue: queue.list,
    queueIds: queue.ids,
    originalQueue: originalQueue.list.length > 0 ? originalQueue.list : queue.list,
    originalQueueIds: originalQueue.list.length > 0 ? originalQueue.ids : [...queue.ids],
  }
  return {
    session: {
      version: SESSION_VERSION,
      currentIndex,
      lastSongPath,
      queueSource: normalizeQueueSource(legacy.queueSource),
      queueSourceKey: normalizeQueueSourceKey(legacy.queueSourceKey),
      lastSong,
    },
    structure,
  }
}

export function loadInitialPlayQueueSession(): PlayQueueSessionPayload {
  const session = parseSession(parseJSON(readStorageString('local', PLAY_QUEUE_SESSION_KEY)))
  if (session) return session

  const migrated = migrateLegacyState(parseJSON(readStorageString('local', PLAY_QUEUE_LEGACY_KEY)))
  if (!migrated) return { ...DEFAULT_SESSION }

  const wroteStructure = writeStorageJSON(
    'local',
    PLAY_QUEUE_STRUCTURE_KEY,
    encodeStructure(migrated.structure)
  )
  const wroteSession = writeStorageJSON('local', PLAY_QUEUE_SESSION_KEY, migrated.session)
  if (wroteStructure && wroteSession) removeStorageItem('local', PLAY_QUEUE_LEGACY_KEY)
  return migrated.session
}

export function loadPersistedPlayQueueStructure(): PlayQueueStructureInput | null {
  const stored = decodeStructure(parseJSON(readStorageString('local', PLAY_QUEUE_STRUCTURE_KEY)))
  if (stored) return stored
  const legacy = migrateLegacyState(parseJSON(readStorageString('local', PLAY_QUEUE_LEGACY_KEY)))
  return legacy?.structure ?? null
}

export function writePersistedPlayQueueStructure(input: PlayQueueStructureInput): void {
  if (input.queue.length === 0 && input.originalQueue.length === 0) {
    removeStorageItem('local', PLAY_QUEUE_STRUCTURE_KEY)
    removeStorageItem('local', PLAY_QUEUE_LEGACY_KEY)
    return
  }
  const wrote = writeStorageJSON('local', PLAY_QUEUE_STRUCTURE_KEY, encodeStructure(input))
  if (wrote) removeStorageItem('local', PLAY_QUEUE_LEGACY_KEY)
}

export function writePersistedPlayQueueSession(session: PlayQueueSessionPayload): void {
  writeStorageJSON('local', PLAY_QUEUE_SESSION_KEY, session)
}
