import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import api from '../../api'
import {
  useArtistAvatar,
  clearArtistAvatarCache,
  ARTIST_AVATAR_CACHE_LIMIT,
} from '../useArtistAvatar'

vi.mock('../../api', () => ({
  default: { getArtistAvatar: vi.fn() },
}))

describe('useArtistAvatar', () => {
  beforeEach(() => {
    clearArtistAvatarCache()
    vi.clearAllMocks()
  })

  it('加载歌手头像并缓存，重复挂载不再请求', async () => {
    vi.mocked(api.getArtistAvatar).mockResolvedValue('avatar-b64')

    const first = renderHook(() => useArtistAvatar('周杰伦'))
    await waitFor(() => expect(first.result.current.avatar).toBe('avatar-b64'))
    expect(api.getArtistAvatar).toHaveBeenCalledTimes(1)
    first.unmount()

    const second = renderHook(() => useArtistAvatar(' 周杰伦 '))
    await waitFor(() => expect(second.result.current.avatar).toBe('avatar-b64'))
    expect(api.getArtistAvatar).toHaveBeenCalledTimes(1)
  })

  it('同一歌手并发请求只发一次（in-flight 去重）', async () => {
    let resolveRequest: (value: string | null) => void = () => {}
    vi.mocked(api.getArtistAvatar).mockReturnValue(
      new Promise((resolve) => {
        resolveRequest = resolve
      })
    )

    const first = renderHook(() => useArtistAvatar('薛之谦'))
    const second = renderHook(() => useArtistAvatar('薛之谦'))
    await waitFor(() => expect(api.getArtistAvatar).toHaveBeenCalledTimes(1))

    resolveRequest('xue-b64')
    await waitFor(() => {
      expect(first.result.current.avatar).toBe('xue-b64')
      expect(second.result.current.avatar).toBe('xue-b64')
    })
  })

  it('清空缓存后已挂载头像丢弃旧图并重新请求', async () => {
    let resolveFresh: (value: string | null) => void = () => {}
    vi.mocked(api.getArtistAvatar)
      .mockResolvedValueOnce('old-avatar')
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFresh = resolve
          })
      )
    const mounted = renderHook(() => useArtistAvatar('周杰伦'))
    await waitFor(() => expect(mounted.result.current.avatar).toBe('old-avatar'))

    act(() => {
      clearArtistAvatarCache()
    })
    await waitFor(() => expect(api.getArtistAvatar).toHaveBeenCalledTimes(2))
    expect(mounted.result.current.avatar).toBeNull()
    expect(mounted.result.current.isLoading).toBe(true)

    resolveFresh('fresh-avatar')
    await waitFor(() => expect(mounted.result.current.avatar).toBe('fresh-avatar'))
    expect(mounted.result.current.isLoading).toBe(false)
    mounted.unmount()
  })

  it('清空缓存后旧代际在途头像晚到不写回、不覆盖新请求', async () => {
    let resolveOld: (value: string | null) => void = () => {}
    let resolveFresh: (value: string | null) => void = () => {}
    vi.mocked(api.getArtistAvatar)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFresh = resolve
          })
      )
    const mounted = renderHook(() => useArtistAvatar('周杰伦'))
    await waitFor(() => expect(api.getArtistAvatar).toHaveBeenCalledTimes(1))

    act(() => {
      clearArtistAvatarCache()
    })
    await waitFor(() => expect(api.getArtistAvatar).toHaveBeenCalledTimes(2))

    resolveOld('old-avatar')
    await Promise.resolve()
    expect(mounted.result.current.avatar).toBeNull()

    resolveFresh('fresh-avatar')
    await waitFor(() => expect(mounted.result.current.avatar).toBe('fresh-avatar'))
    expect(api.getArtistAvatar).toHaveBeenCalledTimes(2)
    mounted.unmount()
  })

  it('清空缓存后已挂载的等待请求按新代际继续加载', async () => {
    const calls: Array<{ artist: string; resolve: (value: string | null) => void }> = []
    vi.mocked(api.getArtistAvatar).mockImplementation(
      (artist: string) =>
        new Promise((resolve) => {
          calls.push({ artist, resolve })
        })
    )

    const activeArtists = ['前排0', '前排1', '前排2', '前排3']
    const activeHooks = activeArtists.map((artist) => renderHook(() => useArtistAvatar(artist)))
    await waitFor(() => expect(calls.length).toBe(4))
    const queued = renderHook(() => useArtistAvatar('排队歌手'))
    await waitFor(() => expect(queued.result.current.isLoading).toBe(true))
    expect(calls.length).toBe(4)

    act(() => {
      clearArtistAvatarCache()
    })
    // 旧代际在途请求仍占着槽位，新代际的 5 个已挂载 hook 先排队
    expect(calls.length).toBe(4)

    act(() => {
      for (const call of calls.slice(0, 4)) call.resolve(`old:${call.artist}`)
    })
    await waitFor(() => expect(calls.length).toBe(8))
    expect(
      calls
        .slice(4)
        .map((call) => call.artist)
        .sort()
    ).toEqual([...activeArtists].sort())
    for (const hook of activeHooks) expect(hook.result.current.avatar).toBeNull()

    act(() => {
      for (const call of calls.slice(4, 8)) call.resolve(`fresh:${call.artist}`)
    })
    await waitFor(() => expect(calls.length).toBe(9))
    expect(calls[8].artist).toBe('排队歌手')
    for (let i = 0; i < activeHooks.length; i += 1) {
      expect(activeHooks[i].result.current.avatar).toBe(`fresh:${activeArtists[i]}`)
    }

    act(() => {
      calls[8].resolve('fresh:排队歌手')
    })
    await waitFor(() => expect(queued.result.current.avatar).toBe('fresh:排队歌手'))
    activeHooks.forEach((hook) => hook.unmount())
    queued.unmount()
  })

  it('请求失败或未知歌手降级为 null，不抛异常', async () => {
    vi.mocked(api.getArtistAvatar).mockRejectedValue(new Error('offline'))
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const { result } = renderHook(() => useArtistAvatar('李荣浩'))
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.avatar).toBeNull()

    const unknown = renderHook(() => useArtistAvatar('未知歌手'))
    expect(unknown.result.current.avatar).toBeNull()
    expect(api.getArtistAvatar).toHaveBeenCalledTimes(1)
    consoleSpy.mockRestore()
  })

  it('歌手头像缓存有上限，浏览大量歌手后最早的头像会被淘汰', async () => {
    vi.mocked(api.getArtistAvatar).mockImplementation(async (artist: string) => `b64:${artist}`)
    const total = ARTIST_AVATAR_CACHE_LIMIT + 3
    const { rerender, unmount } = renderHook(({ artist }) => useArtistAvatar(artist), {
      initialProps: { artist: '歌手0' },
    })

    for (let i = 0; i < total; i += 1) {
      await act(async () => {
        rerender({ artist: `歌手${i}` })
        await Promise.resolve()
      })
    }
    unmount()

    const callsBefore = vi.mocked(api.getArtistAvatar).mock.calls.length
    const revisited = renderHook(() => useArtistAvatar('歌手0'))
    await waitFor(() => expect(revisited.result.current.avatar).toBe('b64:歌手0'))
    // 最早的头像已被淘汰，重新挂载会重新请求
    expect(vi.mocked(api.getArtistAvatar).mock.calls.length).toBe(callsBefore + 1)
  })

  it('缓存淘汰后已挂载的卡片仍保留头像', async () => {
    vi.mocked(api.getArtistAvatar).mockImplementation(async (artist: string) => `b64:${artist}`)
    const mounted = renderHook(() => useArtistAvatar('周杰伦'))
    await waitFor(() => expect(mounted.result.current.avatar).toBe('b64:周杰伦'))

    const churn = renderHook(({ artist }) => useArtistAvatar(artist), {
      initialProps: { artist: '歌手0' },
    })
    const total = ARTIST_AVATAR_CACHE_LIMIT + 3
    for (let i = 0; i < total; i += 1) {
      await act(async () => {
        churn.rerender({ artist: `歌手${i}` })
        await Promise.resolve()
      })
    }
    expect(mounted.result.current.avatar).toBe('b64:周杰伦')
    expect(mounted.result.current.isLoading).toBe(false)
    churn.unmount()
    mounted.unmount()
  })

  it('enabled=false 时不发起请求', () => {
    renderHook(() => useArtistAvatar('林俊杰', false))
    expect(api.getArtistAvatar).not.toHaveBeenCalled()
  })
})
