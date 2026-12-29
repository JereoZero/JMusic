import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * 临时停用：Pro 构建的 `@agent-bridge` 当前解析到空占位实现，本文件不会挂载；
 * 恢复步骤见 `src/config/agentFeature.ts`。
 */
import { acquireAgentControlListener, notifyAgentControlUiReady } from '../agent/agentController'
import { registerAgentUiHandlers, type AgentViewTarget } from '../agent/agentUiBridge'
import { CLOSE_LYRICS_EVENT, LOCATE_CURRENT_EVENT } from './index'
import { useEntityNavStore } from '../stores/entityNavStore'
import { useLibraryStore } from '../stores/libraryStore'
import { useMiniLyricsStore } from '../stores/miniLyricsStore'
import { useMiniQueueStore } from '../stores/miniQueueStore'
import { openMiniQueuePanel, suspendMiniPanels } from '../stores/miniPanels'
import { useUiStore } from '../stores/uiStore'
import type { ViewType } from '../types'
import {
  getImmersiveLyricsStyleByNumber,
  writeImmersiveLyricsStyle,
  type ImmersiveLyricsStyle,
  type ImmersiveLyricsStyleNumber,
} from '../utils/lyricsStyle'

export interface AgentLyricsStyleRequest {
  style: ImmersiveLyricsStyle
  seq: number
}

interface AgentBridgeOptions {
  currentViewRef: { current: ViewType }
  showLyrics: boolean
  showLyricsRef: { current: boolean }
  setShowLyrics: (value: boolean | ((prev: boolean) => boolean)) => void
  handleViewChange: (view: ViewType) => void
  miniModeRef: { current: boolean }
  handleToggleMini: () => void
  exitMini: () => void
}

/**
 * 本机 Agent 白名单控制与当前界面外壳之间的桥接：
 * 负责注册界面动作、向 CLI 暴露界面状态、监听控制事件，并返回歌词样式请求给 LyricsView。
 */
