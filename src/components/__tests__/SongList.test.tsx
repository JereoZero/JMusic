import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Activity, createRef } from 'react'
import { render, act, screen, fireEvent, waitFor } from '../../test/utils'
import SongList, { type SongListHandle } from '../SongList'
import type { Song } from '../../types'
import { APP_CONFIG } from '../../config'
import { ViewActiveContext } from '../../app/viewActivity'

const { toastMock } = vi.hoisted(() => ({
  toastMock: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: toastMock }))

// setup.ts 里的 ResizeObserver 是 vi.fn 桩，afterEach 的 restoreAllMocks 会清掉它的实现；
// 表头滚动条补偿会 new ResizeObserver，这里换成一个稳定的空实现。
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

// 封面请求走 Tauri IPC，与滚动行为无关：桩掉以隔离无关的异步噪音
vi.mock('../../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api')>()
  const { withMockCoverApi } = await import('../../test/coverMocks')
  return withMockCoverApi(actual)
})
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

  it('「播放次数」表头可点击排序并显示方向箭头', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    const onPlayCountSort = vi.fn()

    const { rerender } = render(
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
        onPlayCountSort={onPlayCountSort}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: '播放次数' }))
    expect(onPlayCountSort).toHaveBeenCalledTimes(1)

    rerender(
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
        onPlayCountSort={onPlayCountSort}
        playCountSort="count-desc"
      />
    )
    const sortedButton = screen.getByRole('button', { name: /播放次数/ })
    expect(sortedButton).toHaveTextContent('↓')
    // 方向箭头必须脱离文档流定位在文字右侧，不能把「播放次数」字面重新居中挤动
    expect(sortedButton.querySelector('span.absolute')).toHaveTextContent('↓')
    expect(sortedButton.querySelector('span.whitespace-nowrap')).toHaveTextContent('播放次数')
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

  it('批量工具栏两行操作包含 喜欢/取消喜欢、隐藏/恢复 与 加入队列/加入歌单', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    const onBatchLike = vi.fn()
    const onBatchHide = vi.fn()
    const onBatchAdd = vi.fn()

    render(
      <SongList
        songs={makeSongs(3)}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
        onBatchLike={onBatchLike}
        onBatchHide={onBatchHide}
        onBatchAddToPlaylist={onBatchAdd}
      />
    )

    fireEvent.click(screen.getByRole('checkbox', { name: '选择「歌曲 0」' }))
    const toolbar = screen.getByRole('toolbar', { name: '批量操作' })
    expect(toolbar.style.gridTemplateColumns).toContain('40px')
    for (const name of ['加入队列', '加入歌单', '喜欢', '取消喜欢', '隐藏', '恢复']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
    fireEvent.click(screen.getByRole('button', { name: '取消喜欢' }))
    expect(onBatchLike).toHaveBeenCalledWith(['/music/song-0.mp3'], false)
    fireEvent.click(screen.getByRole('checkbox', { name: '选择「歌曲 0」' }))
    fireEvent.click(screen.getByRole('checkbox', { name: '选择「歌曲 1」' }))
    fireEvent.click(screen.getByRole('button', { name: '恢复' }))
    expect(onBatchHide).toHaveBeenCalledWith(['/music/song-0.mp3', '/music/song-1.mp3'], false)
  })

  it('批量加入播放队列后给出文字提示', () => {
    toastMock.mockClear()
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
    fireEvent.click(screen.getByRole('button', { name: '加入队列' }))
    expect(toastMock).toHaveBeenCalledWith('已将 1 首歌添加到播放队列')
  })

  it('勾选行显示弹入勾选标记；退出多选后工具条保留收拢态再卸载', async () => {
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
      />
    )

    fireEvent.click(screen.getByRole('button', { name: '批量选择歌曲' }))
    fireEvent.click(screen.getByRole('checkbox', { name: '选择「歌曲 0」' }))
    const selectedCheckbox = screen.getByRole('checkbox', { name: '取消选择「歌曲 0」' })
    expect(selectedCheckbox.querySelector('.song-select-check')).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '完成' }))
    const closingWrap = container.querySelector('.song-selection-toolbar-wrap')
    expect(closingWrap).not.toBeNull()
    expect(closingWrap).toHaveAttribute('data-state', 'closing')
    expect(screen.getByRole('toolbar', { name: '批量操作' })).toBeInTheDocument()

    await waitFor(() => {
      expect(container.querySelector('.song-selection-toolbar-wrap')).toBeNull()
    })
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

