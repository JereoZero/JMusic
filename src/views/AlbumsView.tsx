import { useCallback, useEffect } from 'react'
import DetailMotionStage from '../components/DetailMotionStage'
import { setViewDetailOpen } from '../app/viewDetailState'
import { useAlbumsBrowse } from '../hooks/useAlbumsBrowse'
import { useAlbumsLocate } from '../hooks/useAlbumsLocate'
import { useAlbumsMenus } from '../hooks/useAlbumsMenus'
import { BROWSE_RESET_ROOT_EVENT, type BrowseResetRootDetail } from '../utils/navigationEvents'
import type { BrowseMode } from '../types'
import { AlbumDetailPane } from './albums/AlbumDetailPane'
import { ArtistDetailPane } from './albums/ArtistDetailPane'
import { AlbumsGridPane } from './albums/AlbumsGridPane'

export interface AlbumsViewProps {
  /** 固定浏览模式：AlbumsView 渲染专辑，ArtistsView 用同一实现渲染歌手 */
  mode?: BrowseMode
}

/**
 * 专辑 / 歌手浏览视图：仅做 hooks 组合与三渲染分支分发。
 * 状态 / 派生列表 / 导航编排见 `useAlbumsBrowse`；定位编排见 `useAlbumsLocate`；
 * 右键菜单状态与实体批量动作见 `useAlbumsMenus`；列表 ↔ 详情动效见 `DetailMotionStage`。
 */
