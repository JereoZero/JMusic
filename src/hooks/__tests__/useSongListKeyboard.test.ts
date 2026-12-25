import { describe, it, expect, vi } from 'vitest'
import type { RefObject as ReactRefObject } from 'react'
import { renderHook, act } from '@testing-library/react'
import type { Song } from '../../types'
import { useSongListSelection } from '../useSongListSelection'
import { useSongListKeyboard } from '../useSongListKeyboard'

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

function keyEvent(
  key: string,
  overrides: Partial<{ shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }> = {}
) {
  return {
    key,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    ...overrides,
  } as unknown as React.KeyboardEvent<HTMLDivElement>
}

function setup(initial: Song[]) {
  const songsRef = { current: initial } as ReactRefObject<Song[]>
  const scrollerRef = { current: null } as ReactRefObject<HTMLDivElement | null>
  const onPlay = vi.fn()
  const virtualizer = { scrollToIndex: vi.fn() }
  const selection = renderHook(() =>
    useSongListSelection({ songs: initial, songsRef, scrollerRef, onPlay })
  )
  const keyboard = renderHook(() =>
    useSongListKeyboard({
      songsRef,
      activeIndexRef: selection.result.current.activeIndexRef,
      setActiveIndex: selection.result.current.setActiveIndex,
      lastSelectedIndexRef: selection.result.current.lastSelectedIndexRef,
      selectedPathsRef: selection.result.current.selectedPathsRef,
      scrollerRef,
      virtualizer: virtualizer as never,
      onPlay,
      onBatchRemoveFromPlaylist: undefined,
      setSelectedPaths: selection.result.current.setSelectedPaths,
    })
  )
  return { sel: selection.result, kb: keyboard.result, virtualizer, onPlay }
}

describe('useSongListKeyboard 方向导航', () => {
  it('ArrowDown 从首行向下移动并滚动到对应行', () => {
    const songs = makeSongs(5)
    const { sel, kb, virtualizer } = setup(songs)

    act(() => kb.current.handleListKeyDown(keyEvent('ArrowDown')))
    expect(sel.current.activeIndex).toBe(0)
    expect(virtualizer.scrollToIndex).toHaveBeenCalledWith(0, { align: 'auto' })

    act(() => kb.current.handleListKeyDown(keyEvent('ArrowDown')))
    expect(sel.current.activeIndex).toBe(1)
    expect(virtualizer.scrollToIndex).toHaveBeenCalledWith(1, { align: 'auto' })
  })

  it('Home 跳到首行，End 跳到末行', () => {
    const songs = makeSongs(5)
    const { sel, kb } = setup(songs)
    act(() => kb.current.handleListKeyDown(keyEvent('ArrowDown')))
    act(() => kb.current.handleListKeyDown(keyEvent('ArrowDown')))
    expect(sel.current.activeIndex).toBe(1)

    act(() => kb.current.handleListKeyDown(keyEvent('Home')))
    expect(sel.current.activeIndex).toBe(0)

    act(() => kb.current.handleListKeyDown(keyEvent('End')))
    expect(sel.current.activeIndex).toBe(4)
  })
})

describe('useSongListKeyboard 播放与全选', () => {
  it('Enter 播放当前活动行歌曲', () => {
    const songs = makeSongs(3)
    const { sel, kb, onPlay } = setup(songs)
    act(() => kb.current.handleListKeyDown(keyEvent('ArrowDown')))
    act(() => kb.current.handleListKeyDown(keyEvent('Enter')))
    expect(onPlay).toHaveBeenCalledWith(songs[0])
  })

  it('Cmd/Ctrl+A 全选当前列表', () => {
    const songs = makeSongs(3)
    const { sel, kb } = setup(songs)
    act(() => kb.current.handleListKeyDown(keyEvent('a', { metaKey: true })))
    expect(sel.current.selectedPaths.size).toBe(3)
  })
})

describe('useSongListKeyboard Shift 扩展选择', () => {
  it('Shift+ArrowDown 从锚点向下扩展选区', () => {
    const songs = makeSongs(5)
    const { sel, kb } = setup(songs)

    act(() => kb.current.handleListKeyDown(keyEvent('ArrowDown')))
    act(() => kb.current.handleListKeyDown(keyEvent('ArrowDown', { shiftKey: true })))

    expect(sel.current.activeIndex).toBe(1)
    expect(Array.from(sel.current.selectedPaths)).toEqual([songs[0].path, songs[1].path])
  })
})
