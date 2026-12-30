import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { VirtualCoverGridHandle } from '../components/VirtualCoverGrid'
import { LOCATE_CURRENT_EVENT } from './index'
import { APP_CONFIG } from '../config'
import { useEntityNavStore } from '../stores/entityNavStore'
import { songBelongsToArtist } from '../utils/artists'
import type { useAlbumsBrowse } from './useAlbumsBrowse'

/**
 * 专辑 / 歌手网格的定位编排：当前播放卡片滚动命中 + 脉冲高亮、跨实体跳转后的定位请求、
 * 网格视图 / 详情页各自的「正在播放」定位入口。事件订阅只在未打开详情时生效。
 */
export function useAlbumsLocate(browse: ReturnType<typeof useAlbumsBrowse>) {
  const {
    currentSong,
    mode,
    sortedArtists,
    sortedAlbums,
    currentArtistKeys,
    currentAlbumKey,
    selectedAlbum,
    selectedArtist,
    railAlbums,
    railArtists,
    setLocateRequest,
    requestLocateCurrentSong,
    selectedAlbumKey,
    selectedArtistKey,
    setSelectedAlbumKey,
    setSelectedArtistKey,
  } = browse

  const gridRef = useRef<VirtualCoverGridHandle>(null)
  const [locatedKey, setLocatedKey] = useState<string | null>(null)
  // 递增序号让连续点击同一张专辑 / 歌手卡片也能重启高亮动画
  const [locatePulseSeq, setLocatePulseSeq] = useState(0)
  const locateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
    }
  }, [])

  const handleLocateHandled = useCallback(
    (seq: number) => {
      setLocateRequest((prev) => (prev?.seq === seq ? null : prev))
    },
    [setLocateRequest]
  )

  /** 网格视图中滚动到当前播放歌曲对应的歌手 / 专辑卡片并短暂高亮 */
  const scrollToGridEntity = useCallback((key: string) => {
    const found = gridRef.current?.scrollToKey(key, { align: 'center', behavior: 'smooth' })
    if (!found) return false
    setLocatedKey(key)
    setLocatePulseSeq((seq) => seq + 1)
    if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
    locateTimerRef.current = setTimeout(() => setLocatedKey(null), APP_CONFIG.ui.locateHighlightMs)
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

  /** 详情页左键「正在播放」：若当前歌曲属于二级菜单里的另一实体，先切过去再框住当前歌曲 */
  const handleLocateAlbumCurrent = useCallback(() => {
    if (!currentSong) {
      toast('当前没有正在播放的歌曲')
      return
    }
    const containsCurrent = (album: (typeof railAlbums)[number]) =>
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
      useEntityNavStore.getState().setBrowseDetailOrigin('albums', null)
      setSelectedArtistKey(null)
      setSelectedAlbumKey(target.key)
    }
    requestLocateCurrentSong(currentSong.path)
  }, [
    currentSong,
    selectedAlbum,
    railAlbums,
    requestLocateCurrentSong,
    setSelectedAlbumKey,
    setSelectedArtistKey,
  ])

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
      useEntityNavStore.getState().setBrowseDetailOrigin('artists', null)
      setSelectedAlbumKey(null)
      setSelectedArtistKey(target.key)
    }
    requestLocateCurrentSong(currentSong.path)
  }, [
    currentSong,
    selectedArtist,
    railArtists,
    requestLocateCurrentSong,
    setSelectedAlbumKey,
    setSelectedArtistKey,
  ])

  /** 再次点击当前侧栏项：清除定位脉冲并立即把网格滚回顶部（不走平滑动画） */
  const handleResetToTop = useCallback(() => {
    if (locateTimerRef.current) {
      clearTimeout(locateTimerRef.current)
      locateTimerRef.current = null
    }
    setLocatedKey(null)
    gridRef.current?.scrollToIndex(0, { align: 'start', behavior: 'auto' })
  }, [])

  // Agent 的 locate 命令：网格视图自行定位；进入专辑 / 歌手详情后由详情页的同名 hook 接管
  useEffect(() => {
    if (selectedAlbumKey || selectedArtistKey) return
    const onLocate = () => handleLocateCurrent()
    window.addEventListener(LOCATE_CURRENT_EVENT, onLocate)
    return () => window.removeEventListener(LOCATE_CURRENT_EVENT, onLocate)
  }, [selectedAlbumKey, selectedArtistKey, handleLocateCurrent])

  return {
    gridRef,
    locatedKey,
    locatePulseSeq,
    handleLocateHandled,
    scrollToGridEntity,
    handleLocateCurrent,
    handleLocateAlbumCurrent,
    handleLocateArtistCurrent,
    handleResetToTop,
  }
}
