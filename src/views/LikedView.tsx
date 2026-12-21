import { useMemo, useCallback } from 'react'
import { useShallow } from 'zustand/shallow'
import { Heart, Play } from 'lucide-react'
import { usePlayerStore } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import SongList from '../components/SongList'
import ViewHeader from '../components/ViewHeader'
import { useDebouncedValue, useSongSort, usePersistedSearch } from '../hooks'
import { useLocateCurrentSong } from '../hooks/useLocateCurrentSong'
import { filterSongs } from '../utils/songUtils'
import { getOnPrimary } from '../config/themes'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import type { Song } from '../types'

export default function LikedView() {
  const [searchInput, setSearchInput] = usePersistedSearch('liked')
  const searchQuery = useDebouncedValue(searchInput, 300)

  const currentSongPath = usePlayerStore((s) => s.currentSong?.path) ?? null
  const playSong = usePlayerStore((s) => s.playSong)
  const { listRef, locateCurrent } = useLocateCurrentSong()
  const openAddToPlaylist = usePlaylistDialogStore((s) => s.openAdd)
  const {
    songs,
    isLoading,
    refreshAll,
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
      likedPaths: s.likedPaths,
      hiddenPaths: s.hiddenPaths,
      refreshAll: s.refreshAll,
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
    return filterSongs(likedSongs, searchQuery)
  }, [likedSongs, searchQuery])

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
    if (filteredAndSortedSongs.length === 0) return
    // 随机挑一首作为起点，避免每次「播放全部」都固定从第一首开始
    const startSong =
      filteredAndSortedSongs[Math.floor(Math.random() * filteredAndSortedSongs.length)]
    if (startSong) playSong(startSong, filteredAndSortedSongs, 'liked')
  }, [playSong, filteredAndSortedSongs])

  const primaryColor = useThemeStore(selectPrimaryColor)

  return (
    <div className="h-full flex flex-col select-none">
      <ViewHeader
        title="我喜欢"
        count={filteredAndSortedSongs.length}
        totalCount={likedSongs.length}
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        onRefresh={refreshAll}
        isLoading={isLoading}
        onLocateCurrent={locateCurrent}
        locateTooltip="定位到正在播放的歌曲"
        actions={
          filteredAndSortedSongs.length > 0 ? (
            <button
              onClick={handlePlayAll}
              title="从当前排序随机选一首作为起点播放"
              className="m3-state flex items-center gap-1.5 h-10 px-5 rounded-full text-[13px] font-semibold active:scale-95"
              style={{
                backgroundColor: primaryColor,
                color: getOnPrimary(primaryColor),
                boxShadow: `0 10px 24px -12px ${primaryColor}`,
              }}
            >
              <Play size={15} className="fill-current" />
              播放全部
            </button>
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
