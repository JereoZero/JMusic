import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Disc3, History, ListMusic, Music, Search, User, X } from 'lucide-react'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistStore } from '../stores/playlistStore'
import { usePlayerStore } from '../stores/playerStore'
import { useEntityNavStore } from '../stores/entityNavStore'
import { useRecentSearchStore } from '../stores/recentSearchStore'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { cn } from '../utils/cn'
import { prepareSearchQuery, matchesSearchFields } from '../utils/pinyinMatch'
import { groupSongsByAlbum, filterAlbums, type Album } from '../utils/albums'
import { groupSongsByArtist, filterArtists, type Artist } from '../utils/artists'
import type { Song } from '../types'
import type { PlaylistSummary } from '../types'

interface GlobalCommandPaletteProps {
  open: boolean
  onClose: () => void
}

type PaletteItem =
  | { id: string; kind: 'recent'; query: string }
  | { id: string; kind: 'song'; song: Song }
  | { id: string; kind: 'album'; album: Album }
  | { id: string; kind: 'artist'; artist: Artist }
  | { id: string; kind: 'playlist'; playlist: PlaylistSummary }

const MAX_SONGS = 8
const MAX_ENTITIES = 5
const MAX_PLAYLISTS = 5

export default function GlobalCommandPalette({ open, onClose }: GlobalCommandPaletteProps) {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const songs = useLibraryStore((s) => s.songs)
  const hiddenPaths = useLibraryStore((s) => s.hiddenPaths)
  const playlists = usePlaylistStore((s) => s.playlists)
  const recentSearches = useRecentSearchStore((s) => s.items)

  useEscapeLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveIndex(0)
    void usePlaylistStore.getState().fetchPlaylists()
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open])

  const visibleSongs = useMemo(
    () => songs.filter((song) => !hiddenPaths.has(song.path)),
    [songs, hiddenPaths]
  )
  const allAlbums = useMemo(() => groupSongsByAlbum(visibleSongs), [visibleSongs])
  const allArtists = useMemo(() => groupSongsByArtist(visibleSongs), [visibleSongs])

  const trimmedQuery = query.trim()
  const prepared = useMemo(() => prepareSearchQuery(trimmedQuery), [trimmedQuery])

  const groups = useMemo(() => {
    if (!prepared) {
      return {
        songs: [] as Song[],
        albums: [] as Album[],
        artists: [] as Artist[],
        playlists: [] as PlaylistSummary[],
      }
    }
    return {
      songs: visibleSongs
        .filter((song) => matchesSearchFields([song.title, song.artist, song.album], prepared))
        .slice(0, MAX_SONGS),
      albums: filterAlbums(allAlbums, trimmedQuery).slice(0, MAX_ENTITIES),
      artists: filterArtists(allArtists, trimmedQuery).slice(0, MAX_ENTITIES),
      playlists: playlists
        .filter((playlist) => matchesSearchFields([playlist.name], prepared))
        .slice(0, MAX_PLAYLISTS),
    }
  }, [prepared, trimmedQuery, visibleSongs, allAlbums, allArtists, playlists])

  const flatItems = useMemo<PaletteItem[]>(() => {
    if (!trimmedQuery) {
      return recentSearches.map((recent) => ({
        id: `recent:${recent}`,
        kind: 'recent' as const,
        query: recent,
      }))
    }
    return [
      ...groups.songs.map((song) => ({
        id: `song:${song.path}`,
        kind: 'song' as const,
        song,
      })),
      ...groups.albums.map((album) => ({
        id: `album:${album.key}`,
        kind: 'album' as const,
        album,
      })),
      ...groups.artists.map((artist) => ({
        id: `artist:${artist.key}`,
        kind: 'artist' as const,
        artist,
      })),
      ...groups.playlists.map((playlist) => ({
        id: `playlist:${playlist.id}`,
        kind: 'playlist' as const,
        playlist,
      })),
    ]
  }, [trimmedQuery, recentSearches, groups])

  const indexById = useMemo(() => {
    const map = new Map<string, number>()
    flatItems.forEach((item, index) => map.set(item.id, index))
    return map
  }, [flatItems])

  useEffect(() => {
    setActiveIndex((prev) => {
      if (flatItems.length === 0) return 0
      return Math.min(Math.max(prev, 0), flatItems.length - 1)
    })
  }, [flatItems])

  useEffect(() => {
    if (!open) return
    const el = listRef.current?.querySelector(
      `[data-palette-index="${activeIndex}"]`
    ) as HTMLElement | null
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex, open])

  const runItem = (item: PaletteItem) => {
    const remember = () => {
      if (trimmedQuery) {
        useRecentSearchStore.getState().add(trimmedQuery)
      }
    }
    if (item.kind === 'recent') {
      setQuery(item.query)
      useRecentSearchStore.getState().add(item.query)
      inputRef.current?.focus()
      return
    }
    remember()
    if (item.kind === 'song') {
      void usePlayerStore.getState().playSong(item.song, visibleSongs, 'local')
      onClose()
      return
    }
    if (item.kind === 'album') {
      useEntityNavStore.getState().navigate({ type: 'album', key: item.album.key })
      onClose()
      return
    }
    if (item.kind === 'artist') {
      useEntityNavStore.getState().navigate({ type: 'artist', key: item.artist.key })
      onClose()
      return
    }
    useEntityNavStore.getState().navigate({ type: 'playlist', id: item.playlist.id })
    onClose()
  }

  if (!open) return null

  const renderRow = (
    item: PaletteItem,
    label: string,
    subtitle: string | undefined,
    icon: React.ReactNode
  ) => {
    const index = indexById.get(item.id) ?? 0
    const active = index === activeIndex
    return (
      <button
        key={item.id}
        type="button"
        role="option"
        aria-selected={active}
        data-palette-index={index}
        onMouseEnter={() => setActiveIndex(index)}
        onClick={() => runItem(item)}
        className={cn(
          'w-full flex items-center gap-3 px-3 h-11 rounded-[12px] text-left transition-colors',
          active ? 'bg-white/[0.09] text-white' : 'text-zinc-300 hover:bg-white/[0.05]'
        )}
      >
        <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-zinc-400">
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px]">{label}</span>
          {subtitle && (
            <span className="block truncate text-[11px] text-zinc-500 mt-0.5">{subtitle}</span>
          )}
        </span>
      </button>
    )
  }

  const sectionTitle = (text: string) => (
    <div className="px-3 pt-2 pb-1 text-[11px] text-zinc-500">{text}</div>
  )

  return createPortal(
    <div
      className="fixed inset-0 z-[180] flex items-start justify-center bg-[var(--scrim)] px-4 pt-[12vh]"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="w-[600px] max-w-full max-h-[70vh] flex flex-col overflow-hidden rounded-[24px] bg-[var(--surface-1)] border border-[color:var(--hairline)] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.85)]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="全局搜索"
      >
        <div className="flex items-center gap-2 border-b border-[color:var(--hairline)] px-4">
          <Search size={17} className="text-zinc-500 flex-shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActiveIndex(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                if (flatItems.length > 0) {
                  setActiveIndex((prev) => (prev + 1) % flatItems.length)
                }
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                if (flatItems.length > 0) {
                  setActiveIndex((prev) => (prev - 1 + flatItems.length) % flatItems.length)
                }
              } else if (e.key === 'Enter') {
                e.preventDefault()
                const item = flatItems[activeIndex]
                if (item) runItem(item)
              }
            }}
            placeholder="搜索歌曲、专辑、歌手或歌单…"
            aria-label="全局搜索"
            className="h-14 flex-1 bg-transparent text-[14px] text-white placeholder:text-zinc-600 outline-none"
          />
          {query && (
            <button
              type="button"
              aria-label="清空全局搜索"
              onClick={() => {
                setQuery('')
                setActiveIndex(0)
                inputRef.current?.focus()
              }}
              className="p-1.5 rounded-full text-zinc-500 hover:text-white"
            >
              <X size={14} />
            </button>
          )}
          <kbd className="flex-shrink-0 rounded-md border border-[color:var(--hairline)] px-1.5 py-0.5 text-[10px] text-zinc-500">
            Esc
          </kbd>
        </div>

        <div
          ref={listRef}
          role="listbox"
          aria-label="全局搜索结果"
          className="flex-1 overflow-y-auto p-2"
        >
          {!trimmedQuery ? (
            recentSearches.length > 0 ? (
              <>
                {sectionTitle('最近搜索')}
                {flatItems.map((item) =>
                  item.kind === 'recent'
                    ? renderRow(item, item.query, undefined, <History size={14} />)
                    : null
                )}
              </>
            ) : (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <p className="text-[13px] font-medium text-zinc-300">全局搜索</p>
                <p className="mt-1 text-[11px] text-zinc-600">
                  输入歌名、专辑、歌手或歌单名，回车播放或跳转；↑↓ 选择，Esc 关闭
                </p>
              </div>
            )
          ) : flatItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <p className="text-[13px] font-medium text-zinc-300">未找到匹配结果</p>
              <p className="mt-1 text-[11px] text-zinc-600">
                换个关键词试试，支持中文、拼音全拼或首字母
              </p>
            </div>
          ) : (
            <>
              {groups.songs.length > 0 && (
                <>
                  {sectionTitle('歌曲')}
                  {groups.songs.map((song) =>
                    renderRow(
                      { id: `song:${song.path}`, kind: 'song', song },
                      song.title,
                      `${song.artist}${song.album ? ` · ${song.album}` : ''}`,
                      <Music size={14} />
                    )
                  )}
                </>
              )}
              {groups.albums.length > 0 && (
                <>
                  {sectionTitle('专辑')}
                  {groups.albums.map((album) =>
                    renderRow(
                      { id: `album:${album.key}`, kind: 'album', album },
                      album.name,
                      `${album.artist} · ${album.songs.length} 首`,
                      <Disc3 size={14} />
                    )
                  )}
                </>
              )}
              {groups.artists.length > 0 && (
                <>
                  {sectionTitle('歌手')}
                  {groups.artists.map((artist) =>
                    renderRow(
                      { id: `artist:${artist.key}`, kind: 'artist', artist },
                      artist.name,
                      `${artist.songs.length} 首 · ${artist.albumCount} 张专辑`,
                      <User size={14} />
                    )
                  )}
                </>
              )}
              {groups.playlists.length > 0 && (
                <>
                  {sectionTitle('歌单')}
                  {groups.playlists.map((playlist) =>
                    renderRow(
                      { id: `playlist:${playlist.id}`, kind: 'playlist', playlist },
                      playlist.name,
                      `${playlist.song_count} 首`,
                      <ListMusic size={14} />
                    )
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
