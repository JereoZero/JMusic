import { describe, it, expect, vi } from 'vitest'
import { render, act } from '../../test/utils'
import SongList from '../SongList'
import type { Song } from '../../types'
import { APP_CONFIG } from '../../config'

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
})
