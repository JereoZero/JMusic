import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useShallow } from 'zustand/shallow'
import { Music } from 'lucide-react'
import { usePlayerStore } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import api from '../api'
import type { PlayHistory } from '../api'
import type { Song } from '../types'
import { APP_CONFIG } from '../config'
import { playHistoryToSong } from '../utils/adapters'
import { searchByQuery } from '../utils/searchService'
import {
  getCachedPlayHistory,
  getPlayHistoryCacheRevision,
  writePlayHistoryCache,
} from '../utils/playHistoryCache'
import SongList from '../components/SongList'
import ViewHeader from '../components/ViewHeader'
import { useSongSort, useDebouncedValue, usePersistedSearch } from '../hooks'
import { usePinyinEngine } from '../hooks/usePinyinEngine'
import { useLocateCurrentSong } from '../hooks/useLocateCurrentSong'
import { useViewActive } from '../app/viewActivity'
import { handleError } from '../utils/errorHandler'

export default function HistoryView() {
  // 播放历史缓存：切走再切回时先用上次结果渲染，后台静默刷新，避免每次挂载都闪骨架/加载态
  const [initialCachedHistory] = useState<PlayHistory[] | null>(() => getCachedPlayHistory())
  const [playHistory, setPlayHistory] = useState<PlayHistory[]>(() => initialCachedHistory ?? [])
  const [isLoading, setIsLoading] = useState(() => initialCachedHistory === null)
  const [searchInput, setSearchInput] = usePersistedSearch('history')
  const searchQuery = useDebouncedValue(searchInput, 300)
  const pinyinVersion = usePinyinEngine()
  const loadOpIdRef = useRef(0)
  const viewActive = useViewActive()
  const initialLoadStartedRef = useRef(false)
  const initialLoadCompletedRef = useRef(false)
  const loadedCacheRevisionRef = useRef<number | null>(null)

  const playSong = usePlayerStore((s) => s.playSong)
  const { listRef, currentSong, locateCurrent } = useLocateCurrentSong()
  const currentSongPath = currentSong?.path ?? null
  const lastSongPathRef = useRef<string | null>(currentSongPath)
  const openAddToPlaylist = usePlaylistDialogStore((s) => s.openAdd)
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

  // 统一的加载函数，带竞态保护（防止快速刷新或卸载后 setState）
  const loadPlayHistory = useCallback(async () => {
    const opId = ++loadOpIdRef.current
    // 已有缓存时静默刷新，不再重复进入骨架态
    if (getCachedPlayHistory() === null) setIsLoading(true)
    try {
      while (opId === loadOpIdRef.current) {
        const cacheRevision = getPlayHistoryCacheRevision()
        const data = await api.getPlayHistory(APP_CONFIG.ui.historyFetchLimit)
        if (opId !== loadOpIdRef.current) return
        if (writePlayHistoryCache(data, cacheRevision)) {
          loadedCacheRevisionRef.current = cacheRevision
          setPlayHistory(data)
          return
        }
        // 请求期间缓存被清空/恢复备份重置：丢弃旧响应，按新代际重新拉取
        setIsLoading(true)
      }
    } catch (error) {
      if (opId !== loadOpIdRef.current) return
      handleError(error, '加载播放历史')
    } finally {
      if (opId === loadOpIdRef.current) {
        setIsLoading(false)
        initialLoadCompletedRef.current = true
      }
    }
  }, [])

  // M12 修复：切歌后刷新历史用 3s 防抖，避免快速切歌（按 next 5 次）触发 5 次 API
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  /* eslint-disable react-hooks/exhaustive-deps */
  useEffect(() => {
    if (!viewActive) return
    // Activity 隐藏后恢复会重新执行 effect：首次激活才立即拉取；隐藏期间未完成的请求在恢复后重试，
    // 已完成加载的视图切回时保留现有列表，不重复请求。
    if (!initialLoadStartedRef.current) {
      initialLoadStartedRef.current = true
      void loadPlayHistory()
    } else if (loadedCacheRevisionRef.current !== getPlayHistoryCacheRevision()) {
      // 隐藏期间缓存被重置（清空历史 / 恢复备份）时，恢复后强制重新拉取
      void loadPlayHistory()
    }
    // 隐藏 / 卸载时递增 opId，使进行中的请求 opId 不再匹配，跳过 setState
    return () => {
      loadOpIdRef.current++
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current)
        refreshTimerRef.current = null
      }
      if (!initialLoadCompletedRef.current) initialLoadStartedRef.current = false
    }
  }, [viewActive, loadPlayHistory])

  // 播放新歌后自动刷新历史（3s 防抖：快速切歌只刷新一次）
  // 只有当前歌曲路径真正变化时才安排刷新，Activity 恢复且歌曲未变时不重复定时。
  useEffect(() => {
    if (!viewActive) return
    const previousSongPath = lastSongPathRef.current
    if (previousSongPath === currentSongPath) return
    if (!currentSongPath) {
      lastSongPathRef.current = null
      return
    }
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current)
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null
      // 定时真正触发后才记录已刷新路径；若在此期间切走导致定时器被取消，
      // 切回时会重新安排刷新，不会丢失隐藏期间发生的切歌刷新。
      lastSongPathRef.current = currentSongPath
      void loadPlayHistory()
    }, 3000)
    return () => {
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current)
        refreshTimerRef.current = null
      }
    }
  }, [viewActive, currentSongPath, loadPlayHistory])
  /* eslint-enable react-hooks/exhaustive-deps */

  const visibleHistory = useMemo(
    () => playHistory.filter((item) => !hiddenPaths.has(item.path)),
    [playHistory, hiddenPaths]
  )
  // 正在播放的歌曲固定显示在第一位（尚未写入历史时也显示）；
  // 历史里同路径的旧记录先剔除，避免当前歌曲在列表里重复出现。
  const pinnedCurrentSong = useMemo(() => {
    void pinyinVersion
    if (!currentSong) return null
    if (hiddenPaths.has(currentSong.path)) return null
    return searchByQuery([currentSong], searchQuery).length > 0 ? currentSong : null
  }, [currentSong, hiddenPaths, searchQuery, pinyinVersion])

  const filteredHistory = useMemo(() => {
    void pinyinVersion
    const base = searchByQuery(visibleHistory, searchQuery).map(playHistoryToSong)
    if (!pinnedCurrentSong) return base
    return base.filter((song) => song.path !== pinnedCurrentSong.path)
  }, [visibleHistory, searchQuery, pinnedCurrentSong, pinyinVersion])

  const {
    sortedItems: filteredAndSortedSongs,
    titleSort,
    artistSort,
    albumSort,
    durationSort,
    handleTitleSort,
    handleArtistSort,
    handleAlbumSort,
    handleDurationSort,
  } = useSongSort(filteredHistory, undefined, 'history', undefined)

  const displayedSongs = useMemo(
    () =>
      pinnedCurrentSong ? [pinnedCurrentSong, ...filteredAndSortedSongs] : filteredAndSortedSongs,
    [pinnedCurrentSong, filteredAndSortedSongs]
  )
  const totalHistoryCount = Math.max(visibleHistory.length, displayedSongs.length)

  const handlePlayFromHistory = useCallback(
    (song: Song) => {
      playSong(song, displayedSongs, 'history')
    },
    [playSong, displayedSongs]
  )

  // 播放历史刷新：先刷新历史里歌曲的标签 / 封面 / 歌词，再重新拉取历史记录
  const handleRefresh = useCallback(async () => {
    const paths = Array.from(new Set(playHistory.map((item) => item.path)))
    await refreshSongPaths(paths, { zh: '「播放历史」', en: 'Play History' })
    await loadPlayHistory()
  }, [playHistory, refreshSongPaths, loadPlayHistory])

  return (
    <div className="h-full flex flex-col select-none">
      <ViewHeader
        title="播放历史"
        count={displayedSongs.length}
        totalCount={totalHistoryCount}
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        onRefresh={handleRefresh}
        isLoading={isLoading || isRefreshing}
        onLocateCurrent={locateCurrent}
      />

      <SongList
        ref={listRef}
        songs={displayedSongs}
        currentSongPath={currentSongPath}
        likedPaths={likedPaths}
        hiddenPaths={hiddenPaths}
        onPlay={handlePlayFromHistory}
        onToggleLike={toggleLike}
        onToggleHidden={toggleHidden}
        onBatchLike={batchToggleLike}
        onBatchHide={batchToggleHidden}
        onBatchAddToPlaylist={openAddToPlaylist}
        showHeader
        onTitleSort={handleTitleSort}
        onArtistSort={handleArtistSort}
        onAlbumSort={handleAlbumSort}
        onDurationSort={handleDurationSort}
        durationSort={durationSort}
        searchQuery={searchQuery}
        titleSort={titleSort}
        artistSort={artistSort}
        albumSort={albumSort}
        emptyIcon={<Music size={22} />}
        emptyTitle="暂无播放历史"
        emptyDescription="播放歌曲后会自动记录"
        isLoading={isLoading}
      />
    </div>
  )
}
