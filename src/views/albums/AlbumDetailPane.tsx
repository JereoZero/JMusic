import { useCallback, type ReactNode } from 'react'
import EntityRail from '../../components/EntityRail'
import EntityDetail from '../../components/albums/EntityDetail'
import {
  railAlbumKey,
  railAlbumLabel,
  ALBUM_FALLBACK_ICON,
} from '../../components/albums/albumShared'
import { formatDuration } from '../../utils/format'
import { prefetchAlbumCovers } from '../../utils/albumCoverPrefetch'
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
  onOpenAlbumContextMenu: (album: Album, e: React.MouseEvent) => void
  onBack: () => void
  onArtistClick: (artistKey: string) => void
  onRefresh: () => void
  onLocateCurrentClick: () => void
  locateRequest: { seq: number; path: string } | null
  onLocateHandled: (seq: number) => void
  onSearchQueryChange: (query: string) => void
  albumContextMenuNode: ReactNode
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
  onOpenAlbumContextMenu,
  onBack,
  onArtistClick,
  onRefresh,
  onLocateCurrentClick,
  locateRequest,
  onLocateHandled,
  onSearchQueryChange,
  albumContextMenuNode,
}: AlbumDetailPaneProps) {
  // 左侧专辑二级菜单：可见窗口批量预取 256px rail 封面，避免打开详情后逐项单请求排队。
  const handleRailVisibleChange = useCallback((items: Album[]) => {
    if (items.length === 0) return
    prefetchAlbumCovers(
      items.map((album) => ({ albumKey: album.key, path: album.coverSong.path })),
      { replacePending: true, size: 'rail', fallback: true }
    )
  }, [])

  return (
    <>
      <div className="h-full flex min-h-0">
        <EntityRail
          items={railAlbums}
          selectedKey={selectedAlbum.key}
          getKey={railAlbumKey}
          getLabel={railAlbumLabel}
          query={railSearchQuery}
          playingKeys={currentAlbumKeys}
          onSelect={onSelectRailAlbum}
          onItemContextMenu={onOpenAlbumContextMenu}
          onVisibleItemsChange={handleRailVisibleChange}
          renderCover={renderAlbumRailCover}
          ariaLabel="专辑二级菜单"
          switchLabel="专辑"
        />
        <div data-detail-content="" className="view-enter flex-1 min-w-0 h-full">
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
            onEntityContextMenu={(e) => onOpenAlbumContextMenu(selectedAlbum, e)}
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
      {albumContextMenuNode}
    </>
  )
}
