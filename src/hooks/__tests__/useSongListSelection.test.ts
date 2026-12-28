import { describe, it, expect, vi } from 'vitest'
import { Activity, createElement, useRef, type RefObject as ReactRefObject } from 'react'
import { renderHook, act, fireEvent, render, screen } from '@testing-library/react'
import type { Song } from '../../types'
import { useSongListSelection } from '../useSongListSelection'
import { RESET_SONG_LIST_SCROLL_EVENT } from '..'

function makeSongs(count: number): Song[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `id-${i}`,
    title: `歌曲 ${i}`,
    artist: '歌手',
    album: '专辑',
    duration: 180,
    path: `/music/song-${i}.mp3`,
    created_at: '2026-01-01T00:00:00Z',
  }))
}

function clickEvent(
  overrides: Partial<{ shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }> = {}
) {
  return {
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    stopPropagation: vi.fn(),
    preventDefault: vi.fn(),
    ...overrides,
  } as unknown as React.MouseEvent
}

function setup(initial: Song[]) {
  const songsRef = { current: initial } as ReactRefObject<Song[]>
  const scrollerRef = { current: null } as ReactRefObject<HTMLDivElement | null>
  const onPlay = vi.fn()
  const { result, rerender } = renderHook(
    ({ songs }) => {
      songsRef.current = songs
      return useSongListSelection({ songs, songsRef, scrollerRef, onPlay })
    },
    { initialProps: { songs: initial } }
  )
  return { result, rerender, onPlay, scrollerRef }
}

describe('useSongListSelection 初始状态', () => {
  it('无选区、非多选模式、活动行 -1', () => {
    const { result } = setup(makeSongs(3))
    expect(result.current.selectedPaths.size).toBe(0)
    expect(result.current.selectionMode).toBe(false)
    expect(result.current.activeIndex).toBe(-1)
  })
})

describe('useSongListSelection 行点击选择', () => {
  it('普通点击且无选区时触发播放，不进入选区', () => {
    const songs = makeSongs(3)
    const { result, onPlay } = setup(songs)
    act(() => {
      result.current.handleItemClick(songs[0], 0, clickEvent())
    })
    expect(onPlay).toHaveBeenCalledWith(songs[0])
    expect(result.current.selectedPaths.size).toBe(0)
  })

  it('Cmd/Ctrl+点击切换单首选中，再次点击取消', () => {
    const songs = makeSongs(3)
    const { result } = setup(songs)
    act(() => {
      result.current.handleItemClick(songs[1], 1, clickEvent({ metaKey: true }))
    })
    expect(result.current.selectedPaths.has(songs[1].path)).toBe(true)
    expect(result.current.selectedPaths.size).toBe(1)

    act(() => {
      result.current.handleItemClick(songs[1], 1, clickEvent({ ctrlKey: true }))
    })
    expect(result.current.selectedPaths.size).toBe(0)
  })

  it('Shift+点击从上次选中行到当前行做范围选择', () => {
    const songs = makeSongs(5)
    const { result } = setup(songs)
    act(() => {
      result.current.handleToggleSelect(songs[0], 0, clickEvent())
    })
    act(() => {
      result.current.handleItemClick(songs[3], 3, clickEvent({ shiftKey: true }))
    })
    expect(Array.from(result.current.selectedPaths)).toEqual([
      songs[0].path,
      songs[1].path,
      songs[2].path,
      songs[3].path,
    ])
  })

  it('已有选区时普通点击清空选区而不播放', () => {
    const songs = makeSongs(3)
    const { result, onPlay } = setup(songs)
    act(() => {
      result.current.handleItemClick(songs[0], 0, clickEvent({ metaKey: true }))
    })
    expect(result.current.selectedPaths.size).toBe(1)
    act(() => {
      result.current.handleItemClick(songs[2], 2, clickEvent())
    })
    expect(result.current.selectedPaths.size).toBe(0)
    expect(onPlay).not.toHaveBeenCalled()
  })
})

