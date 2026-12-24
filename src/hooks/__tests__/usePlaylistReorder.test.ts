import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { usePlaylistReorder } from '../usePlaylistReorder'
import type { VirtualCoverGridHandle } from '../../components/VirtualCoverGrid'
import type { PlaylistSummary } from '../../types'

function makePlaylist(id: string, name: string): PlaylistSummary {
  return { id, name, song_count: 0, cover_path: null }
}

const FOUR: PlaylistSummary[] = [
  makePlaylist('p1', '通勤'),
  makePlaylist('p2', '夜跑'),
  makePlaylist('p3', '学习'),
  makePlaylist('p4', '睡前'),
]

function makeGridHandle(slotIndex: number): VirtualCoverGridHandle {
  return {
    scrollToKey: vi.fn(),
    scrollToIndex: vi.fn(),
    getScrollElement: () => null,
    getSlotIndexAtPoint: vi.fn(() => slotIndex),
  }
}

type HookResult = ReturnType<typeof usePlaylistReorder>

interface SetupResult {
  result: { current: HookResult }
  reorderPlaylists: ReturnType<typeof vi.fn>
  cardEls: Map<string, HTMLElement>
}

function dispatchPointer(
  target: EventTarget,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  clientX: number,
  clientY: number
) {
  act(() => {
    target.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY, button: 0 })
    )
  })
}

async function setup(options?: {
  playlists?: PlaylistSummary[]
  filteredPlaylists?: PlaylistSummary[]
  searchQuery?: string
  slotIndex?: number
}): Promise<SetupResult> {
  const playlists = options?.playlists ?? FOUR
  const reorderPlaylists = vi.fn().mockResolvedValue(undefined)
  const gridRef: { current: VirtualCoverGridHandle | null } = {
    current: makeGridHandle(options?.slotIndex ?? 2),
  }
  const cardEls = new Map<string, HTMLElement>()
  for (const playlist of playlists) {
    const el = document.createElement('div')
    el.setAttribute('data-playlist-id', playlist.id)
    document.body.appendChild(el)
    cardEls.set(playlist.id, el)
  }
  const { result } = renderHook<HookResult, unknown>(() =>
    usePlaylistReorder({
      playlists,
      filteredPlaylists: options?.filteredPlaylists ?? playlists,
      searchQuery: options?.searchQuery ?? '',
      reorderPlaylists,
      gridRef: gridRef as RefObject<VirtualCoverGridHandle | null>,
    })
  )
  return { result, reorderPlaylists, cardEls }
}