export function useAgentBridge({
  currentViewRef,
  showLyrics,
  showLyricsRef,
  setShowLyrics,
  handleViewChange,
  miniModeRef,
  handleToggleMini,
  exitMini,
}: AgentBridgeOptions): { agentLyricsRequest: AgentLyricsStyleRequest | null } {
  const [agentLyricsRequest, setAgentLyricsRequest] = useState<AgentLyricsStyleRequest | null>(null)
  const agentLyricsSeqRef = useRef(0)

  // 歌词页关闭后清掉一次性的样式请求，避免下次手动打开歌词界面时误触发沉浸样式
  useEffect(() => {
    if (!showLyrics && agentLyricsRequest !== null) {
      setAgentLyricsRequest(null)
    }
  }, [showLyrics, agentLyricsRequest])

  const handleAgentOpenLyrics = useCallback(() => {
    // mini 模式下的「打开歌词」作用于专辑底部的 mini 歌词，不再退出 mini
    if (miniModeRef.current) {
      useMiniLyricsStore.getState().setOpen(true)
      useMiniQueueStore.getState().setOpen(false)
      return
    }
    setAgentLyricsRequest(null)
    setShowLyrics(true)
  }, [miniModeRef, setShowLyrics])

  const handleAgentCloseLyrics = useCallback(() => {
    if (miniModeRef.current) useMiniLyricsStore.getState().setOpen(false)
    if (!showLyricsRef.current) return
    window.dispatchEvent(new Event(CLOSE_LYRICS_EVENT))
  }, [miniModeRef, showLyricsRef])

  const handleAgentOpenMiniLyrics = useCallback(() => {
    useMiniLyricsStore.getState().setOpen(true)
    useMiniQueueStore.getState().setOpen(false)
  }, [])

  const handleAgentCloseMiniLyrics = useCallback(() => {
    useMiniLyricsStore.getState().setOpen(false)
  }, [])

  const handleAgentOpenMiniQueue = useCallback(() => {
    openMiniQueuePanel()
  }, [])

  const handleAgentCloseMiniQueue = useCallback(() => {
    useMiniQueueStore.getState().setOpen(false)
  }, [])

  const handleAgentSetLyricsStyle = useCallback(
    (styleNumber: ImmersiveLyricsStyleNumber) => {
      const style = getImmersiveLyricsStyleByNumber(styleNumber)
      suspendMiniPanels()
      if (miniModeRef.current) exitMini()
      writeImmersiveLyricsStyle(style)
      agentLyricsSeqRef.current += 1
      setAgentLyricsRequest({ style, seq: agentLyricsSeqRef.current })
      setShowLyrics(true)
    },
    [exitMini, miniModeRef, setShowLyrics]
  )

  const handleAgentEnterMini = useCallback(() => {
    if (miniModeRef.current) return
    // 复用 Logo 点击的完整进入流程：收起歌词与队列面板、恢复 mini 面板记忆并预热 chunk
    handleToggleMini()
  }, [handleToggleMini, miniModeRef])

  const handleAgentExitMini = useCallback(() => {
    suspendMiniPanels()
    exitMini()
  }, [exitMini])

  const handleAgentOpenView = useCallback(
    (view: AgentViewTarget) => {
      if (view === 'albums' || view === 'artists') {
        // 走跨视图实体导航：App 切到专辑视图，AlbumsView 消费后切浏览方式并关闭详情
        useEntityNavStore.getState().navigate({ type: 'browse', mode: view })
        return
      }
      handleViewChange(view)
    },
    [handleViewChange]
  )

  const handleAgentOpenArtist = useCallback((artistKey: string) => {
    useEntityNavStore.getState().navigate({ type: 'artist', key: artistKey })
  }, [])

  const handleAgentOpenAlbum = useCallback((albumKey: string) => {
    useEntityNavStore.getState().navigate({ type: 'album', key: albumKey })
  }, [])

  const handleAgentOpenPlaylist = useCallback((playlistId: string) => {
    useEntityNavStore.getState().navigate({ type: 'playlist', id: playlistId })
  }, [])

  const handleAgentSetSidebarCollapsed = useCallback((collapsed: boolean) => {
    useUiStore.getState().setSidebarCollapsed(collapsed)
  }, [])

  const handleAgentSetQueuePanelOpen = useCallback(
    (open: boolean) => {
      if (open && miniModeRef.current) {
        // mini 没有底栏：先退出 mini 再打开播放队列面板；只收起面板，不覆盖记忆
        suspendMiniPanels()
        exitMini()
      }
      useUiStore.getState().setQueuePanelOpen(open)
    },
    [exitMini, miniModeRef]
  )

  const handleAgentLocateCurrent = useCallback(() => {
    window.dispatchEvent(new Event(LOCATE_CURRENT_EVENT))
  }, [])

  useEffect(() => {
    const releaseListener = acquireAgentControlListener()
    const unregisterUi = registerAgentUiHandlers({
      openLyrics: handleAgentOpenLyrics,
      closeLyrics: handleAgentCloseLyrics,
      setLyricsStyle: handleAgentSetLyricsStyle,
      openMiniLyrics: handleAgentOpenMiniLyrics,
      closeMiniLyrics: handleAgentCloseMiniLyrics,
      openMiniQueue: handleAgentOpenMiniQueue,
      closeMiniQueue: handleAgentCloseMiniQueue,
      enterMini: handleAgentEnterMini,
      exitMini: handleAgentExitMini,
      openView: handleAgentOpenView,
      openArtist: handleAgentOpenArtist,
      openAlbum: handleAgentOpenAlbum,
      openPlaylist: handleAgentOpenPlaylist,
      setSidebarCollapsed: handleAgentSetSidebarCollapsed,
      setQueuePanelOpen: handleAgentSetQueuePanelOpen,
      locateCurrent: handleAgentLocateCurrent,
      getUiState: () => ({
        lyricsOpen: showLyricsRef.current,
        mini: miniModeRef.current,
        miniLyricsOpen: useMiniLyricsStore.getState().open,
        miniQueueOpen: useMiniQueueStore.getState().open,
        currentView: currentViewRef.current,
        sidebarCollapsed: useUiStore.getState().sidebarCollapsed,
        queuePanelOpen: useUiStore.getState().queuePanelOpen,
      }),
    })
    return () => {
      unregisterUi()
      releaseListener()
    }
  }, [
    currentViewRef,
    exitMini,
    handleAgentCloseLyrics,
    handleAgentCloseMiniLyrics,
    handleAgentCloseMiniQueue,
    handleAgentEnterMini,
    handleAgentExitMini,
    handleAgentLocateCurrent,
    handleAgentOpenAlbum,
    handleAgentOpenArtist,
    handleAgentOpenLyrics,
    handleAgentOpenMiniLyrics,
    handleAgentOpenMiniQueue,
    handleAgentOpenPlaylist,
    handleAgentOpenView,
    handleAgentSetLyricsStyle,
    handleAgentSetQueuePanelOpen,
    handleAgentSetSidebarCollapsed,
    miniModeRef,
    showLyricsRef,
  ])

  // 曲库首屏加载完成后通知本机控制服务「界面可接收命令」，CLI 冷启动会等待这个信号
  const libraryLoading = useLibraryStore((s) => s.isLoading)
  useEffect(() => {
    if (libraryLoading) return
    void notifyAgentControlUiReady()
  }, [libraryLoading])

  return { agentLyricsRequest }
}