describe('useSongListSelection 批量选择', () => {
  it('全选、反选、清空与退出多选模式', () => {
    const songs = makeSongs(4)
    const { result } = setup(songs)

    act(() => result.current.selectAll())
    expect(result.current.selectedPaths.size).toBe(4)

    act(() => result.current.invertSelection())
    expect(result.current.selectedPaths.size).toBe(0)

    act(() => {
      result.current.setSelectedPaths(new Set([songs[0].path, songs[1].path]))
    })
    expect(result.current.selectedList).toEqual([songs[0].path, songs[1].path])

    act(() => result.current.clearSelection())
    expect(result.current.selectedPaths.size).toBe(0)
    expect(result.current.selectionMode).toBe(false)
  })

  it('toggleSelectionMode 进入多选模式，再调用退出并清空', () => {
    const songs = makeSongs(3)
    const { result } = setup(songs)
    act(() => result.current.toggleSelectionMode())
    expect(result.current.selectionMode).toBe(true)

    act(() => result.current.handleToggleSelect(songs[0], 0, clickEvent()))
    expect(result.current.selectedPaths.size).toBe(1)

    act(() => result.current.toggleSelectionMode())
    expect(result.current.selectionMode).toBe(false)
    expect(result.current.selectedPaths.size).toBe(0)
  })
})

describe('useSongListSelection 内容失效清理', () => {
  it('歌曲路径序列变化时清空选区并复位活动行', () => {
    const songs = makeSongs(3)
    const { result, rerender } = setup(songs)
    act(() => {
      result.current.handleItemClick(songs[0], 0, clickEvent({ metaKey: true }))
    })
    act(() => {
      result.current.setActiveIndex(2)
    })
    expect(result.current.selectedPaths.size).toBe(1)
    expect(result.current.activeIndex).toBe(2)

    rerender({
      songs: makeSongs(3).map((s, i) => ({ ...s, path: `/music/b-${i}.mp3` })),
    })
    expect(result.current.selectedPaths.size).toBe(0)
    expect(result.current.activeIndex).toBe(-1)
  })
})

describe('useSongListSelection 重复点击回顶', () => {
  it('收到回顶事件时滚动到顶部、退出多选并清空活动行', () => {
    const songs = makeSongs(3)
    const { result, scrollerRef } = setup(songs)
    const scroller = document.createElement('div')
    scroller.scrollTop = 180
    scrollerRef.current = scroller

    act(() => result.current.toggleSelectionMode())
    act(() => result.current.handleToggleSelect(songs[0], 0, clickEvent()))
    act(() => result.current.setActiveIndex(2))
    expect(result.current.selectedPaths.size).toBe(1)
    expect(result.current.selectionMode).toBe(true)
    expect(result.current.activeIndex).toBe(2)

    act(() => window.dispatchEvent(new Event(RESET_SONG_LIST_SCROLL_EVENT)))

    expect(scroller.scrollTop).toBe(0)
    expect(result.current.selectedPaths.size).toBe(0)
    expect(result.current.selectionMode).toBe(false)
    expect(result.current.activeIndex).toBe(-1)
  })
})

function SelectionActivityProbe({
  label,
  songs,
  scroller,
}: {
  label: string
  songs: Song[]
  scroller: HTMLDivElement
}) {
  const songsRef = useRef(songs)
  songsRef.current = songs
  const scrollerRef = useRef<HTMLDivElement | null>(scroller)
  scrollerRef.current = scroller
  const selection = useSongListSelection({ songs, songsRef, scrollerRef, onPlay: vi.fn() })
  return createElement(
    'div',
    {
      'data-testid': label,
      'data-selected': Array.from(selection.selectedPaths).join(','),
      'data-mode': selection.selectionMode ? 'true' : 'false',
      'data-active': selection.activeIndex,
    },
    createElement(
      'button',
      {
        type: 'button',
        onClick: () => selection.setSelectedPaths(new Set([songs[0].path])),
      },
      `${label}-select`
    ),
    createElement(
      'button',
      { type: 'button', onClick: () => selection.toggleSelectionMode() },
      `${label}-mode`
    ),
    createElement(
      'button',
      { type: 'button', onClick: () => selection.setActiveIndex(2) },
      `${label}-active`
    )
  )
}

function SingleSelectionActivity({
  visible,
  songs,
  scroller,
}: {
  visible: boolean
  songs: Song[]
  scroller: HTMLDivElement
}) {
  return createElement(Activity, {
    mode: visible ? 'visible' : 'hidden',
    children: createElement(SelectionActivityProbe, { label: 'local', songs, scroller }),
  })
}

