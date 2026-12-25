import EntityRail from '../../components/EntityRail'
import EntityDetail from '../../components/albums/EntityDetail'
import {
  railAlbumKey,
  railAlbumLabel,
  ALBUM_FALLBACK_ICON,
} from '../../components/albums/albumShared'
import { formatDuration } from '../../utils/format'
import type { Album } from '../../utils/albums'

interface AlbumDetailPaneProps {
  railAlbums: Album[]
  selectedAlbum: Album
  currentAlbumKeys: string[]
  onSelectRailAlbum: (album: Album) => void
  renderAlbumRailCover: (album: Album, active: boolean) => React.ReactNode
  railSearchQuery: string
  likedPaths: Set<string>
  hiddenPaths: Set<string>
  currentSongPath: string | null
  isRefreshing: boolean
  toggleLike: (path: string) => void
  toggleHidden: (path: string) => void
  batchToggleLike: (paths: string[], liked: boolean) => void
  batchToggleHidden: (paths: string[], hidden: boolean) => void
  onBack: () => void
  onArtistClick: (artistKey: string) => void
  onRefresh: () => void
  onLocateCurrentClick: () => void
  locateRequest: { seq: number; path: string } | null
  onLocateHandled: (seq: number) => void
  onSearchQueryChange: (query: string) => void
}

/** 专辑详情分支：左侧专辑二级菜单 + 右侧专辑曲目详情。 */
export function AlbumDetailPane({
  railAlbums,
  selectedAlbum,
  currentAlbumKeys,
  onSelectRailAlbum,
  renderAlbumRailCover,
  railSearchQuery,
  likedPaths,
  hiddenPaths,
  currentSongPath,
  isRefreshing,
  toggleLike,
  toggleHidden,
  batchToggleLike,
  batchToggleHidden,
  onBack,
  onArtistClick,
  onRefresh,
  onLocateCurrentClick,
  locateRequest,
  onLocateHandled,
  onSearchQueryChange,
}: AlbumDetailPaneProps) {
  return (
    <div className="h-full flex min-h-0">
      <EntityRail
        items={railAlbums}
        selectedKey={selectedAlbum.key}
        getKey={railAlbumKey}
        getLabel={railAlbumLabel}
        query={railSearchQuery}
        playingKeys={currentAlbumKeys}
        onSelect={onSelectRailAlbum}
        renderCover={renderAlbumRailCover}
        ariaLabel="专辑二级菜单"
        switchLabel="专辑"
      />
      <div className="view-enter flex-1 min-w-0 h-full">
        <EntityDetail
          key={`album:${selectedAlbum.key}`}
          eyebrow="专辑"
          title={selectedAlbum.name}
          subtitle={selectedAlbum.artist}
          coverSong={selectedAlbum.coverSong}
          fallbackIcon={ALBUM_FALLBACK_ICON}
          songs={selectedAlbum.songs}
          stats={[
            { label: 'count', value: `${selectedAlbum.songs.length} 首` },
            { label: 'duration', value: `共 ${formatDuration(selectedAlbum.totalDuration)}` },
          ]}
          currentSongPath={currentSongPath}
          likedPaths={likedPaths}
          hiddenPaths={hiddenPaths}
          onArtistClick={onArtistClick}
          onBack={onBack}
          onRefresh={onRefresh}
          isRefreshing={isRefreshing}
          onToggleLike={toggleLike}
          onToggleHidden={toggleHidden}
          onBatchLike={batchToggleLike}
          onBatchHide={batchToggleHidden}
          source="album"
          sourceKey={selectedAlbum.key}
          emptyTitle="专辑暂无歌曲"
          onSearchQueryChange={onSearchQueryChange}
          onLocateCurrentClick={onLocateCurrentClick}
          locateRequest={locateRequest}
          onLocateHandled={onLocateHandled}
        />
      </div>
    </div>
  )
}
