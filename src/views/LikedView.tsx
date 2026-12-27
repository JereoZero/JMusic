import { useMemo, useCallback } from 'react'
import { useShallow } from 'zustand/shallow'
import { Heart } from 'lucide-react'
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

export default function LikedView() {
  const [searchInput, setSearchInput] = usePersistedSearch('liked')
  const searchQuery = useDebouncedValue(searchInput, 300)
  const pinyinVersion = usePinyinEngine()

  const currentSongPath = usePlayerStore((s) => s.currentSong?.path) ?? null
  const playSong = usePlayerStore((s) => s.playSong)
  const playMode = usePlayerSettingsStore((s) => s.settings.playMode)
  const { listRef, locateCurrent } = useLocateCurrentSong()
  const openAddToPlaylist = usePlaylistDialogStore((s) => s.openAdd)
  const {
    songs,
    isLoading,
    isRefreshing,
    refreshSongPaths,
    likedPaths,
    hiddenPaths,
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
      refreshSongPaths: s.refreshSongPaths,
      toggleLike: s.toggleLike,
      toggleHidden: s.toggleHidden,
      batchToggleLike: s.batchToggleLike,
      batchToggleHidden: s.batchToggleHidden,
    }))
  )

  const likedSongs = useMemo(() => {
    return songs.filter((song) => likedPaths.has(song.path) && !hiddenPaths.has(song.path))
  }, [songs, likedPaths, hiddenPaths])

  const filteredSongs = useMemo(() => {
    void pinyinVersion
    return searchSongs(likedSongs, searchQuery)
  }, [likedSongs, searchQuery, pinyinVersion])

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
  } = useSongSort(filteredSongs, undefined, 'liked', undefined)

  const handlePlaySong = useCallback(
    (song: Song) => {
      playSong(song, filteredAndSortedSongs, 'liked')
    },
    [playSong, filteredAndSortedSongs]
  )

  const handlePlayAll = useCallback(() => {
    const startSong = pickPlayAllStartSong(filteredAndSortedSongs, playMode, currentSongPath)
    if (!startSong) return
    playSong(startSong, filteredAndSortedSongs, 'liked')
    notifyCollectionPlayAll('liked', filteredAndSortedSongs.length, playMode)
  }, [playSong, filteredAndSortedSongs, playMode, currentSongPath])

  // 「我喜欢」刷新：只刷新喜欢列表里这些歌曲的标签 / 封面 / 歌词，不重扫整个曲库
  const handleRefresh = useCallback(() => {
    const paths = songs.filter((song) => likedPaths.has(song.path)).map((song) => song.path)
    void refreshSongPaths(paths, { zh: '「我喜欢」', en: 'Liked Songs' })
  }, [songs, likedPaths, refreshSongPaths])

  return (
    <div className="h-full flex flex-col select-none">
      <ViewHeader
        title="我喜欢"
        count={filteredAndSortedSongs.length}
        totalCount={likedSongs.length}
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        onRefresh={handleRefresh}
        isLoading={isLoading || isRefreshing}
        onLocateCurrent={locateCurrent}
        actions={
          filteredAndSortedSongs.length > 0 ? (
            <PlayAllButton size="md" onPlayAll={handlePlayAll} />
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
        emptyIcon={<Heart size={22} />}
        emptyTitle="暂无喜欢的歌曲"
        emptyDescription="点击歌曲旁边的爱心图标添加到我喜欢"
        isLoading={isLoading}
        source="liked"
      />
    </div>
  )
}