function TwoSelectionActivities({
  localVisible,
  songs,
  localScroller,
  likedScroller,
}: {
  localVisible: boolean
  songs: Song[]
  localScroller: HTMLDivElement
  likedScroller: HTMLDivElement
}) {
  return createElement(
    'div',
    null,
    createElement(Activity, {
      mode: localVisible ? 'visible' : 'hidden',
      children: createElement(SelectionActivityProbe, {
        label: 'local',
        songs,
        scroller: localScroller,
      }),
    }),
    createElement(Activity, {
      mode: localVisible ? 'hidden' : 'visible',
      children: createElement(SelectionActivityProbe, {
        label: 'liked',
        songs,
        scroller: likedScroller,
      }),
    })
  )
}

describe('useSongListSelection 与 Activity 恢复', () => {
  it('Activity 隐藏再显示且路径序列未变时，保留选区、多选模式与活动行', () => {
    const songs = makeSongs(3)
    const scroller = document.createElement('div')
    const { rerender } = render(
      createElement(SingleSelectionActivity, { visible: true, songs, scroller })
    )

    fireEvent.click(screen.getByText('local-select'))
    fireEvent.click(screen.getByText('local-mode'))
    fireEvent.click(screen.getByText('local-active'))
    expect(screen.getByTestId('local')).toHaveAttribute('data-selected', songs[0].path)
    expect(screen.getByTestId('local')).toHaveAttribute('data-mode', 'true')
    expect(screen.getByTestId('local')).toHaveAttribute('data-active', '2')

    rerender(createElement(SingleSelectionActivity, { visible: false, songs, scroller }))
    rerender(createElement(SingleSelectionActivity, { visible: true, songs, scroller }))

    expect(screen.getByTestId('local')).toHaveAttribute('data-selected', songs[0].path)
    expect(screen.getByTestId('local')).toHaveAttribute('data-mode', 'true')
    expect(screen.getByTestId('local')).toHaveAttribute('data-active', '2')
  })

  it('回顶事件只作用于当前可见视图，不影响已隐藏视图的选区与滚动位置', () => {
    const songs = makeSongs(3)
    const localScroller = document.createElement('div')
    const likedScroller = document.createElement('div')
    localScroller.scrollTop = 120
    likedScroller.scrollTop = 80
    const viewProps = { songs, localScroller, likedScroller }
    const { rerender } = render(
      createElement(TwoSelectionActivities, { ...viewProps, localVisible: true })
    )

    fireEvent.click(screen.getByText('local-select'))
    fireEvent.click(screen.getByText('local-mode'))
    fireEvent.click(screen.getByText('local-active'))
    rerender(createElement(TwoSelectionActivities, { ...viewProps, localVisible: false }))
    fireEvent.click(screen.getByText('liked-select'))
    fireEvent.click(screen.getByText('liked-active'))

    act(() => window.dispatchEvent(new Event(RESET_SONG_LIST_SCROLL_EVENT)))

    expect(screen.getByTestId('liked')).toHaveAttribute('data-selected', '')
    expect(screen.getByTestId('liked')).toHaveAttribute('data-active', '-1')
    expect(likedScroller.scrollTop).toBe(0)
    expect(screen.getByTestId('local')).toHaveAttribute('data-selected', songs[0].path)
    expect(screen.getByTestId('local')).toHaveAttribute('data-mode', 'true')
    expect(screen.getByTestId('local')).toHaveAttribute('data-active', '2')
    expect(localScroller.scrollTop).toBe(120)

    rerender(createElement(TwoSelectionActivities, { ...viewProps, localVisible: true }))
    act(() => window.dispatchEvent(new Event(RESET_SONG_LIST_SCROLL_EVENT)))

    expect(screen.getByTestId('local')).toHaveAttribute('data-selected', '')
    expect(screen.getByTestId('local')).toHaveAttribute('data-mode', 'false')
    expect(screen.getByTestId('local')).toHaveAttribute('data-active', '-1')
    expect(localScroller.scrollTop).toBe(0)
  })
})
