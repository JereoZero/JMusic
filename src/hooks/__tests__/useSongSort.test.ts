import { describe, it, expect } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useSongSort } from '../useSongSort'
import type { Song } from '../../types'

const createMockSong = (overrides?: Partial<Song>): Song => ({
  id: 'test-id',
  title: 'Test Song',
  artist: 'Test Artist',
  album: 'Test Album',
  duration: 180,
  path: '/music/test.mp3',
  created_at: '2024-01-01T00:00:00.000Z',
  ...overrides,
})

describe('useSongSort', () => {
  const mockSongs = [
    createMockSong({ id: '1', title: 'C Song', artist: 'Artist C', album: 'Album C' }),
    createMockSong({ id: '2', title: 'A Song', artist: 'Artist A', album: 'Album A' }),
    createMockSong({ id: '3', title: 'B Song', artist: 'Artist B', album: 'Album B' }),
  ]

  describe('初始状态', () => {
    it('应该返回未排序的项目', () => {
      const { result } = renderHook(() => useSongSort(mockSongs))

      expect(result.current.titleSort).toBe('default')
      expect(result.current.artistSort).toBe('default')
      expect(result.current.albumSort).toBe('default')
      expect(result.current.likeSort).toBe('default')
      expect(result.current.sortedItems).toEqual(mockSongs)
    })
  })

  describe('标题排序', () => {
    it('应该按标题升序排序', async () => {
      const { result } = renderHook(() => useSongSort(mockSongs))

      await act(async () => {
        result.current.handleTitleSort()
      })

      expect(result.current.titleSort).toBe('title-asc')
      expect(result.current.sortedItems[0].title).toBe('A Song')
      expect(result.current.sortedItems[2].title).toBe('C Song')
    })

    it('应该按标题降序排序', async () => {
      const { result } = renderHook(() => useSongSort(mockSongs))

      await act(async () => {
        result.current.handleTitleSort()
      })
      await act(async () => {
        result.current.handleTitleSort()
      })

      expect(result.current.titleSort).toBe('title-desc')
      expect(result.current.sortedItems[0].title).toBe('C Song')
      expect(result.current.sortedItems[2].title).toBe('A Song')
    })

    it('标题排序第三次点击回到默认顺序', async () => {
      const { result } = renderHook(() => useSongSort(mockSongs))

      await act(async () => {
        result.current.handleTitleSort()
      })
      await act(async () => {
        result.current.handleTitleSort()
      })
      await act(async () => {
        result.current.handleTitleSort()
      })

      expect(result.current.titleSort).toBe('default')
      expect(result.current.sortedItems).toEqual(mockSongs)
    })
  })

  describe('歌手名排序', () => {
    it('应该按歌手名升序排序', async () => {
      const { result } = renderHook(() => useSongSort(mockSongs))

      await act(async () => {
        result.current.handleArtistSort()
      })

      expect(result.current.artistSort).toBe('artist-asc')
      expect(result.current.sortedItems.map((s) => s.artist)).toEqual([
        'Artist A',
        'Artist B',
        'Artist C',
      ])
    })

    it('应该按歌手名降序排序', async () => {
      const { result } = renderHook(() => useSongSort(mockSongs))

      await act(async () => {
        result.current.handleArtistSort()
      })
      await act(async () => {
        result.current.handleArtistSort()
      })

      expect(result.current.artistSort).toBe('artist-desc')
      expect(result.current.sortedItems.map((s) => s.artist)).toEqual([
        'Artist C',
        'Artist B',
        'Artist A',
      ])
    })

    it('歌手排序第三次点击回到默认顺序', async () => {
      const { result } = renderHook(() => useSongSort(mockSongs))

      await act(async () => {
        result.current.handleArtistSort()
      })
      await act(async () => {
        result.current.handleArtistSort()
      })
      await act(async () => {
        result.current.handleArtistSort()
      })

      expect(result.current.artistSort).toBe('default')
      expect(result.current.sortedItems).toEqual(mockSongs)
    })

    it('兼容旧持久化：旧版标题排序里的 artist-asc 迁移为独立歌手排序', () => {
      sessionStorage.setItem('jlocal_sort_local_title', 'artist-asc')
      const { result } = renderHook(() => useSongSort(mockSongs, undefined, 'local'))

      expect(result.current.titleSort).toBe('default')
      expect(result.current.artistSort).toBe('artist-asc')
      expect(result.current.sortedItems[0].artist).toBe('Artist A')
      sessionStorage.clear()
    })
  })

  describe('专辑排序', () => {
    it('应该按专辑升序排序', async () => {
      const { result } = renderHook(() => useSongSort(mockSongs))

      await act(async () => {
        result.current.handleAlbumSort()
      })

      expect(result.current.albumSort).toBe('album-asc')
      expect(result.current.sortedItems[0].album).toBe('Album A')
    })

    it('应该按专辑降序排序', async () => {
      const { result } = renderHook(() => useSongSort(mockSongs))

      await act(async () => {
        result.current.handleAlbumSort()
      })
      await act(async () => {
        result.current.handleAlbumSort()
      })

      expect(result.current.albumSort).toBe('album-desc')
      expect(result.current.sortedItems[0].album).toBe('Album C')
    })
  })

  describe('喜欢排序', () => {
    it('应该将喜欢的歌曲排在前面', async () => {
      const likedPaths = new Set(['/music/test.mp3'])
      const songsWithLiked = [
        createMockSong({ id: '1', path: '/music/1.mp3' }),
        createMockSong({ id: '2', path: '/music/test.mp3' }),
        createMockSong({ id: '3', path: '/music/3.mp3' }),
      ]

      const { result } = renderHook(() => useSongSort(songsWithLiked, likedPaths))

      await act(async () => {
        result.current.handleLikeSort()
      })

      expect(result.current.likeSort).toBe('liked-first')
      expect(result.current.sortedItems[0].path).toBe('/music/test.mp3')
    })

    it('默认档下点赞不应重建 sortedItems（否则会清掉列表多选）', () => {
      // 回归：likedPaths 是排序依赖，若默认档也依赖它，点赞会重建 sortedItems
      // → 下游 SongList 收到新数组引用 → 触发 clearSelection，用户的多选被莫名清空。
      const songs = [
        createMockSong({ id: '1', path: '/music/1.mp3' }),
        createMockSong({ id: '2', path: '/music/2.mp3' }),
      ]

      const { result, rerender } = renderHook(
        ({ liked }: { liked: Set<string> }) => useSongSort(songs, liked),
        { initialProps: { liked: new Set<string>() } }
      )

      expect(result.current.likeSort).toBe('default')
      const before = result.current.sortedItems

      // 模拟「点赞一首」：likedPaths 换成新 Set（内容变了，引用也变了）
      rerender({ liked: new Set(['/music/1.mp3']) })

      expect(result.current.sortedItems).toBe(before)
    })

    it('启用喜欢排序后，点赞仍应触发重排', () => {
      // 上一条的收窄不能破坏「喜欢优先」功能本身
      const songs = [
        createMockSong({ id: '1', path: '/music/1.mp3' }),
        createMockSong({ id: '2', path: '/music/2.mp3' }),
      ]

      const { result, rerender } = renderHook(
        ({ liked }: { liked: Set<string> }) => useSongSort(songs, liked),
        { initialProps: { liked: new Set<string>() } }
      )

      act(() => {
        result.current.handleLikeSort()
      })
      expect(result.current.likeSort).toBe('liked-first')

      rerender({ liked: new Set(['/music/2.mp3']) })

      expect(result.current.sortedItems[0].path).toBe('/music/2.mp3')
    })
  })

  describe('播放次数排序', () => {
    const songsWithCounts = [
      createMockSong({ id: '1', path: '/music/1.mp3', title: 'Song A' }),
      createMockSong({ id: '2', path: '/music/2.mp3', title: 'Song B' }),
      createMockSong({ id: '3', path: '/music/3.mp3', title: 'Song C' }),
    ]
    const counts = new Map([
      ['/music/1.mp3', 2],
      ['/music/2.mp3', 9],
      ['/music/3.mp3', 0],
    ])

    it('默认顺序 → 播放次数降序 → 升序 → 默认顺序', async () => {
      const { result } = renderHook(() => useSongSort(songsWithCounts, undefined, 'local', counts))

      await act(async () => {
        result.current.handlePlayCountSort()
      })
      expect(result.current.playCountSort).toBe('count-desc')
      expect(result.current.sortedItems.map((s) => s.id)).toEqual(['2', '1', '3'])

      await act(async () => {
        result.current.handlePlayCountSort()
      })
      expect(result.current.playCountSort).toBe('count-asc')
      expect(result.current.sortedItems.map((s) => s.id)).toEqual(['3', '1', '2'])

      await act(async () => {
        result.current.handlePlayCountSort()
      })
      expect(result.current.playCountSort).toBe('default')
      expect(result.current.sortedItems).toEqual(songsWithCounts)
    })

    it('与其他排序互斥', async () => {
      const { result } = renderHook(() => useSongSort(songsWithCounts, undefined, 'local', counts))

      await act(async () => {
        result.current.handleTitleSort()
      })
      await act(async () => {
        result.current.handlePlayCountSort()
      })
      expect(result.current.playCountSort).toBe('count-desc')
      expect(result.current.titleSort).toBe('default')

      await act(async () => {
        result.current.handleArtistSort()
      })
      expect(result.current.artistSort).toBe('artist-asc')
      expect(result.current.playCountSort).toBe('default')
    })

    it('默认档下播放次数变化不重建排序结果引用', () => {
      const { result, rerender } = renderHook(
        ({ playCounts }: { playCounts: Map<string, number> }) =>
          useSongSort(songsWithCounts, undefined, 'local', playCounts),
        { initialProps: { playCounts: counts } }
      )
      const before = result.current.sortedItems
      rerender({ playCounts: new Map([['/music/3.mp3', 99]]) })
      expect(result.current.sortedItems).toBe(before)
      sessionStorage.clear()
    })
  })

  describe('每次挂载默认按播放次数降序（本地音乐）', () => {
    const songsWithCounts = [
      createMockSong({ id: '1', path: '/music/1.mp3', title: 'Song A' }),
      createMockSong({ id: '2', path: '/music/2.mp3', title: 'Song B' }),
      createMockSong({ id: '3', path: '/music/3.mp3', title: 'Song C' }),
    ]
    const counts = new Map([
      ['/music/1.mp3', 2],
      ['/music/2.mp3', 9],
      ['/music/3.mp3', 0],
    ])
    const options = {
      resetSortOnMount: true,
      defaultPlayCountSort: 'count-desc' as const,
    }

    it('忽略 sessionStorage 中保存的旧排序，初始即为 count-desc', () => {
      sessionStorage.setItem('jlocal_sort_local_count', 'default')
      const { result } = renderHook(() =>
        useSongSort(songsWithCounts, undefined, 'local', counts, options)
      )
      expect(result.current.playCountSort).toBe('count-desc')
      expect(result.current.sortedItems.map((s) => s.id)).toEqual(['2', '1', '3'])
      sessionStorage.clear()
    })

    it('离开后再次进入仍回到 count-desc', async () => {
      const first = renderHook(() =>
        useSongSort(songsWithCounts, undefined, 'local', counts, options)
      )
      await act(async () => {
        first.result.current.handleTitleSort()
      })
      expect(first.result.current.titleSort).toBe('title-asc')
      expect(first.result.current.playCountSort).toBe('default')
      first.unmount()

      const second = renderHook(() =>
        useSongSort(songsWithCounts, undefined, 'local', counts, options)
      )
      expect(second.result.current.titleSort).toBe('default')
      expect(second.result.current.playCountSort).toBe('count-desc')
      expect(second.result.current.sortedItems.map((s) => s.id)).toEqual(['2', '1', '3'])
      sessionStorage.clear()
    })
  })

  describe('排序互斥', () => {
    it('标题排序应该重置专辑排序', async () => {
      const { result } = renderHook(() => useSongSort(mockSongs))

      await act(async () => {
        result.current.handleAlbumSort()
      })
      await act(async () => {
        result.current.handleTitleSort()
      })

      expect(result.current.titleSort).toBe('title-asc')
      expect(result.current.albumSort).toBe('default')
      expect(result.current.artistSort).toBe('default')
    })

    it('专辑排序应该重置标题排序', async () => {
      const { result } = renderHook(() => useSongSort(mockSongs))

      await act(async () => {
        result.current.handleTitleSort()
      })
      await act(async () => {
        result.current.handleAlbumSort()
      })

      expect(result.current.albumSort).toBe('album-asc')
      expect(result.current.titleSort).toBe('default')
      expect(result.current.artistSort).toBe('default')
    })

    it('歌手排序应该重置标题与专辑排序', async () => {
      const { result } = renderHook(() => useSongSort(mockSongs))

      await act(async () => {
        result.current.handleTitleSort()
      })
      await act(async () => {
        result.current.handleArtistSort()
      })

      expect(result.current.artistSort).toBe('artist-asc')
      expect(result.current.titleSort).toBe('default')
      expect(result.current.albumSort).toBe('default')
    })

    it('专辑排序应该重置歌手排序', async () => {
      const { result } = renderHook(() => useSongSort(mockSongs))

      await act(async () => {
        result.current.handleArtistSort()
      })
      await act(async () => {
        result.current.handleAlbumSort()
      })

      expect(result.current.albumSort).toBe('album-asc')
      expect(result.current.artistSort).toBe('default')
    })
  })
})