export default function AlbumsView({ mode = 'albums' }: AlbumsViewProps) {
  const menus = useAlbumsMenus()
  const browse = useAlbumsBrowse({ mode, onCloseMenus: menus.closeBoth })
  const locate = useAlbumsLocate(browse)
  const { gridRef, handleResetToTop } = locate
  const handleResetRoot = browse.handleResetToRoot

  // 再次点击当前已激活的侧栏项：关闭详情 / 清筛选并直接回到网格顶部
  useEffect(() => {
    const onResetRoot = (e: Event) => {
      const detail = (e as CustomEvent<BrowseResetRootDetail>).detail
      if (detail?.mode !== mode) return
      handleResetRoot()
      handleResetToTop()
    }
    window.addEventListener(BROWSE_RESET_ROOT_EVENT, onResetRoot)
    return () => window.removeEventListener(BROWSE_RESET_ROOT_EVENT, onResetRoot)
  }, [mode, handleResetRoot, handleResetToTop])

  // 详情内切换专辑 / 歌手后，让隐藏网格立刻停到当前实体卡片，退出时封面飞回真实可见的位置
  const handleRevealDetailKey = useCallback(
    (key: string) => {
      if (key.startsWith('album:')) {
        gridRef.current?.scrollToKey(key.slice('album:'.length), {
          align: 'center',
          behavior: 'auto',
        })
      } else if (key.startsWith('artist:')) {
        gridRef.current?.scrollToKey(key.slice('artist:'.length), {
          align: 'center',
          behavior: 'auto',
        })
      }
    },
    [gridRef]
  )

  const selectedAlbum = browse.selectedAlbum
  const selectedArtist = browse.selectedArtist
  const detailKey = selectedAlbum
    ? `album:${selectedAlbum.key}`
    : selectedArtist
      ? `artist:${selectedArtist.key}`
      : null

  const hasDetail = Boolean(detailKey)
  useEffect(() => {
    setViewDetailOpen(mode, hasDetail)
  }, [mode, hasDetail])

  const detailNode = selectedAlbum ? (
    <AlbumDetailPane
      railAlbums={browse.railAlbums}
      selectedAlbum={selectedAlbum}
      currentAlbumKeys={browse.currentAlbumKeys}
      onSelectRailAlbum={browse.handleSelectRailAlbum}
      renderAlbumRailCover={browse.renderAlbumRailCover}
      railSearchQuery={browse.railSearchQuery}
      likedPaths={browse.likedPaths}
      hiddenPaths={browse.hiddenPaths}
      currentSongPath={browse.currentSong?.path ?? null}
      isRefreshing={browse.isRefreshing}
      toggleLike={browse.toggleLike}
      toggleHidden={browse.toggleHidden}
      batchToggleLike={browse.batchToggleLike}
      batchToggleHidden={browse.batchToggleHidden}
      onOpenAlbumContextMenu={menus.openAlbumMenu}
      onBack={browse.handleDetailBack}
      onArtistClick={browse.handleOpenArtistByKey}
      onRefresh={() =>
        void browse.refreshSongPaths(
          selectedAlbum.songs.map((song) => song.path),
          { zh: `专辑「${selectedAlbum.name}」`, en: `Album ${selectedAlbum.name}` }
        )
      }
      onLocateCurrentClick={locate.handleLocateAlbumCurrent}
      locateRequest={browse.locateRequest}
      onLocateHandled={locate.handleLocateHandled}
      onSearchQueryChange={browse.setRailSearchQuery}
      albumContextMenuNode={menus.albumContextMenuNode}
    />
  ) : selectedArtist ? (
    <ArtistDetailPane
      railArtists={browse.railArtists}
      selectedArtist={selectedArtist}
      currentArtistKeys={browse.currentArtistKeys}
      onSelectRailArtist={browse.handleSelectRailArtist}
      renderArtistRailCover={browse.renderArtistRailCover}
      selectedArtistCoverSongPath={browse.selectedArtistCoverSongPath}
      customCoverSongOf={browse.customCoverSongOf}
      onOpenArtistContextMenu={menus.openArtistMenu}
      railSearchQuery={browse.railSearchQuery}
      likedPaths={browse.likedPaths}
      hiddenPaths={browse.hiddenPaths}
      currentSongPath={browse.currentSong?.path ?? null}
      isRefreshing={browse.isRefreshing}
      toggleLike={browse.toggleLike}
      toggleHidden={browse.toggleHidden}
      batchToggleLike={browse.batchToggleLike}
      batchToggleHidden={browse.batchToggleHidden}
      onBack={browse.handleDetailBack}
      onRefresh={() =>
        void browse.refreshSongPaths(
          selectedArtist.songs.map((song) => song.path),
          { zh: `歌手「${selectedArtist.name}」`, en: `Artist ${selectedArtist.name}` }
        )
      }
      onLocateCurrentClick={locate.handleLocateArtistCurrent}
      locateRequest={browse.locateRequest}
      onLocateHandled={locate.handleLocateHandled}
      onSearchQueryChange={browse.setRailSearchQuery}
      onOpenArtistAlbums={browse.handleOpenArtistAlbums}
      artistContextMenuNode={menus.artistContextMenuNode}
    />
  ) : null

  return (
    <DetailMotionStage
      detailKey={detailKey}
      detail={detailNode}
      onRevealDetailKey={handleRevealDetailKey}
      grid={
        <AlbumsGridPane
          mode={browse.mode}
          albumSearchInput={browse.albumSearchInput}
          setAlbumSearchInput={browse.setAlbumSearchInput}
          artistSearchInput={browse.artistSearchInput}
          setArtistSearchInput={browse.setArtistSearchInput}
          albumSort={browse.albumSort}
          setAlbumSort={browse.setAlbumSort}
          artistSort={browse.artistSort}
          setArtistSort={browse.setArtistSort}
          sortedAlbums={browse.sortedAlbums}
          sortedArtists={browse.sortedArtists}
          albums={browse.albums}
          artists={browse.artists}
          albumFilterArtist={browse.albumFilterArtist}
          onClearArtistFilter={() => browse.setArtistAlbumFilterKey(null)}
          gridRef={gridRef}
          locatedKey={locate.locatedKey}
          locatePulseSeq={locate.locatePulseSeq}
          customCoverSongOf={browse.customCoverSongOf}
          currentAlbumKey={browse.currentAlbumKey}
          currentArtistKeys={browse.currentArtistKeys}
          isPlaying={browse.isPlaying}
          primaryColor={browse.primaryColor}
          onRefresh={browse.handleRefreshList}
          isLoading={browse.isLoading}
          isRefreshing={browse.isRefreshing}
          onLocateCurrent={locate.handleLocateCurrent}
          openArtistMenu={menus.openArtistMenu}
          openAlbumMenu={menus.openAlbumMenu}
          onOpenAlbum={browse.handleOpenAlbum}
          onOpenArtist={browse.handleOpenArtist}
          artistContextMenuNode={detailKey ? null : menus.artistContextMenuNode}
          albumContextMenuNode={detailKey ? null : menus.albumContextMenuNode}
        />
      }
    />
  )
}
