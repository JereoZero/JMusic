import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/shallow'
import { GripVertical, ListMusic, Plus } from 'lucide-react'
import { setViewDetailOpen } from '../app/viewDetailState'
import api from '../api'
import { usePlayerStore } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistStore } from '../stores/playlistStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { PRIMARY_COLOR_CSS_VAR, getOnPrimary } from '../config/themes'
import ViewHeader from '../components/ViewHeader'
import VirtualCoverGrid, { type VirtualCoverGridHandle } from '../components/VirtualCoverGrid'
import DetailMotionStage from '../components/DetailMotionStage'
import PlaylistContextMenu from '../components/PlaylistContextMenu'
import EntityRail from '../components/EntityRail'
import { RailPlaylistCover } from '../components/playlist/PlaylistCovers'
import {
  GRID_COLUMNS,
  railPlaylistKey,
  railPlaylistLabel,
} from '../components/playlist/playlistShared'
import {
  PlaylistCard,
  PlaylistCreatePlaceholder,
  PlaylistDragPreview,
  PlaylistsEmptyState,
} from '../components/playlist/PlaylistCards'
import PlaylistDetail from '../components/playlist/PlaylistDetail'
import { useDebouncedValue, usePersistedSearch } from '../hooks'
import { prefetchCovers } from '../hooks/useSongCover'
import { usePinyinEngine } from '../hooks/usePinyinEngine'
import { usePlaylistReorder } from '../hooks/usePlaylistReorder'
import { usePlaylistsEntityNav } from '../hooks/usePlaylistsEntityNav'
import { usePlaylistsCurrentLocate } from '../hooks/usePlaylistsCurrentLocate'
import { usePlaylistsContextMenu } from '../hooks/usePlaylistsContextMenu'
import { handleError } from '../utils/errorHandler'
import type { PlaylistSummary } from '../types'
import { searchByLabel } from '../utils/searchService'

/** 歌单网格首次出现前的骨架：等首屏封面批量预取落定后再出卡片，避免首帧占位图。 */
function PlaylistGridSkeleton() {
  return (
    <div className="flex-1 overflow-hidden px-6 py-5">
      <div className="grid gap-x-4 gap-y-6" style={{ gridTemplateColumns: GRID_COLUMNS }}>
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i}>
            <div className="skeleton aspect-square w-full rounded-[16px]" />
            <div className="skeleton h-3 w-3/4 rounded mt-3" />
            <div className="skeleton h-2.5 w-1/2 rounded mt-2" />
          </div>
        ))}
      </div>
    </div>
  )
}

