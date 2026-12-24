import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/shallow'
import { GripVertical, ListMusic, Plus } from 'lucide-react'
import { toast } from 'sonner'
import api from '../api'
import { usePlayerStore } from '../stores/playerStore'
import { usePlayQueueStore } from '../stores/playQueueStore'
import { useLibraryStore } from '../stores/libraryStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { usePlaylistStore } from '../stores/playlistStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { useEntityNavStore } from '../stores/entityNavStore'
import { confirmDialog } from '../stores/dialogStore'
import { getOnPrimary } from '../config/themes'
import ViewHeader from '../components/ViewHeader'
import VirtualCoverGrid, { type VirtualCoverGridHandle } from '../components/VirtualCoverGrid'
import PlaylistContextMenu, {
  type PlaylistContextMenuState,
} from '../components/PlaylistContextMenu'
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
import { LOCATE_CURRENT_EVENT, useDebouncedValue, usePersistedSearch } from '../hooks'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { usePlaylistReorder } from '../hooks/usePlaylistReorder'
import { handleError } from '../utils/errorHandler'
import { NAV_BACK_EVENT } from '../utils/navigationEvents'
import type { PlaylistSummary } from '../types'
import { matchesSearchQuery, prepareSearchQuery } from '../utils/pinyinMatch'