describe('useSongSort 时长排序', () => {
  const songs = [
    createMockSong({ id: 'a', title: 'A', duration: 240, path: '/music/a.mp3' }),
    createMockSong({ id: 'b', title: 'B', duration: 120, path: '/music/b.mp3' }),
    createMockSong({ id: 'c', title: 'C', duration: 180, path: '/music/c.mp3' }),
  ]

  it('时长排序：短到长 → 长到短 → 默认', async () => {
    const { result } = renderHook(() => useSongSort(songs))
    await act(async () => result.current.handleDurationSort())
    expect(result.current.durationSort).toBe('duration-asc')
    expect(result.current.sortedItems.map((s: Song) => s.id)).toEqual(['b', 'c', 'a'])
    await act(async () => result.current.handleDurationSort())
    expect(result.current.durationSort).toBe('duration-desc')
    expect(result.current.sortedItems.map((s: Song) => s.id)).toEqual(['a', 'c', 'b'])
    await act(async () => result.current.handleDurationSort())
    expect(result.current.durationSort).toBe('default')
    expect(result.current.sortedItems.map((s: Song) => s.id)).toEqual(['a', 'b', 'c'])
  })

  it('时长排序与表头排序互斥：点击时长会重置标题排序', async () => {
    const { result } = renderHook(() => useSongSort(songs))
    await act(async () => result.current.handleTitleSort())
    await act(async () => result.current.handleDurationSort())
    expect(result.current.titleSort).toBe('default')
    expect(result.current.durationSort).toBe('duration-asc')
  })

  it('旧的更多排序持久化值不再生效', () => {
    sessionStorage.setItem('jlocal_sort_local_added', 'added-desc')
    const { result } = renderHook(() => useSongSort(songs, undefined, 'local'))
    expect(result.current.sortedItems.map((s: Song) => s.id)).toEqual(['a', 'b', 'c'])
    sessionStorage.clear()
  })
})
