import { Disc3, Users } from 'lucide-react'
import type { Album } from '../../utils/albums'
import type { Artist } from '../../utils/artists'

export const GRID_COLUMNS = 'repeat(auto-fill, minmax(150px, 1fr))'

export const railAlbumKey = (album: Album) => album.key
export const railAlbumLabel = (album: Album) => album.name
export const railArtistKey = (artist: Artist) => artist.key
export const railArtistLabel = (artist: Artist) => artist.name

export const ALBUM_FALLBACK_ICON = (
  <Disc3 size={44} strokeWidth={1.5} style={{ color: 'var(--on-primary-container)' }} />
)
export const ARTIST_FALLBACK_ICON = (
  <Users size={40} strokeWidth={1.5} style={{ color: 'var(--on-primary-container)' }} />
)
