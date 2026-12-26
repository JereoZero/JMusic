import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { getAgentUiHandlers } from '../../agent/agentUiBridge'
import { useMiniLyricsStore } from '../../stores/miniLyricsStore'
import { useMiniQueueStore } from '../../stores/miniQueueStore'
import type { ViewType } from '../../types'
import { useAgentBridge } from '../useAgentBridge'

vi.mock('../../agent/agentController', () => ({
  acquireAgentControlListener: vi.fn(() => () => {}),
  notifyAgentControlUiReady: vi.fn().mockResolvedValue(undefined),
}))

function setup() {
  const miniModeRef = { current: false }
  const showLyricsRef = { current: false }
  const setShowLyrics = vi.fn()
  const handleToggleMini = vi.fn()
  const exitMini = vi.fn()
  const currentViewRef = { current: 'local' as ViewType }
  const { unmount } = renderHook(() =>
    useAgentBridge({
      currentViewRef,
      showLyrics: false,
      showLyricsRef,
      setShowLyrics,
      handleViewChange: vi.fn(),
      miniModeRef,
      handleToggleMini,
      exitMini,
    })
  )
  return { miniModeRef, showLyricsRef, setShowLyrics, handleToggleMini, exitMini, unmount }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  useMiniLyricsStore.setState({ open: false })
  useMiniQueueStore.setState({ open: false })
})

describe('useAgentBridge - 原生 Mini 阶段三衔接', () => {
  it('注册真实界面处理器：进入/退出 Mini 复用现有回调与面板收起逻辑', () => {
    const { miniModeRef, handleToggleMini, exitMini, unmount } = setup()
    const handlers = getAgentUiHandlers()
    expect(handlers).not.toBeNull()

    act(() => handlers!.enterMini())
    expect(handleToggleMini).toHaveBeenCalledTimes(1)

    miniModeRef.current = true
    act(() => {
      useMiniLyricsStore.getState().setOpen(true)
      useMiniQueueStore.getState().setOpen(true)
    })
    expect(handlers!.getUiState()).toMatchObject({
      mini: true,
      miniLyricsOpen: true,
      miniQueueOpen: true,
    })

    act(() => handlers!.exitMini())
    expect(exitMini).toHaveBeenCalledTimes(1)
    expect(useMiniLyricsStore.getState().open).toBe(false)
    expect(useMiniQueueStore.getState().open).toBe(false)

    unmount()
    expect(getAgentUiHandlers()).toBeNull()
  })

  it('Mini 模式下歌词/播放列表互斥切换，歌词指令不会误开全屏歌词', () => {
    const { miniModeRef, setShowLyrics, unmount } = setup()
    miniModeRef.current = true
    const handlers = getAgentUiHandlers()!

    act(() => handlers.openMiniLyrics())
    expect(useMiniLyricsStore.getState().open).toBe(true)
    expect(useMiniQueueStore.getState().open).toBe(false)
    expect(setShowLyrics).not.toHaveBeenCalled()

    act(() => handlers.openMiniQueue())
    expect(useMiniQueueStore.getState().open).toBe(true)
    expect(useMiniLyricsStore.getState().open).toBe(false)

    act(() => handlers.openLyrics())
    expect(handlers.getUiState().miniLyricsOpen).toBe(true)
    expect(handlers.getUiState().miniQueueOpen).toBe(false)
    expect(setShowLyrics).not.toHaveBeenCalled()

    act(() => handlers.closeLyrics())
    expect(useMiniLyricsStore.getState().open).toBe(false)
    expect(setShowLyrics).not.toHaveBeenCalled()

    act(() => handlers.openMiniQueue())
    act(() => handlers.closeMiniQueue())
    expect(useMiniQueueStore.getState().open).toBe(false)

    unmount()
  })

  it('退出 Mini 后 full-screen 歌词指令恢复原有行为', () => {
    const { miniModeRef, setShowLyrics, unmount } = setup()
    miniModeRef.current = false
    const handlers = getAgentUiHandlers()!

    act(() => handlers.openLyrics())
    expect(setShowLyrics).toHaveBeenCalledWith(true)
    expect(useMiniLyricsStore.getState().open).toBe(false)

    unmount()
  })
})
