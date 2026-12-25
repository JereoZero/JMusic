import { lazy } from 'react'
import {
  loadLocalView,
  loadAlbumsView,
  loadPlaylistsView,
  loadHiddenView,
  loadHistoryView,
  loadSettingsView,
  loadLyricsView,
  loadMiniPlayerView,
  loadAlertDialog,
  loadPlaylistDialogs,
  loadArtistCoverDialog,
  loadShortcutsHelp,
  loadCommandPalette,
} from './viewLoaders'

export const LocalView = lazy(loadLocalView)
export const AlbumsView = lazy(loadAlbumsView)
export const PlaylistsView = lazy(loadPlaylistsView)
export const HiddenView = lazy(loadHiddenView)
export const HistoryView = lazy(loadHistoryView)
export const SettingsView = lazy(loadSettingsView)
export const LyricsView = lazy(loadLyricsView)
export const MiniPlayerView = lazy(loadMiniPlayerView)

export const AlertDialog = lazy(loadAlertDialog)
export const PlaylistDialogs = lazy(loadPlaylistDialogs)
export const ArtistCoverDialog = lazy(loadArtistCoverDialog)
export const ShortcutsHelp = lazy(loadShortcutsHelp)
export const GlobalCommandPalette = lazy(loadCommandPalette)
