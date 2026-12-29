import { useCallback, useEffect, type RefObject, type ReactNode } from 'react'
import { Disc3, Users, X } from 'lucide-react'
import ViewHeader from '../../components/ViewHeader'
import Tooltip from '../../components/Tooltip'
import VirtualCoverGrid, { type VirtualCoverGridHandle } from '../../components/VirtualCoverGrid'
import CoverCard from '../../components/albums/AlbumCoverCard'
import {
  SegmentedControl,
  GridEmptyState,
  GridSkeleton,
} from '../../components/albums/AlbumsGridParts'
import { ALBUM_FALLBACK_ICON, ARTIST_FALLBACK_ICON } from '../../components/albums/albumShared'
import { MODE_OPTIONS, type BrowseMode } from '../../hooks/useAlbumsBrowse'
import { prefetchArtistAvatars } from '../../hooks/useArtistAvatar'
import { artistCoverPrefetchTargets, prefetchAlbumCovers } from '../../utils/albumCoverPrefetch'
import { ALBUM_SORT_OPTIONS, type Album, type AlbumSortKey } from '../../utils/albums'
import { ARTIST_SORT_OPTIONS, type Artist, type ArtistSortKey } from '../../utils/artists'
import { useSkeletonCrossfade } from '../../hooks/useSkeletonCrossfade'
import { cn } from '../../utils/cn'

interface AlbumsGridPaneProps {
  mode: BrowseMode
  onModeChange: (mode: BrowseMode) => void
  albumSearchInput: string
  setAlbumSearchInput: (value: string) => void
  artistSearchInput: string
  setArtistSearchInput: (value: string) => void
  albumSort: AlbumSortKey
  setAlbumSort: (key: AlbumSortKey) => void
  artistSort: ArtistSortKey
  setArtistSort: (key: ArtistSortKey) => void
  sortedAlbums: Album[]
  sortedArtists: Artist[]
  albums: Album[]
  artists: Artist[]
  albumFilterArtist: Artist | null
  onClearArtistFilter: () => void
  gridRef: RefObject<VirtualCoverGridHandle | null>
  locatedKey: string | null
  locatePulseSeq: number
  customCoverSongOf: (artist: Artist) => string | undefined
  currentAlbumKey: string | null
  currentArtistKeys: string[]
  isPlaying: boolean
  primaryColor: string
  onRefresh: () => void
  isLoading: boolean
  isRefreshing: boolean
  onLocateCurrent: () => void
  openArtistMenu: (artist: Artist, e: React.MouseEvent) => void
  openAlbumMenu: (album: Album, e: React.MouseEvent) => void
  onOpenAlbum: (album: Album) => void
  onOpenArtist: (artist: Artist) => void
  artistContextMenuNode: ReactNode
  albumContextMenuNode: ReactNode
}

