import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import api from '../../api'
import { useSongCover, getCachedCover, clearCoverCache } from '../useSongCover'

vi.mock('../../api', () => ({
  default: {
    getSongCover: vi.fn(),
    getSongCoverLarge: vi.fn(),
    getSongCoverXLarge: vi.fn(),
    getSongCoversBatch: vi.fn(),
  },
}))

describe('useSongCover', () => {
  beforeEach(() => {
    clearCoverCache()
    vi.clearAllMocks()
  })

  it('加载后写入缓存，卸载重挂不再重复请求', async () => {
    vi.mocked(api.getSongCoverXLarge).mockResolvedValue('cover-a')

    const first = renderHook(() => useSongCover('/music/a.mp3', 'xlarge'))
    await waitFor(() => expect(first.result.current.cover).toBe('cover-a'))
    expect(api.getSongCoverXLarge).toHaveBeenCalledTimes(1)
    first.unmount()

    const second = renderHook(() => useSongCover('/music/a.mp3', 'xlarge'))
    expect(second.result.current.cover).toBe('cover-a')
    expect(api.getSongCoverXLarge).toHaveBeenCalledTimes(1)
  })

  it('缓存中的封面被淘汰 / 清空后，已挂载卡片仍保留当前封面且不重复请求', async () => {
    vi.mocked(api.getSongCoverXLarge).mockResolvedValue('cover-a')

    const { result } = renderHook(() => useSongCover('/music/a.mp3', 'xlarge'))
    await waitFor(() => expect(result.current.cover).toBe('cover-a'))

    // 模拟 LRU 淘汰（遍历大量专辑时全局缓存会丢掉更早的条目）
    act(() => {
      clearCoverCache()
    })

    expect(getCachedCover('/music/a.mp3', 'xlarge')).toBeUndefined()
    expect(result.current.cover).toBe('cover-a')
    expect(api.getSongCoverXLarge).toHaveBeenCalledTimes(1)
  })

  it('切换歌曲时立即切换为新歌封面，不沿用上一首', async () => {
    vi.mocked(api.getSongCoverXLarge).mockImplementation(async (path: string) =>
      path.endsWith('a.mp3') ? 'cover-a' : 'cover-b'
    )

    const { result, rerender } = renderHook(({ path }) => useSongCover(path, 'xlarge'), {
      initialProps: { path: '/music/a.mp3' },
    })
    await waitFor(() => expect(result.current.cover).toBe('cover-a'))

    rerender({ path: '/music/b.mp3' })
    await waitFor(() => expect(result.current.cover).toBe('cover-b'))
  })
})
