import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import type { AnchorRect } from '../utils/anchor'
import { usePlayerStore } from '../stores/playerStore'
import { usePlayerSettingsStore, usePlayQueueStore } from '../stores/playQueueStore'
import { notifyEntityPlayAll } from '../utils/playbackFeedback'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { useLibraryStore } from '../stores/libraryStore'
import { useArtistCoverDialogStore } from '../stores/artistCoverDialogStore'
import type { Song } from '../types'
import type { Album } from '../utils/albums'
import type { Artist } from '../utils/artists'
import ArtistContextMenu, { type ArtistContextMenuState } from '../components/ArtistContextMenu'
import AlbumContextMenu, { type AlbumContextMenuState } from '../components/AlbumContextMenu'

/**
 * 专辑 / 歌手右键菜单状态与实体批量动作：
 * 菜单开合、整组播放 / 入队 / 加歌单 / 隐藏 / 更换歌手头像封面。
 * 菜单项回调逐首复用单曲同款逻辑（隐藏新添歌曲不会被自动隐藏，恢复也从隐藏页逐首恢复）。
 */
export function useAlbumsMenus() {
  const playSong = usePlayerStore((s) => s.playSong)
  const batchToggleHidden = useLibraryStore((s) => s.batchToggleHidden)

  const [artistMenu, setArtistMenu] = useState<ArtistContextMenuState | null>(null)
  const [albumMenu, setAlbumMenu] = useState<AlbumContextMenuState | null>(null)

  const closeArtistMenu = useCallback(() => setArtistMenu(null), [])
  const closeAlbumMenu = useCallback(() => setAlbumMenu(null), [])
  const closeBoth = useCallback(() => {
    setArtistMenu(null)
    setAlbumMenu(null)
  }, [])

  const openArtistMenu = useCallback((artist: Artist, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setAlbumMenu(null)
    setArtistMenu({ artist, x: e.clientX, y: e.clientY })
  }, [])
  const openAlbumMenu = useCallback((album: Album, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setArtistMenu(null)
    setAlbumMenu({ album, x: e.clientX, y: e.clientY })
  }, [])

  const handleChooseArtistCover = useCallback((artist: Artist) => {
    useArtistCoverDialogStore.getState().open(artist)
  }, [])

  const handlePlayEntitySongs = useCallback(
    (songs: Song[], source: 'album' | 'artist', sourceKey: string, name: string) => {
      if (songs.length === 0) return
      void playSong(songs[0], songs, source, sourceKey)
      notifyEntityPlayAll(
        source,
        name,
        songs.length,
        usePlayerSettingsStore.getState().settings.playMode
      )
    },
    [playSong]
  )

  const entityLabel = (source: 'album' | 'artist', name: string) =>
    source === 'album' ? `专辑《${name}》` : `歌手${name}`

  const handleAddSongsToQueue = useCallback(
    (songs: Song[], source: 'album' | 'artist', name: string) => {
      if (songs.length === 0) return
      usePlayQueueStore.getState().addBatchToQueue(songs)
      toast(`已将${entityLabel(source, name)}的 ${songs.length} 首歌添加到播放队列`)
    },
    []
  )

  const handleAddSongsToPlaylist = useCallback(
    (songs: Song[], source: 'album' | 'artist', name: string, anchor?: AnchorRect) => {
      if (songs.length === 0) return
      usePlaylistDialogStore.getState().openAdd(
        songs.map((song) => song.path),
        anchor,
        undefined,
        entityLabel(source, name)
      )
    },
    []
  )

  const handleHideSongs = useCallback(
    (songs: Song[]) => {
      if (songs.length === 0) return
      void batchToggleHidden(
        songs.map((song) => song.path),
        true
      )
    },
    [batchToggleHidden]
  )

  const artistContextMenuNode = (
    <ArtistContextMenu
      menu={artistMenu}
      onClose={closeArtistMenu}
      onPlayAll={(artist) => handlePlayEntitySongs(artist.songs, 'artist', artist.key, artist.name)}
      onAddToQueue={(artist) => handleAddSongsToQueue(artist.songs, 'artist', artist.name)}
      onAddToPlaylist={(artist, anchor) =>
        handleAddSongsToPlaylist(artist.songs, 'artist', artist.name, anchor)
      }
      onChooseCover={handleChooseArtistCover}
      onHide={(artist) => handleHideSongs(artist.songs)}
    />
  )
  const albumContextMenuNode = (
    <AlbumContextMenu
      menu={albumMenu}
      onClose={closeAlbumMenu}
      onPlayAll={(album) => handlePlayEntitySongs(album.songs, 'album', album.key, album.name)}
      onAddToQueue={(album) => handleAddSongsToQueue(album.songs, 'album', album.name)}
      onAddToPlaylist={(album, anchor) =>
        handleAddSongsToPlaylist(album.songs, 'album', album.name, anchor)
      }
      onHide={(album) => handleHideSongs(album.songs)}
    />
  )

  return {
    artistMenu,
    albumMenu,
    openArtistMenu,
    closeArtistMenu,
    openAlbumMenu,
    closeAlbumMenu,
    closeBoth,
    handleChooseArtistCover,
    artistContextMenuNode,
    albumContextMenuNode,
  }
}
