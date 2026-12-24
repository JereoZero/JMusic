import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/shallow'
import { Disc3, Users, X } from 'lucide-react'
import { toast } from 'sonner'
import { usePlayerStore } from '../stores/playerStore'
import { usePlayQueueStore } from '../stores/playQueueStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import type { AnchorRect } from '../utils/anchor'
import { useEntityNavStore } from '../stores/entityNavStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import ViewHeader from '../components/ViewHeader'
import VirtualCoverGrid, { type VirtualCoverGridHandle } from '../components/VirtualCoverGrid'
import EntityRail from '../components/EntityRail'
import CoverCard from '../components/albums/AlbumCoverCard'
import {
  SegmentedControl,
  GridEmptyState,
  GridSkeleton,
} from '../components/albums/AlbumsGridParts'
import EntityDetail from '../components/albums/EntityDetail'
import { RailAlbumCover, RailArtistCover } from '../components/albums/AlbumCovers'
import {
  railAlbumKey,
  railAlbumLabel,
  railArtistKey,
  railArtistLabel,
  ALBUM_FALLBACK_ICON,
  ARTIST_FALLBACK_ICON,
} from '../components/albums/albumShared'
import ArtistContextMenu, { type ArtistContextMenuState } from '../components/ArtistContextMenu'
import AlbumContextMenu, { type AlbumContextMenuState } from '../components/AlbumContextMenu'
import { useArtistCoverDialogStore } from '../stores/artistCoverDialogStore'
import { LOCATE_CURRENT_EVENT, useDebouncedValue, usePersistedSearch } from '../hooks'
import { formatDuration } from '../utils/format'
import type { Song } from '../types'
import {
  ALBUM_SORT_OPTIONS,
  albumKeyOfSong,
  albumBelongsToArtist,
  filterAlbums,
  groupSongsByAlbum,
  sortAlbums,
  type Album,
  type AlbumSortKey,
} from '../utils/albums'
import {
  ARTIST_SORT_OPTIONS,
  artistKeysOfSong,
  filterArtists,
  groupSongsByArtist,
  songBelongsToArtist,
  sortArtists,
  type Artist,
  type ArtistSortKey,
} from '../utils/artists'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { NAV_BACK_EVENT } from '../utils/navigationEvents'

/** 「专辑 / 歌手」浏览方式 */
type BrowseMode = 'albums' | 'artists'

// 默认优先展示歌手：每次进入专辑页都先落在「歌手」，而不是记住上次停留的页签
const MODE_OPTIONS = [
  { key: 'artists' as BrowseMode, label: '歌手' },
  { key: 'albums' as BrowseMode, label: '专辑' },
]

