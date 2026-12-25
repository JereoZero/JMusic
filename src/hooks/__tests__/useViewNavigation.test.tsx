import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useEntityNavStore } from '../../stores/entityNavStore'
import { useViewNavigation } from '../useViewNavigation'

function setup() {
  const cancelToNormal = vi.fn()
  const { result } = renderHook(() => useViewNavigation({ cancelToNormal }))
  return { result, cancelToNormal }
}

describe('useViewNavigation', () => {
  beforeEach(() => {
    useEntityNavStore.setState({ request: null })
  })

  it('初始状态为 liked 视图、歌词关闭', () => {
    const { result } = setup()
    expect(result.current.currentView).toBe('liked')
    expect(result.current.showLyrics).toBe(false)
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
})
