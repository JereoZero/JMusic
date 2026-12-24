import type { PlaylistSummary } from '../../types'

export const GRID_COLUMNS = 'repeat(auto-fill, minmax(150px, 1fr))'

export const railPlaylistKey = (playlist: PlaylistSummary) => playlist.id
export const railPlaylistLabel = (playlist: PlaylistSummary) => playlist.name