describe('SongList 批量选择增强', () => {
  it('支持全选、反选与清空选择，且清空后仍保留多选模式', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)

    render(
      <SongList
        songs={makeSongs(4)}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: '批量选择歌曲' }))
    fireEvent.click(screen.getByRole('button', { name: '全选' }))
    expect(screen.getByText('已选 4 首')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '反选' }))
    expect(screen.getByText('多选模式')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '全选' }))
    expect(screen.getByText('已选 4 首')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '清空选择' }))
    expect(screen.getByText('多选模式')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('checkbox', { name: '选择「歌曲 1」' }))
    fireEvent.click(screen.getByRole('button', { name: '反选' }))
    expect(screen.getByText('已选 3 首')).toBeInTheDocument()
  })
})

describe('SongList 正在播放定位与表头提示', () => {
  it('通过 ref.scrollToPath 定位到目标歌曲并高亮，找不到返回 false', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    const ref = createRef<SongListHandle>()
    const { container } = render(
      <SongList
        ref={ref}
        songs={makeSongs(SONG_COUNT)}
        currentSongPath="/music/song-1.mp3"
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
      />
    )
    expect(ref.current?.scrollToPath('/music/not-exist.mp3')).toBe(false)
    act(() => {
      expect(ref.current?.scrollToPath('/music/song-1.mp3')).toBe(true)
    })
    // 定位后请求滚动，并给目标行加上脉冲高亮
    expect(Element.prototype.scrollTo).toHaveBeenCalled()
    expect(container.querySelector('.song-locate-pulse')).not.toBeNull()
    expect(container.querySelector('.song-locate-pulse-alt')).not.toBeNull()
    // 连续定位同一首歌时切换高亮动画变体，确保脉冲能再次触发
    act(() => {
      expect(ref.current?.scrollToPath('/music/song-1.mp3')).toBe(true)
    })
    expect(container.querySelector('.song-locate-pulse')).not.toBeNull()
    expect(container.querySelector('.song-locate-pulse-alt')).toBeNull()
  })

  it('点击表头最右侧时长图标可触发时长排序，且不再显示更多排序栏', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    const onDurationSort = vi.fn()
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
        onDurationSort={onDurationSort}
      />
    )
    expect(screen.queryByText('更多排序')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '按歌曲时长排序' }))
    expect(onDurationSort).toHaveBeenCalledTimes(1)
  })

  it('表头图标列带有悬停文字提示', () => {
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
        onTitleSort={vi.fn()}
        onDurationSort={vi.fn()}
      />
    )
    const hints = screen.getAllByRole('tooltip').map((el) => el.textContent)
    expect(hints).toContain('添加到歌单')
    expect(hints).toContain('我喜欢')
    expect(hints).toContain('隐藏歌曲')
    expect(hints).toContain('歌曲时长 · 点击排序')
  })
})

describe('SongList 侧栏切换回到顶部', () => {
  it('收到重置滚动事件后回到顶部，不改变当前播放歌曲', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(VIEWPORT_HEIGHT)
    const { container } = render(
      <SongList
        songs={makeSongs(SONG_COUNT)}
        currentSongPath="/music/song-180.mp3"
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
      />
    )
    const scroller = container.querySelector<HTMLElement>('.overflow-y-auto')!
    act(() => {
      scroller.scrollTop = SCROLL_TOP
      scroller.dispatchEvent(new Event('scroll'))
    })
    expect(scroller.scrollTop).toBeGreaterThan(0)
    act(() => {
      window.dispatchEvent(new Event('jlocal:reset-song-list-scroll'))
    })
    expect(scroller.scrollTop).toBe(0)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200))
    })
  })
})

