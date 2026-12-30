import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useEntityNavStore } from '../../stores/entityNavStore'
import { resetViewDetailOpen, setViewDetailOpen } from '../../app/viewDetailState'
import { useViewNavigation } from '../useViewNavigation'
import { CLOSE_LYRICS_EVENT, LOCATE_CURRENT_EVENT } from '..'
import {
  BROWSE_RESET_ROOT_EVENT,
  NAV_BACK_EVENT,
  NAV_FORWARD_EVENT,
  requestViewHistoryBack,
} from '../../utils/navigationEvents'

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
    useEntityNavStore.setState({
      request: null,
      browseDetailOrigin: { albums: null, artists: null },
    })
    resetViewDetailOpen()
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

  it('handleViewChange 退出 mini、压历史并切入目标视图（正常歌单 / 专辑从右到左推）', async () => {
    const { result, cancelToNormal } = setup()

    act(() => result.current.handleViewChange('albums'))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))

    expect(cancelToNormal).toHaveBeenCalled()
    expect(result.current.viewEnterDir).toBe('left')
  })

  it('左键点击所有上下方向视图（含设置）统一从上到下（up）', async () => {
    const { result } = setup()

    act(() => result.current.handleViewChange('local'))
    await waitFor(() => expect(result.current.currentView).toBe('local'))
    expect(result.current.viewEnterDir).toBe('up')

    act(() => result.current.handleViewChange('history'))
    await waitFor(() => expect(result.current.currentView).toBe('history'))
    expect(result.current.viewEnterDir).toBe('up')

    act(() => result.current.handleViewChange('hidden'))
    await waitFor(() => expect(result.current.currentView).toBe('hidden'))
    expect(result.current.viewEnterDir).toBe('up')

    act(() => result.current.handleViewChange('history'))
    await waitFor(() => expect(result.current.currentView).toBe('history'))
    expect(result.current.viewEnterDir).toBe('up')

    act(() => result.current.handleViewChange('settings'))
    await waitFor(() => expect(result.current.currentView).toBe('settings'))
    expect(result.current.viewEnterDir).toBe('up')

    // 正常歌单 / 专辑一级列表仍从右到左
    act(() => result.current.handleViewChange('albums'))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    expect(result.current.viewEnterDir).toBe('left')

    act(() => result.current.handleViewChange('playlists'))
    await waitFor(() => expect(result.current.currentView).toBe('playlists'))
    expect(result.current.viewEnterDir).toBe('left')
  })

  it('歌单 / 专辑有二级详情时切回从左到右（right），关闭二级后恢复从右到左（left）', async () => {
    const { result } = setup()

    act(() => result.current.handleViewChange('albums'))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    expect(result.current.viewEnterDir).toBe('left')

    // 切去歌单（歌单仍是一级）
    act(() => result.current.handleViewChange('playlists'))
    await waitFor(() => expect(result.current.currentView).toBe('playlists'))
    expect(result.current.viewEnterDir).toBe('left')

    // 之前打开过专辑二级详情：切回专辑时从左到右
    act(() => setViewDetailOpen('albums', true))
    act(() => result.current.handleViewChange('albums'))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    expect(result.current.viewEnterDir).toBe('right')

    // 关闭二级详情后再从歌单切回专辑：恢复从右到左
    act(() => setViewDetailOpen('albums', false))
    act(() => result.current.handleViewChange('playlists'))
    await waitFor(() => expect(result.current.currentView).toBe('playlists'))
    act(() => result.current.handleViewChange('albums'))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    expect(result.current.viewEnterDir).toBe('left')
  })

  it('历史返回走返回方向：上下视图从下到上（down），横向按二级状态左 / 右推', async () => {
    const { result } = setup()

    act(() => result.current.handleViewChange('albums'))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    expect(result.current.viewEnterDir).toBe('left')

    act(() => result.current.handleViewChange('playlists'))
    await waitFor(() => expect(result.current.currentView).toBe('playlists'))
    expect(result.current.viewEnterDir).toBe('left')

    // 历史返回专辑：有二级详情从左到右
    act(() => setViewDetailOpen('albums', true))
    act(() => result.current.navigateViewHistory(-1))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    expect(result.current.viewEnterDir).toBe('right')

    // 历史前进回歌单：进入普通一级列表从右到左
    act(() => result.current.navigateViewHistory(1))
    await waitFor(() => expect(result.current.currentView).toBe('playlists'))
    expect(result.current.viewEnterDir).toBe('left')

    // 历史返回到竖向视图：从下到上（down）
    act(() => result.current.handleViewChange('local'))
    await waitFor(() => expect(result.current.currentView).toBe('local'))
    expect(result.current.viewEnterDir).toBe('up')
    act(() => result.current.handleViewChange('albums'))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    expect(result.current.viewEnterDir).toBe('right')
    act(() => result.current.navigateViewHistory(-1))
    await waitFor(() => expect(result.current.currentView).toBe('local'))
    expect(result.current.viewEnterDir).toBe('down')
  })

  it('退出歌词统一：歌单 / 专辑始终从右到左（含二级），上下视图含设置从下到上（down）', async () => {
    const { result } = setup()

    act(() => result.current.handleViewChange('albums'))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    expect(result.current.viewEnterDir).toBe('left')
    act(() => setViewDetailOpen('albums', true))

    // 二级详情打开时退出歌词仍向左推
    act(() => result.current.handleToggleLyrics())
    const closeSpy = vi.spyOn(window, 'dispatchEvent')
    act(() => result.current.handleToggleLyrics())
    // 关闭先派发事件交给 LyricsView 播退场动画，事件触发 onClose 后再卸载
    expect(hasDispatchedEvent(closeSpy, CLOSE_LYRICS_EVENT)).toBe(true)
    expect(result.current.showLyrics).toBe(true)
    act(() => result.current.handleLyricsClosed())
    expect(result.current.showLyrics).toBe(false)
    expect(result.current.viewEnterDir).toBe('left')

    // 设置：点击进入从上到下（up），退出歌词回设置从下到上（down）
    act(() => result.current.handleViewChange('settings'))
    await waitFor(() => expect(result.current.currentView).toBe('settings'))
    expect(result.current.viewEnterDir).toBe('up')

    act(() => result.current.handleToggleLyrics())
    act(() => result.current.handleLyricsClosed())
    expect(result.current.showLyrics).toBe(false)
    expect(result.current.viewEnterDir).toBe('down')

    // 歌词退出回竖向视图从下到上
    act(() => result.current.handleViewChange('liked'))
    await waitFor(() => expect(result.current.currentView).toBe('liked'))
    expect(result.current.viewEnterDir).toBe('up')

    act(() => result.current.setShowLyrics(true))
    act(() => result.current.setShowLyrics(false))
    expect(result.current.viewEnterDir).toBe('down')
  })

  it('歌词打开时点侧栏切视图按目标方向播放，不被退出歌词方向覆盖', async () => {
    const { result } = setup()

    act(() => result.current.handleViewChange('local'))
    await waitFor(() => expect(result.current.currentView).toBe('local'))

    act(() => result.current.handleToggleLyrics())
    expect(result.current.showLyrics).toBe(true)

    act(() => result.current.handleViewChange('liked'))
    await waitFor(() => expect(result.current.currentView).toBe('liked'))
    expect(result.current.showLyrics).toBe(false)
    expect(result.current.viewEnterDir).toBe('up')

    // 歌词打开时点设置：按主动进入设置方向（从上到下 up），不被退出歌词的 down 覆盖
    act(() => result.current.handleToggleLyrics())
    expect(result.current.showLyrics).toBe(true)
    act(() => result.current.handleViewChange('settings'))
    await waitFor(() => expect(result.current.currentView).toBe('settings'))
    expect(result.current.showLyrics).toBe(false)
    expect(result.current.viewEnterDir).toBe('up')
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

  it('点设置从上到下（up），再次点击退出设置与退出歌词一致：上下目标从下到上（down），歌单 / 专辑始终从右到左（left）', async () => {
    const { result } = setup()

    // 从喜欢打开设置：主动点击设置 → 从上到下
    act(() => result.current.handleToggleSettings())
    await waitFor(() => expect(result.current.currentView).toBe('settings'))
    expect(result.current.viewEnterDir).toBe('up')

    // 退出设置回到喜欢：返回竖向 → 从下到上
    act(() => result.current.handleToggleSettings())
    await waitFor(() => expect(result.current.currentView).toBe('liked'))
    expect(result.current.viewEnterDir).toBe('down')

    // 主动点专辑（一级）从右到左；再点设置 → 从上到下
    act(() => result.current.handleViewChange('albums'))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    expect(result.current.viewEnterDir).toBe('left')

    act(() => result.current.handleViewChange('settings'))
    await waitFor(() => expect(result.current.currentView).toBe('settings'))
    expect(result.current.viewEnterDir).toBe('up')

    // 从设置退回带二级详情的专辑：与退出歌词一致，仍从右到左
    act(() => setViewDetailOpen('albums', true))
    act(() => result.current.handleToggleSettings())
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    expect(result.current.viewEnterDir).toBe('left')

    // 从设置退回普通一级专辑：从右到左
    act(() => setViewDetailOpen('albums', false))
    act(() => result.current.handleViewChange('settings'))
    await waitFor(() => expect(result.current.currentView).toBe('settings'))
    act(() => result.current.handleToggleSettings())
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    expect(result.current.viewEnterDir).toBe('left')
  })

  it('消费实体导航的视图跳转请求并清空请求', async () => {
    const { result } = setup()

    act(() => useEntityNavStore.getState().navigate({ type: 'view', view: 'local' }))

    await waitFor(() => expect(result.current.currentView).toBe('local'))
    expect(result.current.viewEnterDir).toBe('up')
    expect(useEntityNavStore.getState().request).toBeNull()
  })

  it('通过实体导航找专辑 / 歌手 / 歌单（带二级详情）时切入对应视图并从左到右（right）', async () => {
    const { result } = setup()

    act(() => useEntityNavStore.getState().navigate({ type: 'artist', key: 'artist-key' }))
    await waitFor(() => expect(result.current.currentView).toBe('artists'))
    expect(result.current.viewEnterDir).toBe('right')

    act(() => result.current.handleViewChange('liked'))
    await waitFor(() => expect(result.current.currentView).toBe('liked'))
    act(() => useEntityNavStore.getState().navigate({ type: 'album', key: 'album-key' }))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    expect(result.current.viewEnterDir).toBe('right')

    act(() => result.current.handleViewChange('liked'))
    await waitFor(() => expect(result.current.currentView).toBe('liked'))
    act(() => useEntityNavStore.getState().navigate({ type: 'playlist', id: 'playlist-id' }))
    await waitFor(() => expect(result.current.currentView).toBe('playlists'))
    expect(result.current.viewEnterDir).toBe('right')
  })

  it('收到 browse 请求时按 mode 切入独立专辑 / 歌手视图（清空状态型入口走一级方向 left）', async () => {
    const { result } = setup()

    act(() => useEntityNavStore.getState().navigate({ type: 'browse', mode: 'artists' }))
    await waitFor(() => expect(result.current.currentView).toBe('artists'))
    expect(result.current.viewEnterDir).toBe('left')

    act(() => useEntityNavStore.getState().navigate({ type: 'browse', mode: 'albums' }))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    expect(result.current.viewEnterDir).toBe('left')
  })

  it('重复点击已激活的专辑 / 歌手派发回根列表事件，并携带对应模式', async () => {
    const { result } = setup()
    const events: Array<{ mode?: string }> = []
    const listener = (e: Event) => events.push((e as CustomEvent).detail ?? {})
    window.addEventListener(BROWSE_RESET_ROOT_EVENT, listener)

    try {
      act(() => result.current.handleViewChange('albums'))
      await waitFor(() => expect(result.current.currentView).toBe('albums'))
      act(() => result.current.handleViewChange('albums'))
      expect(events).toEqual([{ mode: 'albums' }])

      act(() => result.current.handleViewChange('artists'))
      await waitFor(() => expect(result.current.currentView).toBe('artists'))
      act(() => result.current.handleViewChange('artists'))
      expect(events).toEqual([{ mode: 'albums' }, { mode: 'artists' }])

      // 切到其他视图不误触发回根事件
      act(() => result.current.handleViewChange('liked'))
      await waitFor(() => expect(result.current.currentView).toBe('liked'))
      expect(events).toHaveLength(2)
    } finally {
      window.removeEventListener(BROWSE_RESET_ROOT_EVENT, listener)
    }
  })

  it('从歌手进入专辑关联详情时记录来源视图，返回事件沿视图历史退回歌手', async () => {
    const { result } = setup()
    act(() => result.current.handleViewChange('artists'))
    await waitFor(() => expect(result.current.currentView).toBe('artists'))

    act(() => useEntityNavStore.getState().navigate({ type: 'album', key: 'album-key' }))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    expect(useEntityNavStore.getState().browseDetailOrigin.albums).toBe('artists')

    let handled = false
    act(() => {
      handled = requestViewHistoryBack()
    })
    expect(handled).toBe(true)
    await waitFor(() => expect(result.current.currentView).toBe('artists'))

    // 反向：从专辑进入歌手详情，来源记录为 albums
    act(() => result.current.handleViewChange('albums'))
    await waitFor(() => expect(result.current.currentView).toBe('albums'))
    act(() => useEntityNavStore.getState().navigate({ type: 'artist', key: 'artist-key' }))
    await waitFor(() => expect(result.current.currentView).toBe('artists'))
    expect(useEntityNavStore.getState().browseDetailOrigin.artists).toBe('albums')
  })

  it('handleToggleLyrics 切换歌词开合状态：关闭走关闭事件，等待退场后再卸载', () => {
    const { result } = setup()
    const spy = vi.spyOn(window, 'dispatchEvent')

    act(() => result.current.handleToggleLyrics())
    expect(result.current.showLyrics).toBe(true)

    act(() => result.current.handleToggleLyrics())
    expect(hasDispatchedEvent(spy, CLOSE_LYRICS_EVENT)).toBe(true)
    expect(result.current.showLyrics).toBe(true)

    act(() => result.current.handleLyricsClosed())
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
