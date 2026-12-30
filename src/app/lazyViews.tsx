import { lazy } from 'react'
import {
  LocalView,
  AlbumsView,
  ArtistsView,
  PlaylistsView,
  HiddenView,
  HistoryView,
  SettingsView,
  loadLyricsView,
  loadMiniPlayerView,
  loadAlertDialog,
  loadPlaylistDialogs,
  loadArtistCoverDialog,
  loadShortcutsHelp,
  loadCommandPalette,
} from './viewLoaders'

export { LocalView, AlbumsView, ArtistsView, PlaylistsView, HiddenView, HistoryView, SettingsView }

export const LyricsView = lazy(loadLyricsView)
export const MiniPlayerView = lazy(loadMiniPlayerView)

export const AlertDialog = lazy(loadAlertDialog)
export const PlaylistDialogs = lazy(loadPlaylistDialogs)
export const ArtistCoverDialog = lazy(loadArtistCoverDialog)
export const ShortcutsHelp = lazy(loadShortcutsHelp)
export const GlobalCommandPalette = lazy(loadCommandPalette)