describe('SongList 常驻隐藏态', () => {
  const originalResizeObserver = globalThis.ResizeObserver
  let layoutWidth = 800
  let layoutHeight = VIEWPORT_HEIGHT
  let resizeObservers: ControlledResizeObserver[] = []

  class ControlledResizeObserver {
    active = true
    private readonly callback: ResizeObserverCallback

    constructor(callback: ResizeObserverCallback) {
      this.callback = callback
      resizeObservers.push(this)
    }

    observe() {}

    unobserve() {}

    disconnect() {
      this.active = false
    }

    trigger() {
      if (this.active) this.callback([], this as unknown as ResizeObserver)
    }
  }

  function emitResize() {
    for (const observer of resizeObservers.slice()) observer.trigger()
  }

  function renderList(active: boolean) {
    return (
      <ViewActiveContext.Provider value={active}>
        <SongList
          songs={makeSongs(SONG_COUNT)}
          currentSongPath={null}
          likedPaths={new Set()}
          hiddenPaths={new Set()}
          onPlay={vi.fn()}
          onToggleLike={vi.fn()}
          onToggleHidden={vi.fn()}
        />
      </ViewActiveContext.Provider>
    )
  }

  beforeEach(() => {
    layoutWidth = 800
    layoutHeight = VIEWPORT_HEIGHT
    resizeObservers = []
    globalThis.ResizeObserver = ControlledResizeObserver as unknown as typeof ResizeObserver
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => layoutWidth)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => layoutHeight)
  })

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver
  })

  it('隐藏期间收到 0 尺寸不丢失已渲染行，恢复并重新测量后仍停留在原滚动位置', async () => {
    const { container, rerender } = render(renderList(true))
    const scroller = container.querySelector<HTMLElement>('.overflow-y-auto')!
    act(() => {
      scroller.scrollTop = SCROLL_TOP
      scroller.dispatchEvent(new Event('scroll'))
    })

    const rowsBefore = renderedIndexes(container)
    expect(rowsBefore.length).toBeGreaterThan(5)
    expect(Math.min(...rowsBefore)).toBeGreaterThan(0)

    // 模拟 Activity 隐藏：display:none 使测量尺寸全为 0，并触发 ResizeObserver
    layoutWidth = 0
    layoutHeight = 0
    rerender(renderList(false))
    act(() => emitResize())

    expect(renderedIndexes(container)).toEqual(rowsBefore)

    // 恢复可见并重新测量：仍渲染原滚动位置附近的行，不跳回顶部或变空白
    layoutWidth = 800
    layoutHeight = VIEWPORT_HEIGHT
    rerender(renderList(true))
    act(() => emitResize())

    const rowsAfter = renderedIndexes(container)
    expect(rowsAfter.length).toBeGreaterThan(5)
    expect(Math.min(...rowsAfter)).toBeGreaterThan(0)

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200))
    })
  })

  it('Activity 隐藏再显示不会重跑初始回顶逻辑，保留原滚动位置', async () => {
    function ActivityList({ visible }: { visible: boolean }) {
      return (
        <ViewActiveContext.Provider value={visible}>
          <Activity mode={visible ? 'visible' : 'hidden'}>
            <SongList
              songs={makeSongs(SONG_COUNT)}
              currentSongPath={null}
              likedPaths={new Set()}
              hiddenPaths={new Set()}
              onPlay={vi.fn()}
              onToggleLike={vi.fn()}
              onToggleHidden={vi.fn()}
            />
          </Activity>
        </ViewActiveContext.Provider>
      )
    }

    const { container, rerender } = render(<ActivityList visible />)
    const scroller = container.querySelector<HTMLElement>('.overflow-y-auto')!
    expect(scroller.scrollTop).toBe(0)

    act(() => {
      scroller.scrollTop = SCROLL_TOP
      scroller.dispatchEvent(new Event('scroll'))
    })
    expect(scroller.scrollTop).toBe(SCROLL_TOP)

    rerender(<ActivityList visible={false} />)
    layoutWidth = 0
    layoutHeight = 0
    act(() => emitResize())

    layoutWidth = 800
    layoutHeight = VIEWPORT_HEIGHT
    rerender(<ActivityList visible />)
    act(() => emitResize())

    expect(container.querySelector<HTMLElement>('.overflow-y-auto')).toBe(scroller)
    expect(scroller.scrollTop).toBe(SCROLL_TOP)
    expect(Math.min(...renderedIndexes(container))).toBeGreaterThan(0)

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200))
    })
  })
})

