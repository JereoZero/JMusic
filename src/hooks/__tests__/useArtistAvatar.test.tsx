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

  it('清空缓存后旧代际在途请求晚到不写回缓存', async () => {
    let resolveOld: (value: string | null) => void = () => {}
    vi.mocked(api.getArtistAvatar).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveOld = resolve
      })
    )
    const stale = renderHook(() => useArtistAvatar('周杰伦'))
    await waitFor(() => expect(api.getArtistAvatar).toHaveBeenCalledTimes(1))

    act(() => {
      clearArtistAvatarCache()
    })
    resolveOld('old-avatar')
    await waitFor(() => expect(stale.result.current.isLoading).toBe(false))
    stale.unmount()

    vi.mocked(api.getArtistAvatar).mockResolvedValueOnce('fresh-avatar')
    const fresh = renderHook(() => useArtistAvatar('周杰伦'))
    await waitFor(() => expect(fresh.result.current.avatar).toBe('fresh-avatar'))
    expect(api.getArtistAvatar).toHaveBeenCalledTimes(2)
  })

  it('清空缓存会丢弃旧代际等待队列，槽位释放后不再发起旧请求', async () => {
    const resolvers = new Map<string, (value: string | null) => void>()
    vi.mocked(api.getArtistAvatar).mockImplementation((artist: string) => {
      return new Promise((resolve) => {
        resolvers.set(artist, resolve)
      })
    })

    const activeArtists = ['前排0', '前排1', '前排2', '前排3']
    const activeHooks = activeArtists.map((artist) => renderHook(() => useArtistAvatar(artist)))
    await waitFor(() => expect(api.getArtistAvatar).toHaveBeenCalledTimes(4))

    const queued = renderHook(() => useArtistAvatar('排队旧歌手'))
    await waitFor(() => expect(queued.result.current.isLoading).toBe(true))
    expect(api.getArtistAvatar).toHaveBeenCalledTimes(4)

    act(() => {
      clearArtistAvatarCache()
    })
    await waitFor(() => expect(queued.result.current.isLoading).toBe(false))
    expect(queued.result.current.avatar).toBeNull()

    act(() => {
      for (const artist of activeArtists) {
        resolvers.get(artist)?.(`old:${artist}`)
      }
    })
    await waitFor(() => {
      for (const hook of activeHooks) expect(hook.result.current.isLoading).toBe(false)
    })

    // 队列中已丢弃的旧请求不会在槽位释放后被唤醒调用后端。
    expect(api.getArtistAvatar).toHaveBeenCalledTimes(4)
    expect(api.getArtistAvatar).not.toHaveBeenCalledWith('排队旧歌手')
    expect(queued.result.current.avatar).toBeNull()

    activeHooks.forEach((hook) => hook.unmount())
    queued.unmount()
  })

  it('清空缓存后新代际等待请求可在旧在途请求释放槽位后继续加载', async () => {
    const resolvers = new Map<string, (value: string | null) => void>()
    vi.mocked(api.getArtistAvatar).mockImplementation((artist: string) => {
      return new Promise((resolve) => {
        resolvers.set(artist, resolve)
      })
    })

    const activeArtists = ['旧在途0', '旧在途1', '旧在途2', '旧在途3']
    const activeHooks = activeArtists.map((artist) => renderHook(() => useArtistAvatar(artist)))
    await waitFor(() => expect(api.getArtistAvatar).toHaveBeenCalledTimes(4))
    const staleQueued = renderHook(() => useArtistAvatar('旧排队歌手'))
    await waitFor(() => expect(staleQueued.result.current.isLoading).toBe(true))

    act(() => {
      clearArtistAvatarCache()
    })
    await waitFor(() => expect(staleQueued.result.current.isLoading).toBe(false))

    const freshQueued = renderHook(() => useArtistAvatar('新排队歌手'))
    await waitFor(() => expect(freshQueued.result.current.isLoading).toBe(true))
    expect(api.getArtistAvatar).toHaveBeenCalledTimes(4)

    act(() => {
      resolvers.get('旧在途0')?.('stale-result')
    })
    await waitFor(() => expect(api.getArtistAvatar).toHaveBeenCalledTimes(5))
    expect(api.getArtistAvatar).toHaveBeenLastCalledWith('新排队歌手')
    expect(api.getArtistAvatar).not.toHaveBeenCalledWith('旧排队歌手')

    act(() => {
      resolvers.get('新排队歌手')?.('fresh-avatar')
    })
    await waitFor(() => expect(freshQueued.result.current.avatar).toBe('fresh-avatar'))

    act(() => {
      for (const artist of activeArtists.slice(1)) {
        resolvers.get(artist)?.('old-late')
      }
    })
    await waitFor(() => {
      for (const hook of activeHooks) expect(hook.result.current.isLoading).toBe(false)
    })
    expect(staleQueued.result.current.avatar).toBeNull()
    expect(api.getArtistAvatar).toHaveBeenCalledTimes(5)

    activeHooks.forEach((hook) => hook.unmount())
    staleQueued.unmount()
    freshQueued.unmount()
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
