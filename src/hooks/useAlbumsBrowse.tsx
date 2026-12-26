import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PRIMARY_COLOR_CSS_VAR } from '../config/themes'
import { useShallow } from 'zustand/shallow'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'
import { useEntityNavStore } from '../stores/entityNavStore'
import { usePersistedSearch, useDebouncedValue } from './index'
import { usePinyinEngine } from './usePinyinEngine'
import { useEscapeLayer } from './useEscapeLayer'
import { NAV_BACK_EVENT } from '../utils/navigationEvents'
import type { Album, AlbumSortKey } from '../utils/albums'
import { albumKeyOfSong } from '../utils/albums'
import type { Artist, ArtistSortKey } from '../utils/artists'
import { artistKeysOfSong } from '../utils/artists'
import {
  albumsOfArtist,
  buildLibraryIndex,
  filterAlbumsByQuery,
  filterArtistsByQuery,
  sortAlbumsList,
  sortArtistsList,
} from '../utils/librarySelectors'
import { RailAlbumCover, RailArtistCover } from '../components/albums/AlbumCovers'

/** 「专辑 / 歌手」浏览方式 */
export type BrowseMode = 'albums' | 'artists'

// 默认优先展示歌手：每次进入专辑页都先落在「歌手」，而不是记住上次停留的页签
export const MODE_OPTIONS: { key: BrowseMode; label: string }[] = [
  { key: 'artists', label: '歌手' },
  { key: 'albums', label: '专辑' },
]

interface UseAlbumsBrowseOptions {
  /** 切换浏览方式 / 选中条目时关闭打开的专辑 / 歌手右键菜单 */
  onCloseMenus: () => void
}

/**
 * 专辑 / 歌手浏览的状态、派生列表与导航编排：
 * 浏览模式、双搜索词、排序、选中实体、二级菜单筛选、当前播放高亮、实体导航跳转、
 * 详情 Esc 返回与后退事件。列表分组 / 筛选 / 排序一律复用 `librarySelectors` 既有 selector。
 */