describe('SongList 冷启动骨架屏交叉淡入', () => {
  it('加载中显示骨架，数据就绪后真实列表立即挂载并保留短暂骨架浮层淡出', async () => {
    const { container, rerender } = render(
      <SongList
        songs={[]}
        isLoading
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
      />
    )
    expect(container.querySelector('.skeleton')).not.toBeNull()
    expect(container.querySelector('.skeleton-crossfade-overlay')).toBeNull()

    rerender(
      <SongList
        songs={makeSongs(2)}
        isLoading={false}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
      />
    )
    expect(container.querySelector('.skeleton-crossfade-in')).not.toBeNull()
    expect(container.querySelector('.skeleton-crossfade-overlay')).not.toBeNull()
    expect(container.querySelector('[data-song-list]')).not.toBeNull()

    await waitFor(
      () => {
        expect(container.querySelector('.skeleton-crossfade-overlay')).toBeNull()
      },
      { timeout: 1200 }
    )
    expect(container.querySelector('.skeleton-crossfade-in')).toBeNull()
  })
})

describe('SongList 列表移除退场与重排', () => {
  it('移除歌曲时保留原位 ghost 行短暂淡出，随后自动清理', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(VIEWPORT_HEIGHT)
    const onPlay = vi.fn()
    const onToggleLike = vi.fn()
    const onToggleHidden = vi.fn()
    const renderList = (songs: Song[]) => (
      <SongList
        songs={songs}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={onPlay}
        onToggleLike={onToggleLike}
        onToggleHidden={onToggleHidden}
      />
    )

    const { container, rerender } = render(renderList(makeSongs(4)))
    expect(container.querySelectorAll('[data-song-removal-ghost]')).toHaveLength(0)

    rerender(renderList(makeSongs(4).filter((_, index) => index !== 1)))

    await waitFor(() => {
      expect(container.querySelectorAll('[data-song-removal-ghost]')).toHaveLength(1)
    })
    const ghost = container.querySelector<HTMLElement>('[data-song-removal-ghost]')
    expect(ghost?.textContent).toContain('歌曲 1')
    expect(ghost?.querySelector('.song-row-remove-ghost-inner')).not.toBeNull()

    await waitFor(
      () => {
        expect(container.querySelectorAll('[data-song-removal-ghost]')).toHaveLength(0)
      },
      { timeout: 1200 }
    )
  })

  it('移除后其余可见行用一次性 WAAPI FLIP 从旧位置补间到新位置', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(VIEWPORT_HEIGHT)
    const animateMock = vi.fn((_keyframes: Keyframe[], _options?: KeyframeAnimationOptions) => ({
      addEventListener: vi.fn(),
      cancel: vi.fn(),
    }))
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: animateMock,
    })
    try {
      const renderList = (songs: Song[]) => (
        <SongList
          songs={songs}
          currentSongPath={null}
          likedPaths={new Set()}
          hiddenPaths={new Set()}
          onPlay={vi.fn()}
          onToggleLike={vi.fn()}
          onToggleHidden={vi.fn()}
        />
      )
      const { rerender } = render(renderList(makeSongs(4)))
      animateMock.mockClear()
      rerender(renderList(makeSongs(4).filter((_, index) => index !== 0)))

      await waitFor(() => {
        expect(animateMock).toHaveBeenCalled()
      })
      const keyframes = animateMock.mock.calls[0][0]
      expect(keyframes[0].transform).toMatch(/translateY\(/)
      const options = animateMock.mock.calls[0][1]
      expect(options?.duration).toBe(180)
      expect(options?.easing).toBe('cubic-bezier(0.22, 1, 0.36, 1)')
    } finally {
      delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate
    }
  })
})
