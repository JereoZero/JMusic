import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useEntityNavStore } from '../../stores/entityNavStore'
import { useViewNavigation } from '../useViewNavigation'
import { CLOSE_LYRICS_EVENT, LOCATE_CURRENT_EVENT } from '..'
import { NAV_BACK_EVENT, NAV_FORWARD_EVENT } from '../../utils/navigationEvents'

function setup() {
  const cancelToNormal = vi.fn()
  const { result } = renderHook(() => useViewNavigation({ cancelToNormal }))
  return { result, cancelToNormal }
}

function hasDispatchedEvent(spy: { mock: { calls: unknown[][] } }, type: string): boolean {
  return spy.mock.calls.some(([event]) => event instanceof Event && event.type === type)
}

describe('useViewNavigation', () => {
  beforeEach(() => {
    useEntityNavStore.setState({ request: null })
  })

  it('初始状态为 liked 视图、歌词关闭', () => {
    const { result } = setup()
    expect(result.current.currentView).toBe('liked')
    expect(result.current.activeView).toBe('liked')
    expect(result.current.showLyrics).toBe(false)
  })

  it('侧栏即时选中态 activeView 跟随视图切换、历史导航与设置往返', async () => {
    const { result } = setup()

    act(() => result.current.handleViewChange('albums'))
    expect(result.current.activeView).toBe('albums')
    await waitFor(() => expect(result.current.currentView).toBe('albums'))

    act(() => result.current.handleToggleSettings())
    expect(result.current.activeView).toBe('settings')
    await waitFor(() => expect(result.current.currentView).toBe('settings'))

    act(() => result.current.handleToggleSettings())
    expect(result.current.activeView).toBe('albums')
    await waitFor(() => expect(result.current.currentView).toBe('albums'))

    act(() => result.current.navigateViewHistory(-1))
    expect(result.current.activeView).toBe('liked')
    await waitFor(() => expect(result.current.currentView).toBe('liked'))
  })

  it('handleViewChange 退出 mini、压历史并切入目标视图（向下点方向 right）', async () => {
    const { result, cancelToNormal } = setup()

    act(() => result.current.handleViewChange('albums'))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))

    expect(cancelToNormal).toHaveBeenCalled()
    expect(result.current.viewEnterDir).toBe('right')
  })

  it('重复点击已激活的「我喜欢」派发回顶事件', async () => {
    const { result } = setup()
    const spy = vi.spyOn(window, 'dispatchEvent')

    act(() => result.current.handleViewChange('liked'))
    await waitFor(() => expect(result.current.currentView).toBe('liked'))

    expect(spy).toHaveBeenCalledWith(new Event('jlocal:reset-song-list-scroll'))
  })

  it('navigateViewHistory 按历史栈返回 / 前进', async () => {
    const { result } = setup()

    act(() => result.current.handleViewChange('albums'))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))

    act(() => result.current.navigateViewHistory(-1))
    await waitFor(() => expect(result.current.currentView).toBe('liked'))

    act(() => result.current.navigateViewHistory(1))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
  })

  it('handleToggleSettings 在设置与上一视图间往返，返回方向为 left', async () => {
    const { result } = setup()

    act(() => result.current.handleToggleSettings())
    await waitFor(() => expect(result.current.currentView).toBe('settings'))

    act(() => result.current.handleToggleSettings())
    await waitFor(() => expect(result.current.currentView).toBe('liked'))

    expect(result.current.viewEnterDir).toBe('left')
  })

  it('消费实体导航的视图跳转请求并清空请求', async () => {
    const { result } = setup()

    act(() => useEntityNavStore.getState().navigate({ type: 'view', view: 'local' }))

    await waitFor(() => expect(result.current.currentView).toBe('local'))
    expect(useEntityNavStore.getState().request).toBeNull()
  })

  it('handleToggleLyrics 切换歌词开合状态', () => {
    const { result } = setup()

    act(() => result.current.handleToggleLyrics())
    expect(result.current.showLyrics).toBe(true)

    act(() => result.current.handleToggleLyrics())
    expect(result.current.showLyrics).toBe(false)
  })

  it('pending 期间快速连点按最新意图切换（先同步更新 showLyricsRef）', () => {
    const { result } = setup()

    act(() => {
      // 同一 act 内 state 尚未提交，模拟 transition pending 期间连续点击
      result.current.handleToggleLyrics()
      expect(result.current.showLyricsRef.current).toBe(true)
      result.current.handleToggleLyrics()
      expect(result.current.showLyricsRef.current).toBe(false)
      result.current.handleToggleLyrics()
      expect(result.current.showLyricsRef.current).toBe(true)
    })
    expect(result.current.showLyrics).toBe(true)

    act(() => {
      result.current.handleLyricsClosed()
      expect(result.current.showLyricsRef.current).toBe(false)
    })
    expect(result.current.showLyrics).toBe(false)
  })

  it('setShowLyrics 同步维护 showLyricsRef，不依赖已提交 state', () => {
    const { result } = setup()
    act(() => {
      result.current.setShowLyrics(true)
      expect(result.current.showLyricsRef.current).toBe(true)
      result.current.setShowLyrics((v) => !v)
      expect(result.current.showLyricsRef.current).toBe(false)
    })
    expect(result.current.showLyrics).toBe(false)
  })

  it('返回历史后再次切换视图会截断原前进分支', async () => {
    const { result } = setup()

    act(() => result.current.handleViewChange('albums'))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    act(() => result.current.handleViewChange('local'))
    await waitFor(() => expect(result.current.currentView).toBe('local'))

    act(() => result.current.navigateViewHistory(-1))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))

    act(() => result.current.handleViewChange('playlists'))
    await waitFor(() => expect(result.current.currentView).toBe('playlists'))

    // 原 forward 分支中的 local 已被截断，前进无目标保持当前视图
    act(() => result.current.navigateViewHistory(1))
    await waitFor(() => expect(result.current.currentView).toBe('playlists'))

    // 返回上一项应是 albums，而不是被截断的 local
    act(() => result.current.navigateViewHistory(-1))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
  })

  it('视图历史最多保留最近 60 条', async () => {
    const { result } = setup()

    act(() => {
      for (let i = 1; i <= 65; i++) {
        result.current.handleViewChange(i % 2 === 1 ? 'local' : 'albums')
      }
    })
    await waitFor(() => expect(result.current.currentView).toBe('local'))

    // 65 次 push 后保留的是第 6~65 次及之前初始项里的最近 60 项，最早一项是第 6 次 push 的 albums
    act(() => {
      for (let i = 0; i < 59; i++) {
        result.current.navigateViewHistory(-1)
      }
    })
    await waitFor(() => expect(result.current.currentView).toBe('albums'))

    act(() => result.current.navigateViewHistory(-1))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
  })

  it('重复点击「本地」也派发回顶事件', async () => {
    const { result } = setup()
    act(() => result.current.handleViewChange('local'))
    await waitFor(() => expect(result.current.currentView).toBe('local'))

    const spy = vi.spyOn(window, 'dispatchEvent')
    act(() => result.current.handleViewChange('local'))
    await waitFor(() => expect(result.current.currentView).toBe('local'))

    expect(spy).toHaveBeenCalledWith(new Event('jlocal:reset-song-list-scroll'))
  })

  it('设置页从非默认视图进入后能返回原来的上一视图', async () => {
    const { result } = setup()

    act(() => result.current.handleViewChange('local'))
    await waitFor(() => expect(result.current.currentView).toBe('local'))
    act(() => result.current.handleViewChange('albums'))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))

    act(() => result.current.handleToggleSettings())
    await waitFor(() => expect(result.current.currentView).toBe('settings'))
    act(() => result.current.handleToggleSettings())
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    expect(result.current.viewEnterDir).toBe('left')
  })

  it('当前视图详情页消费返回/前进请求时，不切换顶层视图', async () => {
    const { result } = setup()
    act(() => result.current.handleViewChange('albums'))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))

    const consumeBack = (event: Event) => event.preventDefault()
    window.addEventListener(NAV_BACK_EVENT, consumeBack)
    try {
      act(() => result.current.navigateViewHistory(-1))
      expect(result.current.currentView).toBe('albums')
    } finally {
      window.removeEventListener(NAV_BACK_EVENT, consumeBack)
    }

    act(() => result.current.navigateViewHistory(-1))
    await waitFor(() => expect(result.current.currentView).toBe('liked'))

    const consumeForward = (event: Event) => event.preventDefault()
    window.addEventListener(NAV_FORWARD_EVENT, consumeForward)
    try {
      act(() => result.current.navigateViewHistory(1))
      expect(result.current.currentView).toBe('liked')
    } finally {
      window.removeEventListener(NAV_FORWARD_EVENT, consumeForward)
    }

    act(() => result.current.navigateViewHistory(1))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
  })

  it('歌词打开时返回先派发关闭歌词事件，不直接切视图', () => {
    const { result } = setup()
    act(() => result.current.handleToggleLyrics())
    expect(result.current.showLyrics).toBe(true)

    const spy = vi.spyOn(window, 'dispatchEvent')
    act(() => result.current.navigateViewHistory(-1))

    expect(hasDispatchedEvent(spy, CLOSE_LYRICS_EVENT)).toBe(true)
    expect(result.current.showLyrics).toBe(true)
    expect(result.current.currentView).toBe('liked')
  })

  it('侧栏空白点击仅在歌词打开时派发关闭歌词事件', () => {
    const { result } = setup()
    const spy = vi.spyOn(window, 'dispatchEvent')

    act(() => result.current.handleSidebarBlankClick())
    expect(hasDispatchedEvent(spy, CLOSE_LYRICS_EVENT)).toBe(false)

    act(() => result.current.handleToggleLyrics())
    act(() => result.current.handleSidebarBlankClick())
    expect(hasDispatchedEvent(spy, CLOSE_LYRICS_EVENT)).toBe(true)
  })

  it('实体导航到视图并定位时，切到目标视图后派发定位事件并清空请求', async () => {
    const { result } = setup()
    const spy = vi.spyOn(window, 'dispatchEvent')

    act(() => {
      useEntityNavStore.getState().navigate({ type: 'view', view: 'local', locateCurrent: true })
    })

    await waitFor(() => expect(result.current.currentView).toBe('local'))
    await waitFor(() => expect(hasDispatchedEvent(spy, LOCATE_CURRENT_EVENT)).toBe(true))
    expect(useEntityNavStore.getState().request).toBeNull()
  })

  it('实体导航到歌单时切到歌单视图，并保留请求交由歌单视图消费', async () => {
    const { result } = setup()
    const request = { type: 'playlist' as const, id: 'playlist-1' }

    act(() => {
      useEntityNavStore.getState().navigate(request)
    })

    await waitFor(() => expect(result.current.currentView).toBe('playlists'))
    expect(useEntityNavStore.getState().request).toEqual(request)
  })
})