export default function AlbumsView() {
  const [mode, setMode] = useState<BrowseMode>('artists')
  // 两种浏览方式各用独立的搜索词：切回来时不会带着另一种方式的关键词
  const [albumSearchInput, setAlbumSearchInput] = usePersistedSearch('albums')
  const [artistSearchInput, setArtistSearchInput] = usePersistedSearch('artists')
  const albumSearchQuery = useDebouncedValue(albumSearchInput, 300)
  const artistSearchQuery = useDebouncedValue(artistSearchInput, 300)

  // 默认按歌曲数从多到少排，曲库大时常用歌手 / 专辑自然排在前面
  const [albumSort, setAlbumSort] = useState<AlbumSortKey>('count')
  const [artistSort, setArtistSort] = useState<ArtistSortKey>('count')
  const [selectedAlbumKey, setSelectedAlbumKey] = useState<string | null>(null)
  const [selectedArtistKey, setSelectedArtistKey] = useState<string | null>(null)
  const [railSearchQuery, setRailSearchQuery] = useState('')
  // 专辑浏览时按歌手筛选（由歌手详情「N 张专辑」进入）；null 表示显示全部专辑
  const [artistAlbumFilterKey, setArtistAlbumFilterKey] = useState<string | null>(null)
  const [artistMenu, setArtistMenu] = useState<ArtistContextMenuState | null>(null)
  const [albumMenu, setAlbumMenu] = useState<AlbumContextMenuState | null>(null)

  const currentSong = usePlayerStore((s) => s.currentSong)
  const playSong = usePlayerStore((s) => s.playSong)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const [locatedKey, setLocatedKey] = useState<string | null>(null)
  const locateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const gridRef = useRef<VirtualCoverGridHandle>(null)
  const [locateRequest, setLocateRequest] = useState<{ seq: number; path: string } | null>(null)
  const locateRequestSeqRef = useRef(0)

  const requestLocateCurrentSong = useCallback((path: string) => {
    locateRequestSeqRef.current += 1
    setLocateRequest({ seq: locateRequestSeqRef.current, path })
  }, [])
  const handleLocateHandled = useCallback((seq: number) => {
    setLocateRequest((prev) => (prev?.seq === seq ? null : prev))
  }, [])

  useEffect(() => {
    return () => {
      if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
    }
  }, [])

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

  const primaryColor = useThemeStore(selectPrimaryColor)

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

  const albums = useMemo(() => groupSongsByAlbum(visibleSongs), [visibleSongs])
  const artists = useMemo(() => groupSongsByArtist(visibleSongs), [visibleSongs])

  const albumCandidates = useMemo(() => {
    if (!artistAlbumFilterKey) return albums
    return albums.filter((album) => albumBelongsToArtist(album, artistAlbumFilterKey))
  }, [albums, artistAlbumFilterKey])

  const sortedAlbums = useMemo(
    () => sortAlbums(filterAlbums(albumCandidates, albumSearchQuery), albumSort),
    [albumCandidates, albumSearchQuery, albumSort]
  )
  const sortedArtists = useMemo(
    () => sortArtists(filterArtists(artists, artistSearchQuery), artistSort),
    [artists, artistSearchQuery, artistSort]
  )
  // 二级菜单不受列表搜索词影响（搜索「周」后菜单仍可切到其他歌手 / 专辑）；
  // 专辑菜单保留「按歌手筛选」上下文，进入某歌手专辑列表时只列该歌手的专辑。
  const railAlbums = useMemo(
    () => sortAlbums(albumCandidates, albumSort),
    [albumCandidates, albumSort]
  )
  const railArtists = useMemo(() => sortArtists(artists, artistSort), [artists, artistSort])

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

  const closeArtistMenu = useCallback(() => setArtistMenu(null), [])
  const openArtistMenu = useCallback((artist: Artist, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setAlbumMenu(null)
    setArtistMenu({ artist, x: e.clientX, y: e.clientY })
  }, [])
  const closeAlbumMenu = useCallback(() => setAlbumMenu(null), [])
  const openAlbumMenu = useCallback((album: Album, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setArtistMenu(null)
    setAlbumMenu({ album, x: e.clientX, y: e.clientY })
  }, [])
  const handleChooseArtistCover = useCallback((artist: Artist) => {
    useArtistCoverDialogStore.getState().open(artist)
  }, [])

  // 歌手 / 专辑右键的批量动作：本质就是对这一组歌曲逐首执行与单曲相同的逻辑
  // （隐藏新添歌曲不会被自动隐藏，恢复也从隐藏页逐首恢复）
  const handlePlayEntitySongs = useCallback(
    (songs: Song[], source: 'album' | 'artist', sourceKey: string) => {
      if (songs.length === 0) return
      void playSong(songs[0], songs, source, sourceKey)
    },
    [playSong]
  )
  const handleAddSongsToQueue = useCallback((songs: Song[]) => {
    if (songs.length === 0) return
    usePlayQueueStore.getState().addBatchToQueue(songs)
    toast.success(`已添加 ${songs.length} 首到播放队列`)
  }, [])
  const handleAddSongsToPlaylist = useCallback((songs: Song[], anchor?: AnchorRect) => {
    if (songs.length === 0) return
    usePlaylistDialogStore.getState().openAdd(
      songs.map((song) => song.path),
      anchor
    )
  }, [])
  const handleHideSongs = useCallback(
    (songs: Song[]) => {
      if (songs.length === 0) return
      void batchToggleHidden(
        songs.map((song) => song.path),
        true
      )
    },
    [batchToggleHidden]
  )

  const artistContextMenuNode = (
    <ArtistContextMenu
      menu={artistMenu}
      onClose={closeArtistMenu}
      onPlayAll={(artist) => handlePlayEntitySongs(artist.songs, 'artist', artist.key)}
      onAddToQueue={(artist) => handleAddSongsToQueue(artist.songs)}
      onAddToPlaylist={(artist, anchor) => handleAddSongsToPlaylist(artist.songs, anchor)}
      onChooseCover={handleChooseArtistCover}
      onHide={(artist) => handleHideSongs(artist.songs)}
    />
  )
  const albumContextMenuNode = (
    <AlbumContextMenu
      menu={albumMenu}
      onClose={closeAlbumMenu}
      onPlayAll={(album) => handlePlayEntitySongs(album.songs, 'album', album.key)}
      onAddToQueue={(album) => handleAddSongsToQueue(album.songs)}
      onAddToPlaylist={(album, anchor) => handleAddSongsToPlaylist(album.songs, anchor)}
      onHide={(album) => handleHideSongs(album.songs)}
    />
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

  const handleModeChange = useCallback((next: BrowseMode) => {
    // 手动切换浏览方式或由跨视图导航进入时，清除上一次的歌手专辑筛选
    setArtistAlbumFilterKey(null)
    setArtistMenu(null)
    setAlbumMenu(null)
    setMode(next)
  }, [])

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
  const handleCloseDetail = useCallback(() => {
    setSelectedAlbumKey(null)
    setSelectedArtistKey(null)
    setLocateRequest(null)
  }, [])
  useEscapeLayer(hasDetail, handleCloseDetail)

  // Alt+← / 鼠标侧键：先把专辑 / 歌手详情关掉，再走视图返回历史
  useEffect(() => {
    const onBack = (e: Event) => {
      if (!selectedAlbumKey && !selectedArtistKey) return
      e.preventDefault()
      handleCloseDetail()
    }
    window.addEventListener(NAV_BACK_EVENT, onBack)
    return () => window.removeEventListener(NAV_BACK_EVENT, onBack)
  }, [selectedAlbumKey, selectedArtistKey, handleCloseDetail])

  /** 网格视图中滚动到当前播放歌曲对应的歌手 / 专辑卡片并短暂高亮 */
  const scrollToGridEntity = useCallback((key: string) => {
    const found = gridRef.current?.scrollToKey(key, { align: 'center', behavior: 'smooth' })
    if (!found) return false
    setLocatedKey(key)
    if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
    locateTimerRef.current = setTimeout(() => setLocatedKey(null), 1600)
    return true
  }, [])

  const handleLocateCurrent = useCallback(() => {
    if (!currentSong) {
      toast('当前没有正在播放的歌曲')
      return
    }
    if (mode === 'artists') {
      const visibleKeys = new Set(sortedArtists.map((artist) => artist.key))
      const target = currentArtistKeys.find((key) => visibleKeys.has(key))
      if (!target) {
        toast('正在播放的歌曲所属歌手不在当前列表中')
        return
      }
      scrollToGridEntity(target)
      return
    }
    const visibleKeys = new Set(sortedAlbums.map((album) => album.key))
    if (!currentAlbumKey || !visibleKeys.has(currentAlbumKey)) {
      toast('正在播放的歌曲所属专辑不在当前列表中')
      return
    }
    scrollToGridEntity(currentAlbumKey)
  }, [
    currentSong,
    mode,
    sortedArtists,
    currentArtistKeys,
    sortedAlbums,
    currentAlbumKey,
    scrollToGridEntity,
  ])

  // Agent 的 locate 命令：网格视图自行定位；进入专辑 / 歌手详情后由详情页的同名 hook 接管
  useEffect(() => {
    if (selectedAlbumKey || selectedArtistKey) return
    const onLocate = () => handleLocateCurrent()
    window.addEventListener(LOCATE_CURRENT_EVENT, onLocate)
    return () => window.removeEventListener(LOCATE_CURRENT_EVENT, onLocate)
  }, [selectedAlbumKey, selectedArtistKey, handleLocateCurrent])

  const handleOpenAlbum = useCallback((album: Album) => {
    setLocateRequest(null)
    setSelectedAlbumKey(album.key)
  }, [])

  const handleOpenArtist = useCallback((artist: Artist) => {
    setLocateRequest(null)
    setSelectedArtistKey(artist.key)
  }, [])

  const handleSelectRailAlbum = useCallback((album: Album) => {
    setArtistMenu(null)
    setLocateRequest(null)
    setSelectedArtistKey(null)
    setSelectedAlbumKey(album.key)
  }, [])

  const handleSelectRailArtist = useCallback((artist: Artist) => {
    setArtistMenu(null)
    setLocateRequest(null)
    setSelectedAlbumKey(null)
    setSelectedArtistKey(artist.key)
  }, [])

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

  /** 详情页左键「正在播放」：若当前歌曲属于二级菜单里的另一实体，先切过去再框住当前歌曲 */
  const handleLocateAlbumCurrent = useCallback(() => {
    if (!currentSong) {
      toast('当前没有正在播放的歌曲')
      return
    }
    const containsCurrent = (album: Album) =>
      album.songs.some((song) => song.path === currentSong.path)
    const target =
      selectedAlbum && containsCurrent(selectedAlbum)
        ? selectedAlbum
        : railAlbums.find((album) => containsCurrent(album))
    if (!target) {
      toast('正在播放的歌曲所属专辑不在当前列表中')
      return
    }
    if (!selectedAlbum || target.key !== selectedAlbum.key) {
      setSelectedArtistKey(null)
      setSelectedAlbumKey(target.key)
    }
    requestLocateCurrentSong(currentSong.path)
  }, [currentSong, selectedAlbum, railAlbums, requestLocateCurrentSong])

  const handleLocateArtistCurrent = useCallback(() => {
    if (!currentSong) {
      toast('当前没有正在播放的歌曲')
      return
    }
    const target =
      selectedArtist && songBelongsToArtist(currentSong, selectedArtist.key)
        ? selectedArtist
        : railArtists.find((artist) => songBelongsToArtist(currentSong, artist.key))
    if (!target) {
      toast('正在播放的歌曲所属歌手不在当前列表中')
      return
    }
    if (!selectedArtist || target.key !== selectedArtist.key) {
      setSelectedAlbumKey(null)
      setSelectedArtistKey(target.key)
    }
    requestLocateCurrentSong(currentSong.path)
  }, [currentSong, selectedArtist, railArtists, requestLocateCurrentSong])

  if (selectedAlbum) {
    return (
      <div className="h-full flex min-h-0">
        <EntityRail
          items={railAlbums}
          selectedKey={selectedAlbum.key}
          getKey={railAlbumKey}
          getLabel={railAlbumLabel}
          query={railSearchQuery}
          playingKeys={currentAlbumKeys}
          onSelect={handleSelectRailAlbum}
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
            currentSongPath={currentSong?.path ?? null}
            likedPaths={likedPaths}
            hiddenPaths={hiddenPaths}
            onArtistClick={handleOpenArtistByKey}
            onBack={() => setSelectedAlbumKey(null)}
            onRefresh={() =>
              void refreshSongPaths(
                selectedAlbum.songs.map((song) => song.path),
                { zh: `专辑「${selectedAlbum.name}」`, en: `Album ${selectedAlbum.name}` }
              )
            }
            isRefreshing={isRefreshing}
            onToggleLike={toggleLike}
            onToggleHidden={toggleHidden}
            onBatchLike={batchToggleLike}
            onBatchHide={batchToggleHidden}
            source="album"
            sourceKey={selectedAlbum.key}
            emptyTitle="专辑暂无歌曲"
            onSearchQueryChange={setRailSearchQuery}
            onLocateCurrentClick={handleLocateAlbumCurrent}
            locateRequest={locateRequest}
            onLocateHandled={handleLocateHandled}
          />
        </div>
      </div>
    )
  }

  if (selectedArtist) {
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
            onSelect={handleSelectRailArtist}
            renderCover={renderArtistRailCover}
            ariaLabel="歌手二级菜单"
            switchLabel="歌手"
          />
          <div className="view-enter flex-1 min-w-0 h-full">
            <EntityDetail
              key={`artist:${selectedArtist.key}`}
              eyebrow="歌手"
              title={selectedArtist.name}
              coverSong={selectedArtist.coverSong}
              fallbackIcon={ARTIST_FALLBACK_ICON}
              artistName={selectedArtist.name}
              customCoverSongPath={selectedArtistCoverSongPath}
              onAvatarContextMenu={(e) => openArtistMenu(selectedArtist, e)}
              round
              songs={selectedArtist.songs}
              stats={[
                { label: 'count', value: `${selectedArtist.songs.length} 首` },
                {
                  label: 'albums',
                  value: `${selectedArtist.albumCount} 张专辑`,
                  onClick: () => handleOpenArtistAlbums(selectedArtist),
                  ariaLabel: `查看歌手 ${selectedArtist.name} 的 ${selectedArtist.albumCount} 张专辑`,
                  title: `在专辑页查看 ${selectedArtist.name} 的专辑`,
                },
                { label: 'duration', value: `共 ${formatDuration(selectedArtist.totalDuration)}` },
              ]}
              currentSongPath={currentSong?.path ?? null}
              likedPaths={likedPaths}
              hiddenPaths={hiddenPaths}
              onBack={() => setSelectedArtistKey(null)}
              onRefresh={() =>
                void refreshSongPaths(
                  selectedArtist.songs.map((song) => song.path),
                  { zh: `歌手「${selectedArtist.name}」`, en: `Artist ${selectedArtist.name}` }
                )
              }
              isRefreshing={isRefreshing}
              onToggleLike={toggleLike}
              onToggleHidden={toggleHidden}
              onBatchLike={batchToggleLike}
              onBatchHide={batchToggleHidden}
              source="artist"
              sourceKey={selectedArtist.key}
              emptyTitle="该歌手暂无歌曲"
              onSearchQueryChange={setRailSearchQuery}
              onLocateCurrentClick={handleLocateArtistCurrent}
              locateRequest={locateRequest}
              onLocateHandled={handleLocateHandled}
            />
          </div>
        </div>
        {artistContextMenuNode}
      </>
    )
  }

  const isArtists = mode === 'artists'

  return (
    <>
      <div className="h-full flex flex-col select-none">
        <ViewHeader
          title={isArtists ? '歌手' : '专辑'}
          count={isArtists ? sortedArtists.length : sortedAlbums.length}
          countUnit={isArtists ? '位' : '张'}
          searchValue={isArtists ? artistSearchInput : albumSearchInput}
          onSearchChange={isArtists ? setArtistSearchInput : setAlbumSearchInput}
          onRefresh={handleRefreshList}
          isLoading={isLoading || isRefreshing}
          searchPlaceholder={isArtists ? '搜索歌手...' : '搜索专辑、歌手...'}
          searchAriaLabel={isArtists ? '搜索歌手' : '搜索专辑或歌手'}
          onLocateCurrent={handleLocateCurrent}
          locateTooltip={isArtists ? '定位到正在播放的歌手' : '定位到正在播放的专辑'}
          actions={
            <div className="flex items-center gap-2">
              <SegmentedControl
                options={MODE_OPTIONS}
                value={mode}
                onChange={handleModeChange}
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
          <div className="px-6 pt-2 pb-1 flex items-center flex-shrink-0">
            <span
              className="inline-flex items-center gap-0.5 h-[26px] pl-2.5 pr-1 rounded-full text-[11px] font-medium leading-none"
              style={{ backgroundColor: 'var(--primary-container)', color: primaryColor }}
            >
              <span>歌手：{albumFilterArtist.name}</span>
              <button
                type="button"
                onClick={() => setArtistAlbumFilterKey(null)}
                aria-label="清除歌手筛选"
                title="清除歌手筛选"
                className="m3-state w-5 h-5 rounded-full inline-flex items-center justify-center hover:bg-black/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
              >
                <X size={11} />
              </button>
            </span>
          </div>
        )}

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
              renderItem={(artist, _index, preload) => (
                <CoverCard
                  locateKey={artist.key}
                  isLocateTarget={locatedKey === artist.key}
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
                  onOpen={() => handleOpenArtist(artist)}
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
            renderItem={(album, _index, preload) => (
              <CoverCard
                locateKey={album.key}
                isLocateTarget={locatedKey === album.key}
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
                onOpen={() => handleOpenAlbum(album)}
              />
            )}
          />
        )}
      </div>
      {artistContextMenuNode}
      {albumContextMenuNode}
    </>
  )
}