export default function PlaylistsView() {
  const [searchInput, setSearchInput] = usePersistedSearch('playlists')
  const searchQuery = useDebouncedValue(searchInput, 300)
  const pinyinVersion = usePinyinEngine()
  const [railSearchQuery, setRailSearchQuery] = useState('')
  const [refreshingList, setRefreshingList] = useState(false)

  const playlists = usePlaylistStore((s) => s.playlists)
  const isLoading = usePlaylistStore((s) => s.isLoading)
  const hasLoaded = usePlaylistStore((s) => s.hasLoaded)
  const fetchPlaylists = usePlaylistStore((s) => s.fetchPlaylists)
  const reorderPlaylists = usePlaylistStore((s) => s.reorderPlaylists)

  const openCreate = usePlaylistDialogStore((s) => s.openCreate)
  const openRename = usePlaylistDialogStore((s) => s.openRename)
  const currentSong = usePlayerStore((s) => s.currentSong)

  const gridRef = useRef<VirtualCoverGridHandle>(null)
  // 首次展示歌单网格前等首屏 xlarge 封面预取落定，避免挂载首帧先闪占位图 / 立即拖动缺图。
  // 之后搜索、重排等变化仍由 VirtualCoverGrid 的可见窗口预取接管，不重复阻塞。
  const [initialCoversReady, setInitialCoversReady] = useState(false)
  const initialCoverCheckRef = useRef(false)

  const filteredPlaylists = useMemo(() => {
    void pinyinVersion
    return searchByLabel(playlists, searchQuery, (playlist) => playlist.name)
  }, [playlists, searchQuery, pinyinVersion])

  // 定位 hook 与导航 hook 互相消费：导航回调清定位请求 / 下发定位信号，定位 hook 反向打开详情。
  // 先用 ref 解耦初始化顺序，回调都在挂载后才触发，首帧为空安全降级。
  const locateApiRef = useRef<ReturnType<typeof usePlaylistsCurrentLocate> | null>(null)

  const nav = usePlaylistsEntityNav({
    playlists,
    isLoading,
    onClearLocateRequest: () => locateApiRef.current?.clearLocateRequest(),
    onRequestLocateCurrentSong: (path) => locateApiRef.current?.requestLocateCurrentSong(path),
  })

  const { selectedPlaylistId, selectedPlaylist, openPlaylist, openPlaylistById, closeDetail } = nav
  const hasSelectedPlaylist = Boolean(selectedPlaylist)
  useEffect(() => {
    setViewDetailOpen('playlists', hasSelectedPlaylist)
  }, [hasSelectedPlaylist])

  const locate = usePlaylistsCurrentLocate({
    currentSong,
    filteredPlaylists,
    playlists,
    selectedPlaylistId,
    gridRef,
    onOpenPlaylist: openPlaylistById,
  })
  locateApiRef.current = locate

  const {
    locatedPlaylistId,
    locatePulseSeq,
    locateRequest,
    handleLocateHandled,
    playingPlaylistKeys,
    locateCurrentPlaylist,
    handleLocatePlaylistCurrent,
  } = locate

  const {
    likedPaths,
    hiddenPaths,
    isRefreshing,
    refreshSongPaths,
    toggleLike,
    toggleHidden,
    batchToggleLike,
    batchToggleHidden,
  } = useLibraryStore(
    useShallow((s) => ({
      likedPaths: s.likedPaths,
      hiddenPaths: s.hiddenPaths,
      isRefreshing: s.isRefreshing,
      refreshSongPaths: s.refreshSongPaths,
      toggleLike: s.toggleLike,
      toggleHidden: s.toggleHidden,
      batchToggleLike: s.batchToggleLike,
      batchToggleHidden: s.batchToggleHidden,
    }))
  )

  // 与专辑 / 歌手网格一致：滚动/首屏窗口一次合并批量预取 512px 歌单封面，
  // 不再只靠单张 preload 逐卡请求；滚动换位时丢弃过时未发路径。
  const handlePlaylistPrefetchWindow = useCallback(
    (startIndex: number, endIndex: number) => {
      const paths = filteredPlaylists
        .slice(startIndex, endIndex)
        .map((playlist) => playlist.cover_path)
        .filter((path): path is string => Boolean(path))
      if (paths.length > 0) {
        prefetchCovers(paths, { replacePending: true, size: 'xlarge', fallback: true })
      }
    },
    [filteredPlaylists]
  )

  useEffect(() => {
    if (!hasLoaded || initialCoverCheckRef.current) return
    initialCoverCheckRef.current = true
    const previewPaths = filteredPlaylists
      .slice(0, 30)
      .map((playlist) => playlist.cover_path)
      .filter((path): path is string => Boolean(path))
    if (previewPaths.length === 0) {
      setInitialCoversReady(true)
      return
    }
    const task = prefetchCovers(previewPaths, { size: 'xlarge', fallback: true })
    if (task && typeof task.then === 'function') {
      void task.finally(() => setInitialCoversReady(true))
    } else {
      setInitialCoversReady(true)
    }
  }, [hasLoaded, filteredPlaylists])

  // 歌单详情左侧二级菜单：可见窗口批量预取 256px 侧栏封面，避免逐项单请求排队。
  const handleRailPlaylistVisibleChange = useCallback((items: PlaylistSummary[]) => {
    const paths = items
      .map((playlist) => playlist.cover_path)
      .filter((path): path is string => Boolean(path))
    if (paths.length > 0) {
      prefetchCovers(paths, { replacePending: true, size: 'rail', fallback: true })
    }
  }, [])

  const primaryColor = PRIMARY_COLOR_CSS_VAR

  useEffect(() => {
    // 仅首次或上次加载失败时拉取；已加载过（含空列表）后切页重挂直接用 store 数据，避免重复请求/闪旧数据
    if (!hasLoaded) void fetchPlaylists()
  }, [fetchPlaylists, hasLoaded])

  // 歌单列表刷新：刷新所有歌单内歌曲的标签 / 封面 / 歌词，再拉取歌单列表
  const handleRefreshPlaylists = useCallback(async () => {
    setRefreshingList(true)
    try {
      const paths = await api.getPlaylistSongPaths()
      await refreshSongPaths(paths, { zh: '「歌单」', en: 'Playlists' })
      await fetchPlaylists()
    } catch (error) {
      handleError(error, '刷新歌单')
    } finally {
      setRefreshingList(false)
    }
  }, [refreshSongPaths, fetchPlaylists])

  // 歌单详情刷新：只刷新当前歌单内歌曲的信息与封面
  const handleRefreshPlaylistDetail = useCallback(
    async (playlist: PlaylistSummary) => {
      try {
        const paths = await api.getPlaylistSongPaths(playlist.id)
        await refreshSongPaths(paths, {
          zh: `歌单「${playlist.name}」`,
          en: `Playlist ${playlist.name}`,
        })
        await fetchPlaylists()
      } catch (error) {
        handleError(error, '刷新歌单')
      }
    },
    [refreshSongPaths, fetchPlaylists]
  )

  const {
    dragState,
    ghostRef,
    canReorderPlaylists,
    handlePlaylistReorderPointerDown,
    movePlaylistBy,
  } = usePlaylistReorder({
    playlists,
    filteredPlaylists,
    searchQuery,
    reorderPlaylists,
    gridRef,
  })

  const {
    contextMenu,
    contextMenuPlaylistIndex,
    handleCardContextMenu,
    closeContextMenu,
    handleContextCover,
    handleContextRename,
    handleContextDelete,
    handleContextMoveBefore,
    handleContextMoveAfter,
    handleContextPlayAll,
    handleContextAddToQueue,
    handleContextDuplicate,
    handleDeletePlaylist,
  } = usePlaylistsContextMenu({
    playlists,
    movePlaylistBy,
  })

  const renderPlaylistRailCover = useCallback(
    (playlist: PlaylistSummary, active: boolean) => (
      <RailPlaylistCover playlist={playlist} active={active} />
    ),
    []
  )

  const openDetailPlaylistMenu = useCallback(
    (playlist: PlaylistSummary, e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      handleCardContextMenu(playlist, e.clientX, e.clientY)
    },
    [handleCardContextMenu]
  )

  const detailKey = selectedPlaylist ? `playlist:${selectedPlaylist.id}` : null

  // 详情内切换歌单后，让隐藏网格立刻停到当前歌单卡片，退出时封面飞回真实可见的位置
  const handleRevealDetailKey = useCallback((key: string) => {
    if (!key.startsWith('playlist:')) return
    gridRef.current?.scrollToKey(key.slice('playlist:'.length), {
      align: 'center',
      behavior: 'auto',
    })
  }, [])

  const detailNode = selectedPlaylist ? (
    <div className="h-full flex min-h-0">
      <EntityRail
        items={playlists}
        selectedKey={selectedPlaylist.id}
        getKey={railPlaylistKey}
        getLabel={railPlaylistLabel}
        query={railSearchQuery}
        playingKeys={playingPlaylistKeys}
        onSelect={openPlaylist}
        onItemContextMenu={openDetailPlaylistMenu}
        onVisibleItemsChange={handleRailPlaylistVisibleChange}
        renderCover={renderPlaylistRailCover}
        ariaLabel="歌单二级菜单"
        switchLabel="歌单"
      />
      <div data-detail-content="" className="view-enter flex-1 min-w-0 h-full">
        <PlaylistDetail
          key={selectedPlaylist.id}
          playlist={selectedPlaylist}
          currentSongPath={currentSong?.path ?? null}
          likedPaths={likedPaths}
          hiddenPaths={hiddenPaths}
          onBack={closeDetail}
          onRefresh={() => handleRefreshPlaylistDetail(selectedPlaylist)}
          onRename={openRename}
          onDelete={handleDeletePlaylist}
          onEntityContextMenu={(e) => openDetailPlaylistMenu(selectedPlaylist, e)}
          onToggleLike={toggleLike}
          onToggleHidden={toggleHidden}
          onBatchLike={batchToggleLike}
          onBatchHide={batchToggleHidden}
          onSearchQueryChange={setRailSearchQuery}
          onLocateCurrentClick={() => void handleLocatePlaylistCurrent()}
          locateRequest={locateRequest}
          onLocateHandled={handleLocateHandled}
        />
      </div>
    </div>
  ) : null

  const newPlaylistButton = (
    <button
      type="button"
      onClick={openCreate}
      className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.97] inline-flex items-center gap-1.5 h-10 px-4 rounded-full text-[13px] font-semibold"
      style={{
        backgroundColor: primaryColor,
        color: getOnPrimary(primaryColor),
        boxShadow: `0 10px 24px -12px ${primaryColor}`,
      }}
    >
      <Plus size={15} />
      新建歌单
    </button>
  )

  const gridNode = (
    <div className="h-full flex flex-col select-none">
      <ViewHeader
        title="歌单"
        count={filteredPlaylists.length}
        countUnit="个"
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        onRefresh={() => void handleRefreshPlaylists()}
        isLoading={isLoading || isRefreshing || refreshingList}
        searchPlaceholder="搜索歌单..."
        searchAriaLabel="搜索歌单"
        onLocateCurrent={() => void locateCurrentPlaylist()}
      />

      {playlists.length === 0 ? (
        isLoading ? (
          <PlaylistGridSkeleton />
        ) : (
          <PlaylistsEmptyState
            title="暂无歌单"
            description="创建歌单，把喜欢的歌曲整理成自己的列表"
            icon={<ListMusic size={24} />}
            action={newPlaylistButton}
          />
        )
      ) : filteredPlaylists.length === 0 ? (
        <PlaylistsEmptyState
          title="没有找到匹配的歌单"
          description="换个关键词试试"
          icon={<ListMusic size={24} />}
        />
      ) : !initialCoversReady ? (
        <PlaylistGridSkeleton />
      ) : (
        <div className="relative flex-1 min-h-0 flex flex-col">
          <VirtualCoverGrid
            ref={gridRef}
            items={filteredPlaylists}
            itemKey={(playlist) => playlist.id}
            ariaLabel="歌单列表"
            reorderPreview={
              dragState
                ? { draggingKey: dragState.playlist.id, order: dragState.previewOrder }
                : null
            }
            trailingItem={dragState ? null : <PlaylistCreatePlaceholder onCreate={openCreate} />}
            onPrefetchWindowChange={handlePlaylistPrefetchWindow}
            renderItem={(playlist, _index, preload) => (
              <PlaylistCard
                playlist={playlist}
                isLocateTarget={locatedPlaylistId === playlist.id}
                locatePulseAlt={locatePulseSeq % 2 === 1}
                preload={preload}
                onOpen={openPlaylist}
                onContextMenu={handleCardContextMenu}
                reorderEnabled={canReorderPlaylists}
                isPlaceholder={dragState?.playlist.id === playlist.id}
                onReorderPointerDown={handlePlaylistReorderPointerDown}
              />
            )}
          />
          {dragState && (
            <div className="playlist-drag-hint pointer-events-none absolute left-1/2 top-4 z-30 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/15 bg-[var(--scrim)] px-3 py-1.5 text-[12px] font-medium text-white backdrop-blur-md">
              <GripVertical size={13} className="text-zinc-300" />
              拖动调整位置
            </div>
          )}
        </div>
      )}
    </div>
  )

  return (
    <>
      <DetailMotionStage
        detailKey={detailKey}
        detail={detailNode}
        onRevealDetailKey={handleRevealDetailKey}
        grid={gridNode}
      />

      {/* 歌单右键菜单全视图只保留一份；详情内不展示前移 / 后移一位 */}
      <PlaylistContextMenu
        menu={contextMenu}
        onClose={closeContextMenu}
        onPlayAll={(playlist) => void handleContextPlayAll(playlist)}
        onAddToQueue={(playlist) => void handleContextAddToQueue(playlist)}
        onSetCover={handleContextCover}
        onRename={handleContextRename}
        onDelete={handleContextDelete}
        onDuplicate={handleContextDuplicate}
        onMoveBefore={
          canReorderPlaylists && !selectedPlaylist ? handleContextMoveBefore : undefined
        }
        onMoveAfter={canReorderPlaylists && !selectedPlaylist ? handleContextMoveAfter : undefined}
        canMoveBefore={canReorderPlaylists && !selectedPlaylist && contextMenuPlaylistIndex > 0}
        canMoveAfter={
          canReorderPlaylists &&
          !selectedPlaylist &&
          contextMenuPlaylistIndex >= 0 &&
          contextMenuPlaylistIndex < playlists.length - 1
        }
      />

      {!selectedPlaylist && dragState && (
        <PlaylistDragPreview
          playlist={dragState.playlist}
          width={dragState.width}
          left={dragState.left}
          top={dragState.top}
          ghostRef={ghostRef}
        />
      )}
    </>
  )
}
