import { useMemo, useCallback } from 'react'
import { useShallow } from 'zustand/shallow'
import { Music } from 'lucide-react'
import { usePlayerStore } from '../stores/playerStore'
import { usePlayerSettingsStore } from '../stores/playQueueStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import SongList from '../components/SongList'
import ViewHeader from '../components/ViewHeader'
import PlayAllButton from '../components/PlayAllButton'
import { useDebouncedValue, useSongSort, usePersistedSearch } from '../hooks'
import { usePinyinEngine } from '../hooks/usePinyinEngine'
import { useLocateCurrentSong } from '../hooks/useLocateCurrentSong'
import { searchSongs } from '../utils/searchService'
import { pickPlayAllStartSong } from '../utils/playAll'
import { notifyCollectionPlayAll } from '../utils/playbackFeedback'
import type { Song } from '../types'

export default function LocalView() {
  const {
    songs,
    isLoading,
    isRefreshing,
    refreshAll,
    likedPaths,
    hiddenPaths,
    playCounts,
    toggleLike,
    toggleHidden,
    batchToggleLike,
    batchToggleHidden,
  } = useLibraryStore(
    useShallow((s) => ({
      songs: s.songs,
      isLoading: s.isLoading,
      isRefreshing: s.isRefreshing,
      likedPaths: s.likedPaths,
      hiddenPaths: s.hiddenPaths,
      playCounts: s.playCounts,
      refreshAll: s.refreshAll,
      toggleLike: s.toggleLike,
      toggleHidden: s.toggleHidden,
      batchToggleLike: s.batchToggleLike,
      batchToggleHidden: s.batchToggleHidden,
    }))
  )
  const currentSongPath = usePlayerStore((s) => s.currentSong?.path) ?? null
  const playSong = usePlayerStore((s) => s.playSong)
  const playMode = usePlayerSettingsStore((s) => s.settings.playMode)
  const { listRef, locateCurrent } = useLocateCurrentSong()
  const openAddToPlaylist = usePlaylistDialogStore((s) => s.openAdd)
  const [searchInput, setSearchInput] = usePersistedSearch('local')

  const searchQuery = useDebouncedValue(searchInput, 300)
  const pinyinVersion = usePinyinEngine()

  const visibleSongs = useMemo(
    () => songs.filter((s) => !hiddenPaths.has(s.path)),
    [songs, hiddenPaths]
  )
  const filteredSongs = useMemo(() => {
    void pinyinVersion
    return searchSongs(visibleSongs, searchQuery)
  }, [visibleSongs, searchQuery, pinyinVersion])

  const {
    sortedItems: filteredAndSortedSongs,
    titleSort,
    artistSort,
    albumSort,
    playCountSort,
    durationSort,
    handleTitleSort,
    handleArtistSort,
    handleAlbumSort,
    handlePlayCountSort,
    handleDurationSort,
  } = useSongSort(filteredSongs, likedPaths, 'local', playCounts, {
    resetSortOnMount: true,
    defaultPlayCountSort: 'count-desc',
  })

  const handlePlaySong = useCallback(
    (song: Song) => playSong(song, filteredAndSortedSongs, 'local'),
    [playSong, filteredAndSortedSongs]
  )

  const handlePlayAll = useCallback(() => {
    const startSong = pickPlayAllStartSong(filteredAndSortedSongs, playMode, currentSongPath)
    if (!startSong) return
    playSong(startSong, filteredAndSortedSongs, 'local')
    notifyCollectionPlayAll('local', filteredAndSortedSongs.length, playMode)
  }, [playSong, filteredAndSortedSongs, playMode, currentSongPath])

  return (
    <div className="h-full flex flex-col select-none">
      <ViewHeader
        title="本地"
        count={filteredAndSortedSongs.length}
        totalCount={visibleSongs.length}
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        onRefresh={refreshAll}
        isLoading={isLoading || isRefreshing}
        onLocateCurrent={locateCurrent}
        actions={
          filteredAndSortedSongs.length > 0 ? (
            <PlayAllButton size="md" onPlayAll={handlePlayAll} ariaLabel="播放本地音乐全部歌曲" />
          ) : null
        }
      />
      <SongList
        ref={listRef}
        songs={filteredAndSortedSongs}
        currentSongPath={currentSongPath}
        likedPaths={likedPaths}
        hiddenPaths={hiddenPaths}
        onPlay={handlePlaySong}
        onToggleLike={toggleLike}
        onToggleHidden={toggleHidden}
        onBatchLike={batchToggleLike}
        onBatchHide={batchToggleHidden}
        onBatchAddToPlaylist={openAddToPlaylist}
        playCounts={playCounts}
        showPlayCount
        showHeader
        onTitleSort={handleTitleSort}
        onArtistSort={handleArtistSort}
        onAlbumSort={handleAlbumSort}
        onPlayCountSort={handlePlayCountSort}
        onDurationSort={handleDurationSort}
        durationSort={durationSort}
        searchQuery={searchQuery}
        titleSort={titleSort}
        artistSort={artistSort}
        albumSort={albumSort}
        playCountSort={playCountSort}
        emptyIcon={<Music size={22} />}
        emptyTitle="暂无歌曲"
        emptyDescription="请添加音乐文件夹"
        isLoading={isLoading}
        source="local"
      />
    </div>
  )
}
