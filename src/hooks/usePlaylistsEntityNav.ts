import { useCallback, useEffect, useState } from 'react'
import { useEntityNavStore } from '../stores/entityNavStore'
import { usePlayerStore } from '../stores/playerStore'
import { useEscapeLayer } from './useEscapeLayer'
import { NAV_BACK_EVENT } from '../utils/navigationEvents'
import type { PlaylistSummary } from '../types'

interface UsePlaylistsEntityNavOptions {
  /** 完整歌单列表：从列表中解析当前打开的歌单实体 */
  playlists: PlaylistSummary[]
  /** 歌单列表是否仍在加载；加载期间不因歌单缺失而自动退回列表 */
  isLoading: boolean
  /** 打开 / 关闭详情前清除待处理的定位请求 */
  onClearLocateRequest: () => void
  /** 外部跳转要求框住当前歌曲时，向定位 hook 下发定位请求 */
  onRequestLocateCurrentSong: (path: string) => void
}

/**
 * 歌单详情的实体导航状态与跳转回调：
 * - 打开 / 切换 / 关闭歌单详情；
 * - 消费跨视图实体导航 store 中的歌单跳转请求（全局搜索 / 外部跳转 / 右键「正在播放」）；
 * - 歌单被删除后自动退回列表；Esc 分层栈与返回键（Alt+← / 鼠标侧键）关闭详情。
 */
export function usePlaylistsEntityNav({
  playlists,
  isLoading,
  onClearLocateRequest,
  onRequestLocateCurrentSong,
}: UsePlaylistsEntityNavOptions) {
  const entityNavRequest = useEntityNavStore((s) => s.request)
  const consumeEntityNav = useEntityNavStore((s) => s.consume)
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null)

  const openPlaylist = useCallback(
    (playlist: PlaylistSummary) => {
      onClearLocateRequest()
      setSelectedPlaylistId(playlist.id)
    },
    [onClearLocateRequest]
  )

  const openPlaylistById = useCallback(
    (id: string) => {
      onClearLocateRequest()
      setSelectedPlaylistId(id)
    },
    [onClearLocateRequest]
  )

  const closeDetail = useCallback(() => {
    onClearLocateRequest()
    setSelectedPlaylistId(null)
  }, [onClearLocateRequest])

  // 全局搜索 / 外部跳转 / 右键「正在播放」：打开目标歌单详情，必要时定位当前歌曲
  useEffect(() => {
    if (entityNavRequest?.type !== 'playlist') return
    setSelectedPlaylistId(entityNavRequest.id)
    if (entityNavRequest.locateCurrent) {
      const playing = usePlayerStore.getState().currentSong
      if (playing) onRequestLocateCurrentSong(playing.path)
    }
    consumeEntityNav()
  }, [entityNavRequest, consumeEntityNav, onRequestLocateCurrentSong])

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
  useEscapeLayer(Boolean(selectedPlaylist), closeDetail)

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

  return {
    selectedPlaylistId,
    selectedPlaylist,
    openPlaylist,
    openPlaylistById,
    closeDetail,
  }
}
