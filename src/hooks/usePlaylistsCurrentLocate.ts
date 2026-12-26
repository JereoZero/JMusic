import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { toast } from 'sonner'
import api from '../api'
import { usePlayQueueStore } from '../stores/playQueueStore'
import type { VirtualCoverGridHandle } from '../components/VirtualCoverGrid'
import { handleError } from '../utils/errorHandler'
import { LOCATE_CURRENT_EVENT } from './index'
import { APP_CONFIG } from '../config'
import type { PlaylistSummary, Song } from '../types'

interface UsePlaylistsCurrentLocateOptions {
  /** 当前正在播放的歌曲（未播放时为 null） */
  currentSong: Song | null
  /** 当前搜索过滤后的歌单列表（列表视图定位用） */
  filteredPlaylists: PlaylistSummary[]
  /** 完整歌单列表（详情视图定位用） */
  playlists: PlaylistSummary[]
  /** 当前打开的歌单详情 id；详情模式下由详情页接管定位 */
  selectedPlaylistId: string | null
  /** 网格 ref：定位时滚动到目标歌单卡片 */
  gridRef: RefObject<VirtualCoverGridHandle | null>
  /** 详情定位时切换到目标歌单详情 */
  onOpenPlaylist: (id: string) => void
}

/**
 * 歌单视图的「正在播放」定位逻辑：
 * - 查询当前歌曲所在的全部歌单（含队列来源歌单），在二级菜单标记可播放歌单；
 * - 列表视图点击「正在播放」时滚动到目标歌单卡片并短暂高亮；
 * - 详情视图点击「正在播放」时切换到包含当前歌曲的歌单，并把定位请求下发给详情页框住歌曲。
 *
 * 定位请求（locateRequest）是发给详情页的一次性信号：详情页消费后通过
 * `onLocateHandled` 回执清除，避免重复定位。
 */
export function usePlaylistsCurrentLocate({
  currentSong,
  filteredPlaylists,
  playlists,
  selectedPlaylistId,
  gridRef,
  onOpenPlaylist,
}: UsePlaylistsCurrentLocateOptions) {
  const [locatedPlaylistId, setLocatedPlaylistId] = useState<string | null>(null)
  // 递增序号让连续点击同一歌单卡片也能重启高亮动画
  const [locatePulseSeq, setLocatePulseSeq] = useState(0)
  const [locateRequest, setLocateRequest] = useState<{ seq: number; path: string } | null>(null)
  const locateRequestSeqRef = useRef(0)
  const [playingPlaylistIds, setPlayingPlaylistIds] = useState<string[]>([])
  const locateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const queueSource = usePlayQueueStore((s) => s.queueSource)
  const queueSourceKey = usePlayQueueStore((s) => s.queueSourceKey)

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

  const clearLocateRequest = useCallback(() => setLocateRequest(null), [])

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
      setLocatePulseSeq((seq) => seq + 1)
      if (locateTimerRef.current) clearTimeout(locateTimerRef.current)
      locateTimerRef.current = setTimeout(
        () => setLocatedPlaylistId(null),
        APP_CONFIG.ui.locateHighlightMs
      )
      gridRef.current?.scrollToKey(target.id, { align: 'center', behavior: 'smooth' })
    } catch (error) {
      handleError(error, '定位正在播放歌单')
    }
  }, [currentSong, filteredPlaylists, gridRef])

  // Agent 的 locate 命令：歌单列表定位到包含当前歌曲的歌单；进入详情后由详情页 hook 接管
  useEffect(() => {
    if (selectedPlaylistId) return
    const onLocate = () => void locateCurrentPlaylist()
    window.addEventListener(LOCATE_CURRENT_EVENT, onLocate)
    return () => window.removeEventListener(LOCATE_CURRENT_EVENT, onLocate)
  }, [selectedPlaylistId, locateCurrentPlaylist])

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
      onOpenPlaylist(target.id)
      requestLocateCurrentSong(currentSong.path)
    } catch (error) {
      handleError(error, '定位正在播放歌单')
    }
  }, [currentSong, selectedPlaylistId, playlists, onOpenPlaylist, requestLocateCurrentSong])

  return {
    locatedPlaylistId,
    locatePulseSeq,
    locateRequest,
    requestLocateCurrentSong,
    handleLocateHandled,
    clearLocateRequest,
    playingPlaylistKeys,
    locateCurrentPlaylist,
    handleLocatePlaylistCurrent,
  }
}
