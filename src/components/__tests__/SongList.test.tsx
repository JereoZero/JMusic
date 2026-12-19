import { describe, it, expect, vi } from 'vitest'
import { render, act, screen, fireEvent } from '../../test/utils'
import SongList from '../SongList'
import type { Song } from '../../types'
import { APP_CONFIG } from '../../config'

// setup.ts 里的 ResizeObserver 是 vi.fn 桩，afterEach 的 restoreAllMocks 会清掉它的实现；
// 表头滚动条补偿会 new ResizeObserver，这里换成一个稳定的空实现。
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

// 封面请求走 Tauri IPC，与滚动行为无关：桩掉以隔离无关的异步噪音
vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
  prefetchCovers: vi.fn(),
}))

const SONG_COUNT = 200
const VIEWPORT_HEIGHT = 600
const SCROLL_TOP = 5000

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

function renderedIndexes(container: HTMLElement): number[] {
  return Array.from(container.querySelectorAll('[data-index]')).map((el) =>
    Number(el.getAttribute('data-index'))
  )
}

describe('SongList 虚拟列表', () => {
  it('滚动内层容器后应渲染新的可见行', async () => {
    // jsdom 不做布局，offsetHeight 恒为 0；虚拟列表要求 outerSize > 0 才计算可见区间
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(VIEWPORT_HEIGHT)

    const { container } = render(
      <SongList
        songs={makeSongs(SONG_COUNT)}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
      />
    )

    const scroller = container.querySelector<HTMLElement>('.overflow-y-auto')
    expect(scroller).not.toBeNull()

    const before = renderedIndexes(container)
    expect(before[0]).toBe(0)
    expect(before.length).toBeLessThan(SONG_COUNT)

    // 真正滚动的是内层 flex-1 overflow-y-auto 容器：scroll 事件不冒泡，
    // 虚拟列表若绑在外层 overflow-hidden 上就收不到任何滚动，长列表滚动后全是空白。
    act(() => {
      scroller!.scrollTop = SCROLL_TOP
      scroller!.dispatchEvent(new Event('scroll'))
    })

    const after = renderedIndexes(container)
    const firstVisible = Math.floor(SCROLL_TOP / APP_CONFIG.ui.songItemHeight)
    expect(after).not.toContain(0)
    expect(Math.min(...after)).toBeGreaterThan(firstVisible / 2)
    expect(Math.max(...after)).toBeGreaterThanOrEqual(firstVisible)

    // 让 isScrolling 的防抖复位在挂载期间跑完，避免卸载后异步更新
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200))
    })
  })

  it('滚动条占用宽度时，表头右侧补等宽内边距以对齐右侧操作列', () => {
    // 模拟滚动容器出现 10px 滚动条：offsetWidth 含滚动条、clientWidth 不含
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(790)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)

    const { container } = render(
      <SongList
        songs={makeSongs(5)}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
      />
    )

    const header = container.querySelector<HTMLElement>('.eyebrow')
    expect(header?.style.paddingRight).toBe('calc(10px + 1.5rem)')
  })

  it('没有滚动条时表头不额外补偿右内边距', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)

    const { container } = render(
      <SongList
        songs={makeSongs(5)}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
      />
    )

    const header = container.querySelector<HTMLElement>('.eyebrow')
    expect(header?.style.paddingRight).toBe('calc(0px + 1.5rem)')
  })
})

describe('SongList 排序表头', () => {
  it('表头提供独立的「歌手名」排序按钮并触发回调', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    const onArtistSort = vi.fn()

    render(
      <SongList
        songs={makeSongs(3)}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
        onTitleSort={vi.fn()}
        onArtistSort={onArtistSort}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: '歌手名' }))
    expect(onArtistSort).toHaveBeenCalledTimes(1)
  })
})

describe('SongList 播放次数列', () => {
  it('只在开启 showPlayCount 时显示「播放次数」表头与每行次数', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)

    const { container } = render(
      <SongList
        songs={makeSongs(3)}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
        playCounts={new Map([['/music/song-0.mp3', 7]])}
        showPlayCount
      />
    )

    expect(screen.getByText('播放次数')).toBeInTheDocument()
    expect(screen.getByTitle('已播放 7 次')).toHaveTextContent('7')
    expect(screen.getAllByTitle('已播放 0 次').length).toBeGreaterThanOrEqual(1)
    // 表头 + 行共用的网格列数正确（播放次数列 76px）
    expect(container.querySelector('.eyebrow')?.textContent).toContain('播放次数')
  })

  it('未开启 showPlayCount 时不渲染播放次数列', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)

    render(
      <SongList
        songs={makeSongs(2)}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
      />
    )

    expect(screen.queryByText('播放次数')).toBeNull()
  })
})

describe('SongList 批量选择', () => {
  it('点击「多选」进入多选模式：整行点击勾选，再批量加入歌单', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)

    const onPlay = vi.fn()
    const onBatchAdd = vi.fn()
    render(
      <SongList
        songs={makeSongs(5)}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={onPlay}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
        onBatchAddToPlaylist={onBatchAdd}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: '批量选择歌曲' }))
    expect(screen.getByText('多选模式')).toBeInTheDocument()

    // 多选模式下整行点击 = 勾选，不会触发播放
    fireEvent.click(screen.getByText('歌曲 0'))
    fireEvent.click(screen.getByText('歌曲 1'))
    expect(onPlay).not.toHaveBeenCalled()
    expect(screen.getByText('已选 2 首')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '加入歌单' }))
    expect(onBatchAdd).toHaveBeenCalledTimes(1)
    expect(onBatchAdd.mock.calls[0][0]).toEqual(['/music/song-0.mp3', '/music/song-1.mp3'])
    expect(onBatchAdd.mock.calls[0][1]).toEqual(
      expect.objectContaining({ left: expect.any(Number), top: expect.any(Number) })
    )
  })

  it('非多选模式下，行首复选框也能直接勾选多首', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)

    render(
      <SongList
        songs={makeSongs(3)}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
      />
    )

    fireEvent.click(screen.getByRole('checkbox', { name: '选择「歌曲 0」' }))
    fireEvent.click(screen.getByRole('checkbox', { name: '选择「歌曲 2」' }))
    expect(screen.getByText('已选 2 首')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: '取消选择「歌曲 0」' })).toHaveAttribute(
      'aria-checked',
      'true'
    )
  })
})