describe('usePlaylistReorder', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('拖拽超过阈值后松手：按预览顺序调用 reorderPlaylists', async () => {
    const { result, reorderPlaylists, cardEls } = await setup({ slotIndex: 2 })
    expect(result.current.canReorderPlaylists).toBe(true)

    const card = cardEls.get('p1') as HTMLElement
    const downEvent = new MouseEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      clientX: 10,
      clientY: 10,
      button: 0,
    })
    card.dispatchEvent(downEvent)
    act(() => {
      result.current.handlePlaylistReorderPointerDown(
        FOUR[0],
        downEvent as unknown as ReactPointerEvent<HTMLElement>
      )
    })

    dispatchPointer(window, 'pointermove', 382, 20)
    expect(result.current.dragState).not.toBeNull()

    dispatchPointer(window, 'pointerup', 382, 20)

    expect(reorderPlaylists).toHaveBeenCalledWith(['p2', 'p3', 'p1', 'p4'])
    expect(result.current.dragState).toBeNull()
  })

  it('位移小于 6px 阈值：不进入拖拽、不触发排序', async () => {
    const { result, reorderPlaylists, cardEls } = await setup()
    const card = cardEls.get('p1') as HTMLElement
    const downEvent = new MouseEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      clientX: 10,
      clientY: 10,
      button: 0,
    })
    card.dispatchEvent(downEvent)
    act(() => {
      result.current.handlePlaylistReorderPointerDown(
        FOUR[0],
        downEvent as unknown as ReactPointerEvent<HTMLElement>
      )
    })

    dispatchPointer(window, 'pointermove', 12, 11)
    dispatchPointer(window, 'pointerup', 12, 11)

    expect(reorderPlaylists).not.toHaveBeenCalled()
    expect(result.current.dragState).toBeNull()
  })

  it('拖动中按 Esc 取消：不持久化，预览卡与提示收起', async () => {
    const { result, reorderPlaylists, cardEls } = await setup()
    const card = cardEls.get('p1') as HTMLElement
    const downEvent = new MouseEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      clientX: 10,
      clientY: 10,
      button: 0,
    })
    card.dispatchEvent(downEvent)
    act(() => {
      result.current.handlePlaylistReorderPointerDown(
        FOUR[0],
        downEvent as unknown as ReactPointerEvent<HTMLElement>
      )
    })

    dispatchPointer(window, 'pointermove', 382, 20)
    expect(result.current.dragState).not.toBeNull()

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })

    expect(reorderPlaylists).not.toHaveBeenCalled()
    expect(result.current.dragState).toBeNull()

    // Esc 后还会等这次 pointerup 再吞补发 click，补齐释放监听
    dispatchPointer(window, 'pointerup', 382, 20)
  })

  it('松手后的补发 click 被抑制，不会冒泡触发卡片点击', async () => {
    const { result, reorderPlaylists, cardEls } = await setup()
    const card = cardEls.get('p1') as HTMLElement
    const downEvent = new MouseEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      clientX: 10,
      clientY: 10,
      button: 0,
    })
    card.dispatchEvent(downEvent)
    act(() => {
      result.current.handlePlaylistReorderPointerDown(
        FOUR[0],
        downEvent as unknown as ReactPointerEvent<HTMLElement>
      )
    })

    dispatchPointer(window, 'pointermove', 382, 20)
    dispatchPointer(window, 'pointerup', 382, 20)
    expect(reorderPlaylists).toHaveBeenCalledTimes(1)

    const cardClickSpy = vi.fn()
    card.addEventListener('click', cardClickSpy)
    act(() => {
      card.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 382, clientY: 20 })
      )
    })
    // 捕获阶段被 stopPropagation，卡片上的冒泡监听不会执行
    expect(cardClickSpy).not.toHaveBeenCalled()
    card.removeEventListener('click', cardClickSpy)
  })

  it('右键前移 / 后移一位：正常移动并持久化，边界位置不调用', async () => {
    const { result, reorderPlaylists } = await setup()

    await act(async () => {
      await result.current.movePlaylistBy(FOUR[1], -1)
    })
    expect(reorderPlaylists).toHaveBeenLastCalledWith(['p2', 'p1', 'p3', 'p4'])

    await act(async () => {
      await result.current.movePlaylistBy(FOUR[0], 1)
    })
    expect(reorderPlaylists).toHaveBeenLastCalledWith(['p2', 'p1', 'p3', 'p4'])

    // 第一位前移、最后一位后移：越界不调用
    reorderPlaylists.mockClear()
    await act(async () => {
      await result.current.movePlaylistBy(FOUR[0], -1)
      await result.current.movePlaylistBy(FOUR[3], 1)
    })
    expect(reorderPlaylists).not.toHaveBeenCalled()
  })

  it('搜索过滤后 / 仅一个歌单时禁用拖拽排序', async () => {
    const filtered = FOUR.slice(0, 1)
    const { result, reorderPlaylists, cardEls } = await setup({
      filteredPlaylists: filtered,
      searchQuery: '通勤',
    })
    expect(result.current.canReorderPlaylists).toBe(false)

    const card = cardEls.get('p1') as HTMLElement
    const downEvent = new MouseEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      clientX: 10,
      clientY: 10,
      button: 0,
    })
    card.dispatchEvent(downEvent)
    act(() => {
      result.current.handlePlaylistReorderPointerDown(
        FOUR[0],
        downEvent as unknown as ReactPointerEvent<HTMLElement>
      )
    })
    dispatchPointer(window, 'pointermove', 382, 20)
    dispatchPointer(window, 'pointerup', 382, 20)
    expect(reorderPlaylists).not.toHaveBeenCalled()
    expect(result.current.dragState).toBeNull()

    // 仅一个歌单同样禁用
    const single = await setup({ playlists: [FOUR[0]] })
    expect(single.result.current.canReorderPlaylists).toBe(false)
  })
})
