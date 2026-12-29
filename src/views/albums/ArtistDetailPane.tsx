import { useCallback, type ReactNode } from 'react'
import EntityRail from '../../components/EntityRail'
import EntityDetail from '../../components/albums/EntityDetail'
import {
  railArtistKey,
  railArtistLabel,
  ARTIST_FALLBACK_ICON,
} from '../../components/albums/albumShared'
import { formatDuration } from '../../utils/format'
import { artistCoverPrefetchTargets, prefetchAlbumCovers } from '../../utils/albumCoverPrefetch'
import { prefetchArtistAvatars } from '../../hooks/useArtistAvatar'
import type { Artist } from '../../utils/artists'

interface ArtistDetailPaneProps {
  railArtists: Artist[]
  selectedArtist: Artist
  currentArtistKeys: string[]
  onSelectRailArtist: (artist: Artist) => void
  renderArtistRailCover: (artist: Artist, active: boolean) => ReactNode
  selectedArtistCoverSongPath?: string
  customCoverSongOf: (artist: Artist) => string | undefined
  onOpenArtistContextMenu: (artist: Artist, e: React.MouseEvent) => void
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
  onRefresh: () => void
  onLocateCurrentClick: () => void
  locateRequest: { seq: number; path: string } | null
  onLocateHandled: (seq: number) => void
  onSearchQueryChange: (query: string) => void
  onOpenArtistAlbums: (artist: Artist) => void
  artistContextMenuNode: ReactNode
}

/** 歌手详情分支：左侧歌手二级菜单 + 右侧歌手曲目详情（含歌手头像右键菜单）。 */
export function ArtistDetailPane({
  railArtists,
  selectedArtist,
  currentArtistKeys,
  onSelectRailArtist,
  renderArtistRailCover,
  selectedArtistCoverSongPath,
  customCoverSongOf,
  onOpenArtistContextMenu,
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
  onRefresh,
  onLocateCurrentClick,
  locateRequest,
  onLocateHandled,
  onSearchQueryChange,
  onOpenArtistAlbums,
  artistContextMenuNode,
}: ArtistDetailPaneProps) {
  // 左侧歌手二级菜单：可见窗口批量预取 256px rail 兜底封面 / 自定义封面，并把窗口内头像提队。
  const handleRailVisibleChange = useCallback(
    (items: Artist[]) => {
      if (items.length === 0) return
      prefetchAlbumCovers(artistCoverPrefetchTargets(items, customCoverSongOf), {
        replacePending: true,
        size: 'rail',
        fallback: true,
      })
      prefetchArtistAvatars(
        items.map((artist) => artist.name),
        { prioritize: true }
      )
    },
    [customCoverSongOf]
  )

  return (
    <>
      <div className="h-full flex min-h-0">
        <EntityRail
          items={railArtists}
          selectedKey={selectedArtist.key}
          getKey={railArtistKey}
          getLabel={railArtistLabel}
          query={railSearchQuery}
          playingKeys={currentArtistKeys}
          onSelect={onSelectRailArtist}
          onItemContextMenu={onOpenArtistContextMenu}
          onVisibleItemsChange={handleRailVisibleChange}
          renderCover={renderArtistRailCover}
          ariaLabel="歌手二级菜单"
          switchLabel="歌手"
        />
        <div data-detail-content="" className="view-enter flex-1 min-w-0 h-full">
          <EntityDetail
            key={`artist:${selectedArtist.key}`}
            eyebrow="歌手"
            title={selectedArtist.name}
            coverSong={selectedArtist.coverSong}
            fallbackIcon={ARTIST_FALLBACK_ICON}
            artistName={selectedArtist.name}
            customCoverSongPath={selectedArtistCoverSongPath}
            onEntityContextMenu={(e) => onOpenArtistContextMenu(selectedArtist, e)}
            round
            songs={selectedArtist.songs}
            stats={[
              { label: 'count', value: `${selectedArtist.songs.length} 首` },
              {
                label: 'albums',
                value: `${selectedArtist.albumCount} 张专辑`,
                onClick: () => onOpenArtistAlbums(selectedArtist),
                ariaLabel: `查看歌手 ${selectedArtist.name} 的 ${selectedArtist.albumCount} 张专辑`,
                title: `在专辑页查看 ${selectedArtist.name} 的专辑`,
              },
              { label: 'duration', value: `共 ${formatDuration(selectedArtist.totalDuration)}` },
            ]}
            currentSongPath={currentSongPath}
            likedPaths={likedPaths}
            hiddenPaths={hiddenPaths}
            onBack={onBack}
            onRefresh={onRefresh}
            isRefreshing={isRefreshing}
            onToggleLike={toggleLike}
            onToggleHidden={toggleHidden}
            onBatchLike={batchToggleLike}
            onBatchHide={batchToggleHidden}
            source="artist"
            sourceKey={selectedArtist.key}
            emptyTitle="该歌手暂无歌曲"
            onSearchQueryChange={onSearchQueryChange}
            onLocateCurrentClick={onLocateCurrentClick}
            locateRequest={locateRequest}
            onLocateHandled={onLocateHandled}
          />
        </div>
      </div>
      {artistContextMenuNode}
    </>
  )
}
