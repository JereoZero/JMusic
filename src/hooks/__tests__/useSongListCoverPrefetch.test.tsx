import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import type { Song } from '../../types'

const { prefetchAlbumCoversMock } = vi.hoisted(() => ({
  prefetchAlbumCoversMock: vi.fn(),
}))

vi.mock('../../utils/albumCoverPrefetch', () => ({
  prefetchAlbumCovers: prefetchAlbumCoversMock,
}))

import { useSongListCoverPrefetch } from '../useSongListCoverPrefetch'

const songs: Song[] = Array.from({ length: 30 }, (_, index) => ({
  id: String(index + 1),
  title: `歌 ${index + 1}`,
  artist: `歌手 ${index + 1}`,
  album: `专辑 ${index + 1}`,
  duration: 180,
  path: `/music/${index + 1}.mp3`,
  created_at: '2026-01-01T00:00:00Z',
}))

describe('useSongListCoverPrefetch', () => {
  beforeEach(() => {
    prefetchAlbumCoversMock.mockClear()
  })

  it('首次挂载可见窗口即启用 fallback 预取，不等首次滚动', () => {
    const { unmount } = renderHook(() => useSongListCoverPrefetch([{ index: 0 }], songs))
    expect(prefetchAlbumCoversMock).toHaveBeenCalledTimes(1)
    const [targets, options] = prefetchAlbumCoversMock.mock.calls[0]
    expect(targets.map((target: { path: string }) => target.path)).toContain('/music/1.mp3')
    expect(options).toEqual({ replacePending: true, fallback: true })
    unmount()
  })

  it('滚动到新窗口后继续按 fallback 预取新可见封面', () => {
    const { rerender, unmount } = renderHook(
      ({ index }: { index: number }) => useSongListCoverPrefetch([{ index }], songs),
      { initialProps: { index: 0 } }
    )
    prefetchAlbumCoversMock.mockClear()

    rerender({ index: 20 })
    expect(prefetchAlbumCoversMock).toHaveBeenCalledTimes(1)
    const [targets, options] = prefetchAlbumCoversMock.mock.calls[0]
    expect(targets.map((target: { path: string }) => target.path)).toContain('/music/21.mp3')
    expect(options).toEqual({ replacePending: true, fallback: true })
    unmount()
  })
})