/** 主列表分支：标题 / 搜索 / 刷新 / 浏览方式与排序切换 + 专辑 / 歌手封面网格（含空态骨架）。 */
export function AlbumsGridPane({
  mode,
  onModeChange,
  albumSearchInput,
  setAlbumSearchInput,
  artistSearchInput,
  setArtistSearchInput,
  albumSort,
  setAlbumSort,
  artistSort,
  setArtistSort,
  sortedAlbums,
  sortedArtists,
  albums,
  artists,
  albumFilterArtist,
  onClearArtistFilter,
  gridRef,
  locatedKey,
  locatePulseSeq,
  customCoverSongOf,
  currentAlbumKey,
  currentArtistKeys,
  isPlaying,
  primaryColor,
  onRefresh,
  isLoading,
  isRefreshing,
  onLocateCurrent,
  openArtistMenu,
  openAlbumMenu,
  onOpenAlbum,
  onOpenArtist,
  artistContextMenuNode,
  albumContextMenuNode,
}: AlbumsGridPaneProps) {
  const isArtists = mode === 'artists'
  const currentGridItems = isArtists ? artists : albums
  const showGridSkeleton = Boolean(isLoading) && currentGridItems.length === 0
  const { leaving: gridSkeletonLeaving, finish: finishGridSkeletonCrossfade } =
    useSkeletonCrossfade(showGridSkeleton, currentGridItems.length > 0)

  // 歌手页打开后后台低并发预热缺失头像（磁盘已有缓存的仅走一次快速 IPC）
  useEffect(() => {
    if (!isArtists || sortedArtists.length === 0) return
    prefetchArtistAvatars(sortedArtists.map((artist) => artist.name))
  }, [isArtists, sortedArtists])

  // 当前可见窗口（含前后预取行）批量预取 512px 封面：后端 rayon 并行生成，
  // 快速滚到新位置时卡片挂载即可命中缓存；歌手页同时把窗口内头像提到队首。
  // 首次挂载与滚动窗口统一启用文件夹 fallback：可见内容先显示清晰封面，
  // 不再出现纯 cover.jpg 曲库首次进入/立即拖动时首轮预取返回空、要等滚动才补齐的问题。
  const handlePrefetchWindow = useCallback(
    (startIndex: number, endIndex: number) => {
      if (isArtists) {
        const windowArtists = sortedArtists.slice(startIndex, endIndex)
        prefetchAlbumCovers(artistCoverPrefetchTargets(windowArtists, customCoverSongOf), {
          replacePending: true,
          size: 'xlarge',
          fallback: true,
        })
        prefetchArtistAvatars(
          windowArtists.map((artist) => artist.name),
          { prioritize: true }
        )
      } else {
        const windowAlbums = sortedAlbums.slice(startIndex, endIndex)
        prefetchAlbumCovers(
          windowAlbums.map((album) => ({
            albumKey: album.key,
            path: album.coverSong.path,
          })),
          { replacePending: true, size: 'xlarge', fallback: true }
        )
      }
    },
    [isArtists, sortedAlbums, sortedArtists, customCoverSongOf]
  )

  return (
    <>
      <div className="h-full flex flex-col select-none">
        <ViewHeader
          title={isArtists ? '歌手' : '专辑'}
          count={isArtists ? sortedArtists.length : sortedAlbums.length}
          countUnit={isArtists ? '位' : '张'}
          searchValue={isArtists ? artistSearchInput : albumSearchInput}
          onSearchChange={isArtists ? setArtistSearchInput : setAlbumSearchInput}
          onRefresh={onRefresh}
          isLoading={isLoading || isRefreshing}
          searchPlaceholder={isArtists ? '搜索歌手...' : '搜索专辑、歌手...'}
          searchAriaLabel={isArtists ? '搜索歌手' : '搜索专辑或歌手'}
          onLocateCurrent={onLocateCurrent}
          actions={
            <div className="flex items-center gap-2">
              <SegmentedControl
                options={MODE_OPTIONS}
                value={mode}
                onChange={onModeChange}
                primaryColor={primaryColor}
                ariaLabel="浏览方式"
              />
              {/* 两种浏览方式的排序维度不同，分别渲染让泛型能各自推断 */}
              {isArtists ? (
                <SegmentedControl
                  className="hidden sm:flex"
                  options={ARTIST_SORT_OPTIONS}
                  value={artistSort}
                  onChange={setArtistSort}
                  primaryColor={primaryColor}
                  ariaLabel="歌手排序"
                />
              ) : (
                <SegmentedControl
                  className="hidden sm:flex"
                  options={ALBUM_SORT_OPTIONS}
                  value={albumSort}
                  onChange={setAlbumSort}
                  primaryColor={primaryColor}
                  ariaLabel="专辑排序"
                />
              )}
            </div>
          }
        />

        {!isArtists && albumFilterArtist && (
          <div className="px-6 pt-2 pb-1 flex items-center shrink-0">
            <span
              className="inline-flex items-center gap-0.5 h-[26px] pl-2.5 pr-1 rounded-full text-[11px] font-medium leading-none"
              style={{ backgroundColor: 'var(--primary-container)', color: primaryColor }}
            >
              <span>歌手：{albumFilterArtist.name}</span>
              <Tooltip label="清除歌手筛选" side="top" className="contents">
                <button
                  type="button"
                  onClick={onClearArtistFilter}
                  aria-label="清除歌手筛选"
                  className="m3-state dock-hover-scale [--dock-hover-scale:1.06] [--dock-press-scale:0.94] w-5 h-5 rounded-full inline-flex items-center justify-center hover:bg-black/20 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/50"
                >
                  <X size={11} />
                </button>
              </Tooltip>
            </span>
          </div>
        )}

        <div className="relative flex-1 min-h-0 flex flex-col">
          <div
            className={cn(
              'flex-1 min-h-0 flex flex-col',
              gridSkeletonLeaving && 'skeleton-crossfade-in'
            )}
          >
            {isArtists ? (
              artists.length === 0 ? (
                isLoading ? (
                  <GridSkeleton />
                ) : (
                  <GridEmptyState
                    title="暂无歌手"
                    description="请添加音乐文件夹并扫描"
                    icon={<Users size={24} />}
                  />
                )
              ) : sortedArtists.length === 0 ? (
                <GridEmptyState
                  title="没有找到匹配的歌手"
                  description="换个歌手名试试"
                  icon={<Users size={24} />}
                />
              ) : (
                <VirtualCoverGrid
                  key="artists"
                  ref={gridRef}
                  items={sortedArtists}
                  itemKey={(artist) => artist.key}
                  ariaLabel="歌手列表"
                  onPrefetchWindowChange={handlePrefetchWindow}
                  renderItem={(artist, _index, preload) => (
                    <CoverCard
                      locateKey={artist.key}
                      motionKey={`artist:${artist.key}`}
                      isLocateTarget={locatedKey === artist.key}
                      locatePulseAlt={locatePulseSeq % 2 === 1}
                      title={artist.name}
                      subtitle={`${artist.songs.length} 首 · ${artist.albumCount} 张专辑`}
                      ariaLabel={`查看歌手 ${artist.name} 的全部歌曲`}
                      coverSong={artist.coverSong}
                      fallbackIcon={ARTIST_FALLBACK_ICON}
                      artistName={artist.name}
                      customCoverSongPath={customCoverSongOf(artist)}
                      preload={preload}
                      onContextMenu={(e) => openArtistMenu(artist, e)}
                      round
                      isCurrent={currentArtistKeys.includes(artist.key)}
                      isPlaying={isPlaying}
                      primaryColor={primaryColor}
                      onOpen={() => onOpenArtist(artist)}
                    />
                  )}
                />
              )
            ) : albums.length === 0 ? (
              isLoading ? (
                <GridSkeleton />
              ) : (
                <GridEmptyState
                  title="暂无专辑"
                  description="请添加音乐文件夹并扫描"
                  icon={<Disc3 size={24} />}
                />
              )
            ) : sortedAlbums.length === 0 ? (
              <GridEmptyState
                title="没有找到匹配的专辑"
                description="换个专辑名或歌手名试试"
                icon={<Disc3 size={24} />}
              />
            ) : (
              <VirtualCoverGrid
                key="albums"
                ref={gridRef}
                items={sortedAlbums}
                itemKey={(album) => album.key}
                ariaLabel="专辑列表"
                onPrefetchWindowChange={handlePrefetchWindow}
                renderItem={(album, _index, preload) => (
                  <CoverCard
                    locateKey={album.key}
                    motionKey={`album:${album.key}`}
                    isLocateTarget={locatedKey === album.key}
                    locatePulseAlt={locatePulseSeq % 2 === 1}
                    title={album.name}
                    subtitle={`${album.artist} · ${album.songs.length} 首`}
                    ariaLabel={`查看专辑 ${album.name}（${album.artist}）`}
                    coverSong={album.coverSong}
                    fallbackIcon={ALBUM_FALLBACK_ICON}
                    preload={preload}
                    onContextMenu={(e) => openAlbumMenu(album, e)}
                    round={false}
                    isCurrent={album.key === currentAlbumKey}
                    isPlaying={isPlaying}
                    primaryColor={primaryColor}
                    onOpen={() => onOpenAlbum(album)}
                  />
                )}
              />
            )}
          </div>
          {gridSkeletonLeaving && (
            <div
              className="skeleton-crossfade-overlay"
              aria-hidden="true"
              onAnimationEnd={(event) => {
                if (event.animationName === 'skeleton-overlay-out') finishGridSkeletonCrossfade()
              }}
            >
              <GridSkeleton />
            </div>
          )}
        </div>
      </div>
      {artistContextMenuNode}
      {albumContextMenuNode}
    </>
  )
}
