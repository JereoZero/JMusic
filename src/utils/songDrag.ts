import type { Song } from '../types'

/** 内部歌曲拖拽的自定义 MIME，避免和队列拖拽的 text/plain 索引混淆 */
export const SONG_DRAG_MIME = 'application/x-jlocal-song-paths'

interface ActiveSongDrag {
  paths: string[]
  source: 'song-list' | 'other'
  listId?: string
  fromIndex?: number
}

let activeDrag: ActiveSongDrag | null = null

export interface SongDragStartOptions {
  source?: 'song-list' | 'other'
  listId?: string
  fromIndex?: number
}

export function startSongDrag(
  e: React.DragEvent,
  songs: Song[],
  options: SongDragStartOptions = {}
) {
  const paths = songs.map((s) => s.path)
  if (paths.length === 0) return
  activeDrag = {
    paths,
    source: options.source ?? 'other',
    listId: options.listId,
    fromIndex: options.fromIndex,
  }
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'copyMove'
    e.dataTransfer.setData(SONG_DRAG_MIME, JSON.stringify(paths))
    // 给外部应用一个可读文本，但不会用于内部识别
    e.dataTransfer.setData('text/plain', songs.map((s) => `${s.title} - ${s.artist}`).join('\n'))
  }
}

export function endSongDrag() {
  activeDrag = null
}

export function getActiveSongDrag(): ActiveSongDrag | null {
  return activeDrag
}

export function hasSongDrag(e?: React.DragEvent | DragEvent): boolean {
  if (activeDrag) return true
  const types = e?.dataTransfer?.types
  if (!types) return false
  return Array.from(types).includes(SONG_DRAG_MIME)
}

export function readSongDragPaths(e: React.DragEvent): string[] {
  if (activeDrag) return activeDrag.paths
  try {
    const raw = e.dataTransfer?.getData(SONG_DRAG_MIME)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === 'string') : []
  } catch {
    return []
  }
}

/** 把拖拽携带的路径还原成当前曲库里的 Song 对象（队列操作需要完整对象） */
export function resolveDraggedSongs(e: React.DragEvent, allSongs: Song[]): Song[] {
  const paths = readSongDragPaths(e)
  if (paths.length === 0) return []
  const map = new Map(allSongs.map((s) => [s.path, s]))
  return paths.map((p) => map.get(p)).filter((s): s is Song => Boolean(s))
}

export function resetSongDragForTests() {
  activeDrag = null
}
