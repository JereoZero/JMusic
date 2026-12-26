import { useMemo, useCallback } from 'react'
import { useShallow } from 'zustand/shallow'
import { EyeOff } from 'lucide-react'
import { usePlayerStore } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import SongList from '../components/SongList'
import ViewHeader from '../components/ViewHeader'
import { useDebouncedValue, useSongSort, usePersistedSearch } from '../hooks'
import { usePinyinEngine } from '../hooks/usePinyinEngine'
import { useLocateCurrentSong } from '../hooks/useLocateCurrentSong'
import { searchSongs } from '../utils/searchService'
import { toggleSongLike, toggleSongHidden } from '../utils/songActions'
import type { Song } from '../types'

export default function HiddenView() {
  const [searchInput, setSearchInput] = usePersistedSearch('hidden')
  const searchQuery = useDebouncedValue(searchInput, 300)
  const pinyinVersion = usePinyinEngine()

  const currentSongPath = usePlayerStore((s) => s.currentSong?.path) ?? null
  const playSong = usePlayerStore((s) => s.playSong)
  const { listRef, locateCurrent } = useLocateCurrentSong()
  const openAddToPlaylist = usePlaylistDialogStore((s) => s.openAdd)
  const {
    songs,
    isLoading,
    isRefreshing,
    refreshSongPaths,
    likedPaths,
    hiddenPaths,
    batchToggleHidden,
  } = useLibraryStore(
    useShallow((s) => ({
      songs: s.songs,
      isLoading: s.isLoading,
      isRefreshing: s.isRefreshing,
      likedPaths: s.likedPaths,
      hiddenPaths: s.hiddenPaths,
      refreshSongPaths: s.refreshSongPaths,
      batchToggleHidden: s.batchToggleHidden,
    }))
  )

  const hiddenSongs = useMemo(() => {
    return songs.filter((song) => hiddenPaths.has(song.path))
  }, [songs, hiddenPaths])

  const filteredSongs = useMemo(() => {
    void pinyinVersion
    return searchSongs(hiddenSongs, searchQuery)
  }, [hiddenSongs, searchQuery, pinyinVersion])

  const {
    sortedItems: filteredAndSortedSongs,
    titleSort,
    artistSort,
    albumSort,
    durationSort,
    handleTitleSort,
    handleArtistSort,
    handleAlbumSort,
    handleDurationSort,
  } = useSongSort(filteredSongs, undefined, 'hidden', undefined)

  const handlePlaySong = useCallback(
    (song: Song) => {
      playSong(song, filteredAndSortedSongs, 'hidden')
    },
    [playSong, filteredAndSortedSongs]
  )

  // 稳定引用，避免破坏 SongItem 的 memo
  const handleToggleLike = useCallback((path: string) => {
    void toggleSongLike(path)
  }, [])

  const handleToggleHidden = useCallback((path: string) => {
    void toggleSongHidden(path)
  }, [])

  const handleRefresh = useCallback(() => {
    const paths = songs.filter((song) => hiddenPaths.has(song.path)).map((song) => song.path)
    void refreshSongPaths(paths, { zh: '「已隐藏」', en: 'Hidden Songs' })
  }, [songs, hiddenPaths, refreshSongPaths])

  return (
    <div className="h-full flex flex-col select-none">
      <ViewHeader
        title="已隐藏"
        count={filteredAndSortedSongs.length}
        totalCount={hiddenSongs.length}
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        onRefresh={handleRefresh}
        isLoading={isLoading || isRefreshing}
        onLocateCurrent={locateCurrent}
      />

      <div className="px-6 py-3 border-b border-[color:var(--hairline)] bg-[var(--surface-1)] transition-colors duration-300">
        <p className="text-[12px] text-zinc-500">
          隐藏的歌曲会从本地音乐、我喜欢、播放历史、歌单、专辑 /
          歌手详情中过滤，也不会被加入新的播放队列。点击取消隐藏按钮可恢复显示。
        </p>
      </div>

      <SongList
        ref={listRef}
        songs={filteredAndSortedSongs}
        currentSongPath={currentSongPath}
        likedPaths={likedPaths}
        hiddenPaths={hiddenPaths}
        onPlay={handlePlaySong}
        onToggleLike={handleToggleLike}
        onToggleHidden={handleToggleHidden}
        onBatchHide={batchToggleHidden}
        onBatchAddToPlaylist={openAddToPlaylist}
        showLikeButton={false}
        showHiddenButton
        showAddToPlaylist={false}
        restoreOnlyContextMenu
        showHeader
        onTitleSort={handleTitleSort}
        onArtistSort={handleArtistSort}
        onAlbumSort={handleAlbumSort}
        onDurationSort={handleDurationSort}
        durationSort={durationSort}
        searchQuery={searchQuery}
        titleSort={titleSort}
        artistSort={artistSort}
        albumSort={albumSort}
        emptyIcon={<EyeOff size={22} />}
        emptyTitle="暂无隐藏的歌曲"
        emptyDescription="在本地音乐中点击隐藏按钮可将歌曲移到这里"
        isLoading={isLoading}
      />
    </div>
  )
}