export function useAlbumsBrowse({ onCloseMenus }: UseAlbumsBrowseOptions) {
  const [mode, setMode] = useState<BrowseMode>('artists')
  // 两种浏览方式各用独立的搜索词：切回来时不会带着另一种方式的关键词
  const [albumSearchInput, setAlbumSearchInput] = usePersistedSearch('albums')
  const [artistSearchInput, setArtistSearchInput] = usePersistedSearch('artists')
  const albumSearchQuery = useDebouncedValue(albumSearchInput, 300)
  const artistSearchQuery = useDebouncedValue(artistSearchInput, 300)
  const pinyinVersion = usePinyinEngine()

  // 默认按歌曲数从多到少排，曲库大时常用歌手 / 专辑自然排在前面
  const [albumSort, setAlbumSort] = useState<AlbumSortKey>('count')
  const [artistSort, setArtistSort] = useState<ArtistSortKey>('count')
  const [selectedAlbumKey, setSelectedAlbumKey] = useState<string | null>(null)
  const [selectedArtistKey, setSelectedArtistKey] = useState<string | null>(null)
  const [railSearchQuery, setRailSearchQuery] = useState('')
  // 专辑浏览时按歌手筛选（由歌手详情「N 张专辑」进入）；null 表示显示全部专辑
  const [artistAlbumFilterKey, setArtistAlbumFilterKey] = useState<string | null>(null)

  const currentSong = usePlayerStore((s) => s.currentSong)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const primaryColor = PRIMARY_COLOR_CSS_VAR

  const {
    songs,
    isLoading,
    isRefreshing,
    refreshSongPaths,
    likedPaths,
    hiddenPaths,
    artistCovers,
    toggleLike,
    toggleHidden,
    batchToggleLike,
    batchToggleHidden,
  } = useLibraryStore(
    useShallow((s) => ({
      songs: s.songs,
      isLoading: s.isLoading,
      isRefreshing: s.isRefreshing,
      refreshSongPaths: s.refreshSongPaths,
      likedPaths: s.likedPaths,
      hiddenPaths: s.hiddenPaths,
      artistCovers: s.artistCovers,
      toggleLike: s.toggleLike,
      toggleHidden: s.toggleHidden,
      batchToggleLike: s.batchToggleLike,
      batchToggleHidden: s.batchToggleHidden,
    }))
  )

  // 定位请求：跨实体跳转后由详情页的 locate hook 消费
  const [locateRequest, setLocateRequest] = useState<{ seq: number; path: string } | null>(null)
  const locateRequestSeqRef = useRef(0)

  const requestLocateCurrentSong = useCallback((path: string) => {
    locateRequestSeqRef.current += 1
    setLocateRequest({ seq: locateRequestSeqRef.current, path })
  }, [])

  // 隐藏歌曲不参与展示（与本地音乐列表口径一致）
  const visibleSongs = useMemo(
    () => songs.filter((song) => !hiddenPaths.has(song.path)),
    [songs, hiddenPaths]
  )

  // 专辑 / 歌手列表刷新：刷新当前浏览模式下所有可见歌曲的标签、封面（专辑图）与歌词
  const handleRefreshList = useCallback(() => {
    const paths = visibleSongs.map((song) => song.path)
    void refreshSongPaths(
      paths,
      mode === 'artists' ? { zh: '「歌手」', en: 'Artists' } : { zh: '「专辑」', en: 'Albums' }
    )
  }, [visibleSongs, mode, refreshSongPaths])

  const { albums, artists } = useMemo(() => buildLibraryIndex(visibleSongs), [visibleSongs])

  const albumCandidates = useMemo(() => {
    if (!artistAlbumFilterKey) return albums
    return albumsOfArtist(albums, artistAlbumFilterKey)
  }, [albums, artistAlbumFilterKey])

  const sortedAlbums = useMemo(() => {
    void pinyinVersion
    return sortAlbumsList(filterAlbumsByQuery(albumCandidates, albumSearchQuery), albumSort)
  }, [albumCandidates, albumSearchQuery, albumSort, pinyinVersion])
  const sortedArtists = useMemo(() => {
    void pinyinVersion
    return sortArtistsList(filterArtistsByQuery(artists, artistSearchQuery), artistSort)
  }, [artists, artistSearchQuery, artistSort, pinyinVersion])
  // 二级菜单不受列表搜索词影响（搜索「周」后菜单仍可切到其他歌手 / 专辑）；
  // 专辑菜单保留「按歌手筛选」上下文，进入某歌手专辑列表时只列该歌手的专辑。
  const railAlbums = useMemo(
    () => sortAlbumsList(albumCandidates, albumSort),
    [albumCandidates, albumSort]
  )
  const railArtists = useMemo(() => sortArtistsList(artists, artistSort), [artists, artistSort])

  const selectedAlbum = selectedAlbumKey
    ? (albums.find((album) => album.key === selectedAlbumKey) ?? null)
    : null
  const selectedArtist = selectedArtistKey
    ? (artists.find((artist) => artist.key === selectedArtistKey) ?? null)
    : null
  const albumFilterArtist = artistAlbumFilterKey
    ? (artists.find((artist) => artist.key === artistAlbumFilterKey) ?? null)
    : null

  // 自定义歌手头像封面：仅当映射的歌曲仍在当前歌手名下时生效，否则回退默认头像
  const customCoverSongOf = useCallback(
    (artist: Artist): string | undefined => {
      const path = artistCovers[artist.key]
      if (!path) return undefined
      return artist.songs.some((song) => song.path === path) ? path : undefined
    },
    [artistCovers]
  )
  const selectedArtistCoverSongPath = selectedArtist ? customCoverSongOf(selectedArtist) : undefined
  // 稳定 renderCover 引用，配合 memo 化的 RailAlbumCover / RailArtistCover，选中切换时不重渲染未变化行
  const renderAlbumRailCover = useCallback(
    (album: Album, active: boolean) => <RailAlbumCover album={album} active={active} />,
    []
  )
  const renderArtistRailCover = useCallback(
    (artist: Artist, active: boolean) => (
      <RailArtistCover
        artist={artist}
        customCoverSongPath={customCoverSongOf(artist)}
        active={active}
      />
    ),
    [customCoverSongOf]
  )

  const currentAlbumKey = useMemo(() => {
    if (!currentSong) return null
    // 合作曲缺少 album_artist 时，以实际聚合结果为准，避免「正在播放」高亮不到所属专辑
    const grouped = albums.find((album) =>
      album.songs.some((song) => song.path === currentSong.path)
    )
    return grouped?.key ?? albumKeyOfSong(currentSong)
  }, [currentSong, albums])
  // 合唱歌曲会同时点亮每一位参与歌手的卡片
  const currentArtistKeys = useMemo(
    () => (currentSong ? artistKeysOfSong(currentSong) : []),
    [currentSong]
  )
  const currentAlbumKeys = useMemo(
    () => (currentAlbumKey ? [currentAlbumKey] : []),
    [currentAlbumKey]
  )

  const handleModeChange = useCallback(
    (next: BrowseMode) => {
      // 手动切换浏览方式或由跨视图导航进入时，清除上一次的歌手专辑筛选
      onCloseMenus()
      setArtistAlbumFilterKey(null)
      setMode(next)
    },
    [onCloseMenus]
  )

  // 跨视图跳转（任意列表行内点击「专辑名 / 歌手名」）：
  // 打开对应详情，并把浏览方式同步过去，这样从详情返回时看到的是同类网格
  const entityNavRequest = useEntityNavStore((s) => s.request)
  const consumeEntityNav = useEntityNavStore((s) => s.consume)
  useEffect(() => {
    if (!entityNavRequest) return
    if (entityNavRequest.type === 'album') {
      setSelectedArtistKey(null)
      setSelectedAlbumKey(entityNavRequest.key)
      handleModeChange('albums')
      if (entityNavRequest.locateCurrent) {
        const playing = usePlayerStore.getState().currentSong
        if (playing) requestLocateCurrentSong(playing.path)
      }
    } else if (entityNavRequest.type === 'artist') {
      setSelectedAlbumKey(null)
      setSelectedArtistKey(entityNavRequest.key)
      handleModeChange('artists')
      if (entityNavRequest.locateCurrent) {
        const playing = usePlayerStore.getState().currentSong
        if (playing) requestLocateCurrentSong(playing.path)
      }
    } else if (entityNavRequest.type === 'browse') {
      setSelectedAlbumKey(null)
      setSelectedArtistKey(null)
      handleModeChange(entityNavRequest.mode)
    } else {
      return
    }
    consumeEntityNav()
  }, [entityNavRequest, consumeEntityNav, handleModeChange, requestLocateCurrentSong])

  // 条目因隐藏/扫描变化消失时回到网格
  useEffect(() => {
    if (selectedAlbumKey && !selectedAlbum) setSelectedAlbumKey(null)
  }, [selectedAlbumKey, selectedAlbum])

  useEffect(() => {
    if (selectedArtistKey && !selectedArtist) setSelectedArtistKey(null)
  }, [selectedArtistKey, selectedArtist])

  // 歌手因隐藏 / 扫描变化消失时清除对应筛选
  useEffect(() => {
    if (artistAlbumFilterKey && !albumFilterArtist) setArtistAlbumFilterKey(null)
  }, [artistAlbumFilterKey, albumFilterArtist])

  // 详情页 Esc 返回网格：走 Esc 分层栈，浮层 / 多选激活时自动让出优先级
  const hasDetail = Boolean(selectedAlbum || selectedArtist)
  const closeDetail = useCallback(() => {
    setSelectedAlbumKey(null)
    setSelectedArtistKey(null)
    setLocateRequest(null)
  }, [])
  useEscapeLayer(hasDetail, closeDetail)

  // Alt+← / 鼠标侧键：先把专辑 / 歌手详情关掉，再走视图返回历史
  useEffect(() => {
    const onBack = (e: Event) => {
      if (!selectedAlbumKey && !selectedArtistKey) return
      e.preventDefault()
      closeDetail()
    }
    window.addEventListener(NAV_BACK_EVENT, onBack)
    return () => window.removeEventListener(NAV_BACK_EVENT, onBack)
  }, [selectedAlbumKey, selectedArtistKey, closeDetail])

  const handleOpenAlbum = useCallback((album: Album) => {
    setLocateRequest(null)
    setSelectedAlbumKey(album.key)
  }, [])

  const handleOpenArtist = useCallback((artist: Artist) => {
    setLocateRequest(null)
    setSelectedArtistKey(artist.key)
  }, [])

  const handleSelectRailAlbum = useCallback(
    (album: Album) => {
      onCloseMenus()
      setLocateRequest(null)
      setSelectedArtistKey(null)
      setSelectedAlbumKey(album.key)
    },
    [onCloseMenus]
  )

  const handleSelectRailArtist = useCallback(
    (artist: Artist) => {
      onCloseMenus()
      setLocateRequest(null)
      setSelectedAlbumKey(null)
      setSelectedArtistKey(artist.key)
    },
    [onCloseMenus]
  )

  // 专辑详情点击歌手名：直接打开该歌手详情，并把浏览方式切到歌手
  const handleOpenArtistByKey = useCallback((artistKey: string) => {
    setArtistAlbumFilterKey(null)
    setSelectedAlbumKey(null)
    setSelectedArtistKey(artistKey)
    setMode('artists')
  }, [])

  // 歌手详情「N 张专辑」：像点击专辑 / 歌手切换一样进入专辑网格，并筛选出该歌手的专辑
  const handleOpenArtistAlbums = useCallback(
    (artist: Artist) => {
      setSelectedAlbumKey(null)
      setSelectedArtistKey(null)
      setArtistAlbumFilterKey(artist.key)
      setAlbumSearchInput('')
      setMode('albums')
    },
    [setAlbumSearchInput]
  )

  return {
    // 状态
    mode,
    albumSearchInput,
    setAlbumSearchInput,
    artistSearchInput,
    setArtistSearchInput,
    albumSort,
    setAlbumSort,
    artistSort,
    setArtistSort,
    selectedAlbumKey,
    selectedArtistKey,
    setSelectedAlbumKey,
    setSelectedArtistKey,
    railSearchQuery,
    setRailSearchQuery,
    artistAlbumFilterKey,
    setArtistAlbumFilterKey,
    albumFilterArtist,
    // 派生列表 / 实体
    songs,
    visibleSongs,
    albums,
    artists,
    albumCandidates,
    sortedAlbums,
    sortedArtists,
    railAlbums,
    railArtists,
    selectedAlbum,
    selectedArtist,
    currentSong,
    isPlaying,
    currentAlbumKey,
    currentArtistKeys,
    currentAlbumKeys,
    customCoverSongOf,
    selectedArtistCoverSongPath,
    renderAlbumRailCover,
    renderArtistRailCover,
    // 曲库切片
    isLoading,
    isRefreshing,
    refreshSongPaths,
    likedPaths,
    hiddenPaths,
    toggleLike,
    toggleHidden,
    batchToggleLike,
    batchToggleHidden,
    primaryColor,
    // 定位请求
    locateRequest,
    setLocateRequest,
    requestLocateCurrentSong,
    // 动作
    handleRefreshList,
    handleModeChange,
    handleOpenAlbum,
    handleOpenArtist,
    handleSelectRailAlbum,
    handleSelectRailArtist,
    handleOpenArtistByKey,
    handleOpenArtistAlbums,
    closeDetail,
  }
}