export default function PlaylistsView() {
  const [searchInput, setSearchInput] = usePersistedSearch('playlists')
  const searchQuery = useDebouncedValue(searchInput, 300)
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null)
  const [railSearchQuery, setRailSearchQuery] = useState('')
  const [refreshingList, setRefreshingList] = useState(false)

  const playlists = usePlaylistStore((s) => s.playlists)
  const isLoading = usePlaylistStore((s) => s.isLoading)
  const fetchPlaylists = usePlaylistStore((s) => s.fetchPlaylists)
  const deletePlaylist = usePlaylistStore((s) => s.deletePlaylist)
  const duplicatePlaylist = usePlaylistStore((s) => s.duplicatePlaylist)
  const reorderPlaylists = usePlaylistStore((s) => s.reorderPlaylists)
  const entityNavRequest = useEntityNavStore((s) => s.request)
  const consumeEntityNav = useEntityNavStore((s) => s.consume)

  const openCreate = usePlaylistDialogStore((s) => s.openCreate)
  const openRename = usePlaylistDialogStore((s) => s.openRename)
  const openCover = usePlaylistDialogStore((s) => s.openCover)
  const [contextMenu, setContextMenu] = useState<PlaylistContextMenuState | null>(null)

  const currentSong = usePlayerStore((s) => s.currentSong)
  const playSong = usePlayerStore((s) => s.playSong)
  const [locatedPlaylistId, setLocatedPlaylistId] = useState<string | null>(null)
  const [locateRequest, setLocateRequest] = useState<{ seq: number; path: string } | null>(null)
  const locateRequestSeqRef = useRef(0)
  const [playingPlaylistIds, setPlayingPlaylistIds] = useState<string[]>([])
  const queueSource = usePlayQueueStore((s) => s.queueSource)
  const queueSourceKey = usePlayQueueStore((s) => s.queueSourceKey)
  const locateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const gridRef = useRef<VirtualCoverGridHandle>(null)

  useEffect(() => {
    return () => {
      if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
    }
  }, [])

  const requestLocateCurrentSong = useCallback((path: string) => {
    locateRequestSeqRef.current += 1
    setLocateRequest({ seq: locateRequestSeqRef.current, path })
  }, [])
  const handleLocateHandled = useCallback((seq: number) => {
    setLocateRequest((prev) => (prev?.seq === seq ? null : prev))
  }, [])

  // 二级菜单小标记：查询当前歌曲所在的全部歌单（含队列来源歌单，避免拉取期间闪烁）
  useEffect(() => {
    let cancelled = false
    if (!currentSong) {
      setPlayingPlaylistIds([])
      return
    }
    Promise.resolve(api.getPlaylistsForSong(currentSong.path))
      .then((ids) => {
        if (!cancelled) setPlayingPlaylistIds(Array.isArray(ids) ? ids : [])
      })
      .catch(() => {
        if (!cancelled) setPlayingPlaylistIds([])
      })
    return () => {
      cancelled = true
    }
  }, [currentSong])

  const playingPlaylistKeys = useMemo(() => {
    const set = new Set(playingPlaylistIds)
    if (queueSource === 'playlist' && queueSourceKey) set.add(queueSourceKey)
    return set
  }, [playingPlaylistIds, queueSource, queueSourceKey])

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

  const primaryColor = useThemeStore(selectPrimaryColor)

  useEffect(() => {
    void fetchPlaylists()
  }, [fetchPlaylists])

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

  const filteredPlaylists = useMemo(() => {
    const prepared = prepareSearchQuery(searchQuery)
    if (!prepared) return playlists
    return playlists.filter((playlist) => matchesSearchQuery(playlist.name, prepared))
  }, [playlists, searchQuery])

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

  /** 定位到包含当前播放歌曲的歌单卡片（多个歌单时取当前列表里第一个可见的） */
  const locateCurrentPlaylist = useCallback(async () => {
    if (!currentSong) {
      toast('当前没有正在播放的歌曲')
      return
    }
    try {
      const ids = await api.getPlaylistsForSong(currentSong.path)
      const target = filteredPlaylists.find((playlist) => ids.includes(playlist.id))
      if (!target) {
        toast(
          ids.length === 0 ? '正在播放的歌曲不在任何歌单中' : '正在播放的歌曲所在歌单不在当前列表中'
        )
        return
      }
      setLocatedPlaylistId(target.id)
      if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
      locateTimerRef.current = setTimeout(() => setLocatedPlaylistId(null), 1600)
      gridRef.current?.scrollToKey(target.id, { align: 'center', behavior: 'smooth' })
    } catch (error) {
      handleError(error, '定位正在播放歌单')
    }
  }, [currentSong, filteredPlaylists])

  // Agent 的 locate 命令：歌单列表定位到包含当前歌曲的歌单；进入详情后由详情页 hook 接管
  useEffect(() => {
    if (selectedPlaylistId) return
    const onLocate = () => void locateCurrentPlaylist()
    window.addEventListener(LOCATE_CURRENT_EVENT, onLocate)
    return () => window.removeEventListener(LOCATE_CURRENT_EVENT, onLocate)
  }, [selectedPlaylistId, locateCurrentPlaylist])

  // 全局搜索 / 外部跳转 / 右键「正在播放」：打开目标歌单详情，必要时定位当前歌曲
  useEffect(() => {
    if (entityNavRequest?.type !== 'playlist') return
    setSelectedPlaylistId(entityNavRequest.id)
    if (entityNavRequest.locateCurrent) {
      const playing = usePlayerStore.getState().currentSong
      if (playing) requestLocateCurrentSong(playing.path)
    }
    consumeEntityNav()
  }, [entityNavRequest, consumeEntityNav, requestLocateCurrentSong])

  const selectedPlaylist = selectedPlaylistId
    ? (playlists.find((playlist) => playlist.id === selectedPlaylistId) ?? null)
    : null

  // 歌单被删除（含详情页删除 / 其他视图）后自动回到列表；加载中先不要清掉目标歌单
  useEffect(() => {
    if (selectedPlaylistId && !selectedPlaylist && !isLoading) {
      setSelectedPlaylistId(null)
    }
  }, [selectedPlaylistId, selectedPlaylist, isLoading])

  // 详情页 Esc 返回歌单列表：走 Esc 分层栈，浮层 / 多选激活时自动让出优先级
  useEscapeLayer(Boolean(selectedPlaylist), () => setSelectedPlaylistId(null))

  // Alt+← / 鼠标侧键：先把歌单详情关掉，再走视图返回历史
  useEffect(() => {
    const onBack = (e: Event) => {
      if (!selectedPlaylistId) return
      e.preventDefault()
      setSelectedPlaylistId(null)
    }
    window.addEventListener(NAV_BACK_EVENT, onBack)
    return () => window.removeEventListener(NAV_BACK_EVENT, onBack)
  }, [selectedPlaylistId])

  const handleOpenPlaylist = useCallback((playlist: PlaylistSummary) => {
    setLocateRequest(null)
    setSelectedPlaylistId(playlist.id)
  }, [])

  const handleSelectRailPlaylist = useCallback((playlist: PlaylistSummary) => {
    setLocateRequest(null)
    setSelectedPlaylistId(playlist.id)
  }, [])

  /** 歌单详情页左键「正在播放」：切到包含当前歌曲的歌单，再框住当前歌曲 */
  const handleLocatePlaylistCurrent = useCallback(async () => {
    if (!currentSong) {
      toast('当前没有正在播放的歌曲')
      return
    }
    try {
      const ids = await api.getPlaylistsForSong(currentSong.path)
      if (!Array.isArray(ids) || ids.length === 0) {
        toast('正在播放的歌曲不在任何歌单中')
        return
      }
      if (selectedPlaylistId && ids.includes(selectedPlaylistId)) {
        requestLocateCurrentSong(currentSong.path)
        return
      }
      const target = playlists.find((playlist) => ids.includes(playlist.id))
      if (!target) {
        toast('正在播放的歌曲所在歌单不在当前列表中')
        return
      }
      setSelectedPlaylistId(target.id)
      requestLocateCurrentSong(currentSong.path)
    } catch (error) {
      handleError(error, '定位正在播放歌单')
    }
  }, [currentSong, selectedPlaylistId, playlists, requestLocateCurrentSong])

  const handleDeletePlaylist = useCallback(
    async (playlist: PlaylistSummary) => {
      const confirmed = await confirmDialog({
        title: `删除歌单「${playlist.name}」？`,
        description: `歌单内的 ${playlist.song_count} 首歌曲不会从曲库删除，仅移除歌单记录。`,
        variant: 'danger',
        confirmText: '删除',
      })
      if (!confirmed) return
      try {
        await deletePlaylist(playlist.id)
        toast.success('已删除歌单')
      } catch (error) {
        handleError(error, '删除歌单')
      }
    },
    [deletePlaylist]
  )

  const handleCardContextMenu = useCallback((playlist: PlaylistSummary, x: number, y: number) => {
    setContextMenu({ playlist, x, y })
  }, [])
  const closeContextMenu = useCallback(() => setContextMenu(null), [])
  const handleContextCover = useCallback(
    (playlist: PlaylistSummary) => {
      openCover(playlist)
    },
    [openCover]
  )
  const handleContextRename = useCallback(
    (playlist: PlaylistSummary) => {
      openRename(playlist)
    },
    [openRename]
  )
  const handleContextDelete = useCallback(
    (playlist: PlaylistSummary) => {
      void handleDeletePlaylist(playlist)
    },
    [handleDeletePlaylist]
  )
  const handleContextMoveBefore = useCallback(
    (playlist: PlaylistSummary) => {
      void movePlaylistBy(playlist, -1)
    },
    [movePlaylistBy]
  )
  const handleContextMoveAfter = useCallback(
    (playlist: PlaylistSummary) => {
      void movePlaylistBy(playlist, 1)
    },
    [movePlaylistBy]
  )

  // 右键「播放整个歌单」：拉取歌单曲目并按全局隐藏口径过滤后整单播放
  const handleContextPlayAll = useCallback(
    async (playlist: PlaylistSummary) => {
      try {
        const list = await api.getPlaylistSongs(playlist.id)
        const hidden = useLibraryStore.getState().hiddenPaths
        const visibleSongs = list.filter((song) => !hidden.has(song.path))
        if (visibleSongs.length === 0) {
          toast('歌单里没有可播放的歌曲')
          return
        }
        await playSong(visibleSongs[0], visibleSongs, 'playlist', playlist.id)
      } catch (error) {
        handleError(error, '播放歌单')
      }
    },
    [playSong]
  )

  // 右键「添加到播放列表」：把整个歌单的可见曲目追加进播放队列
  const handleContextAddToQueue = useCallback(async (playlist: PlaylistSummary) => {
    try {
      const list = await api.getPlaylistSongs(playlist.id)
      const hidden = useLibraryStore.getState().hiddenPaths
      const visibleSongs = list.filter((song) => !hidden.has(song.path))
      if (visibleSongs.length === 0) {
        toast('歌单里没有可添加的歌曲')
        return
      }
      usePlayQueueStore.getState().addBatchToQueue(visibleSongs)
      toast.success(`已添加 ${visibleSongs.length} 首到播放队列`)
    } catch (error) {
      handleError(error, '添加到播放队列')
    }
  }, [])

  const handleDuplicatePlaylist = useCallback(
    async (playlist: PlaylistSummary) => {
      try {
        const copy = await duplicatePlaylist(playlist.id)
        toast.success(`已复制为「${copy.name}」`)
      } catch (error) {
        handleError(error, '复制歌单')
      }
    },
    [duplicatePlaylist]
  )
  const handleContextDuplicate = useCallback(
    (playlist: PlaylistSummary) => {
      void handleDuplicatePlaylist(playlist)
    },
    [handleDuplicatePlaylist]
  )

  const renderPlaylistRailCover = useCallback(
    (playlist: PlaylistSummary, active: boolean) => (
      <RailPlaylistCover playlist={playlist} active={active} />
    ),
    []
  )

  if (selectedPlaylist) {
    return (
      <div className="h-full flex min-h-0">
        <EntityRail
          items={playlists}
          selectedKey={selectedPlaylist.id}
          getKey={railPlaylistKey}
          getLabel={railPlaylistLabel}
          query={railSearchQuery}
          playingKeys={playingPlaylistKeys}
          onSelect={handleSelectRailPlaylist}
          renderCover={renderPlaylistRailCover}
          ariaLabel="歌单二级菜单"
          switchLabel="歌单"
        />
        <div className="view-enter flex-1 min-w-0 h-full">
          <PlaylistDetail
            key={selectedPlaylist.id}
            playlist={selectedPlaylist}
            currentSongPath={currentSong?.path ?? null}
            likedPaths={likedPaths}
            hiddenPaths={hiddenPaths}
            onBack={() => {
              setLocateRequest(null)
              setSelectedPlaylistId(null)
            }}
            onRefresh={() => handleRefreshPlaylistDetail(selectedPlaylist)}
            onRename={openRename}
            onDelete={handleDeletePlaylist}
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
    )
  }

  const contextMenuPlaylistIndex = contextMenu
    ? playlists.findIndex((playlist) => playlist.id === contextMenu.playlist.id)
    : -1

  const newPlaylistButton = (
    <button
      type="button"
      onClick={openCreate}
      className="m3-state inline-flex items-center gap-1.5 h-10 px-4 rounded-full text-[13px] font-semibold active:scale-[0.98]"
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

  return (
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
        locateTooltip="定位到正在播放歌曲所在歌单"
      />

      {playlists.length === 0 ? (
        isLoading ? (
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
            renderItem={(playlist, _index, preload) => (
              <PlaylistCard
                playlist={playlist}
                isLocateTarget={locatedPlaylistId === playlist.id}
                preload={preload}
                onOpen={handleOpenPlaylist}
                onContextMenu={handleCardContextMenu}
                reorderEnabled={canReorderPlaylists}
                isPlaceholder={dragState?.playlist.id === playlist.id}
                onReorderPointerDown={handlePlaylistReorderPointerDown}
              />
            )}
          />
          {dragState && (
            <div className="playlist-drag-hint pointer-events-none absolute left-1/2 top-4 z-30 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/15 bg-[var(--scrim)] px-3 py-1.5 text-[12px] font-medium text-white shadow-[0_10px_30px_-12px_rgba(0,0,0,0.9)] backdrop-blur-md">
              <GripVertical size={13} className="text-zinc-300" />
              拖动调整位置
            </div>
          )}
        </div>
      )}

      <PlaylistContextMenu
        menu={contextMenu}
        onClose={closeContextMenu}
        onPlayAll={(playlist) => void handleContextPlayAll(playlist)}
        onAddToQueue={(playlist) => void handleContextAddToQueue(playlist)}
        onSetCover={handleContextCover}
        onRename={handleContextRename}
        onDelete={handleContextDelete}
        onDuplicate={handleContextDuplicate}
        onMoveBefore={canReorderPlaylists ? handleContextMoveBefore : undefined}
        onMoveAfter={canReorderPlaylists ? handleContextMoveAfter : undefined}
        canMoveBefore={canReorderPlaylists && contextMenuPlaylistIndex > 0}
        canMoveAfter={
          canReorderPlaylists &&
          contextMenuPlaylistIndex >= 0 &&
          contextMenuPlaylistIndex < playlists.length - 1
        }
      />

      {dragState && (
        <PlaylistDragPreview
          playlist={dragState.playlist}
          width={dragState.width}
          left={dragState.left}
          top={dragState.top}
          ghostRef={ghostRef}
        />
      )}
    </div>
  )
}
