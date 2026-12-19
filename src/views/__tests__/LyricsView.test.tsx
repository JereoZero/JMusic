import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor, act, fireEvent } from '../../test/utils'
import LyricsView from '../LyricsView'
import { CLOSE_LYRICS_EVENT } from '../../hooks'
import { useEntityNavStore } from '../../stores/entityNavStore'
import { albumKeyOfSong } from '../../utils/albums'
import { artistKeyOfName } from '../../utils/artists'
import type { Song } from '../../types'

const { mockSong, mockTogglePlay } = vi.hoisted(() => ({
  mockTogglePlay: vi.fn(),
  mockSong: {
    id: '1',
    title: 'Test Song',
    artist: 'Test Artist',
    album: 'Test Album',
    duration: 180,
    path: '/test/song.mp3',
    created_at: '2024-01-01T00:00:00Z',
  } as Song,
}))

vi.mock('../../stores/playerStore', () => {
  const storeState = {
    currentSong: mockSong,
    currentTime: 0,
    isPlaying: true,
    seek: vi.fn(),
    togglePlay: mockTogglePlay,
  }
  // 模拟 Zustand store 的调用签名 + subscribe（LyricsView 用 store.subscribe 订阅 currentTime）
  const usePlayerStore = Object.assign(
    vi.fn((selector?: (s: typeof storeState) => unknown) => {
      return selector ? selector(storeState) : storeState
    }),
    {
      subscribe: vi.fn(() => vi.fn()),
      getState: () => storeState,
      setState: vi.fn(),
    }
  )
  return { usePlayerStore }
})

vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
}))

// LyricsView 用的是 `import api from '../api'`（default 导出），mock 这条路径。
// 用普通函数而非 vi.fn().mockResolvedValue：setup.ts 的 afterEach 有 vi.restoreAllMocks()，
// 会清掉 vi.fn 的实现（此前靠已删除的 mock-api 兜底数据掩盖了这一问题）。
vi.mock('../../api', () => ({
  default: {
    getLyrics: () =>
      Promise.resolve({
        type: 'embedded' as const,
        content: `[00:00.00]这是第一句歌词
[00:05.00]这是第二句歌词`,
      }),
  },
}))

describe('LyricsView', () => {
  it('应该显示歌曲信息', async () => {
    render(<LyricsView onClose={() => {}} />)

    expect(screen.getByText('Test Song')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '查看专辑 Test Album' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '查看歌手 Test Artist' })).toBeInTheDocument()

    // 等待异步歌词加载完成（getLyrics mock 返回歌词内容），flush 状态更新避免 act() 警告
    await waitFor(() => {
      expect(screen.getByText('这是第一句歌词')).toBeInTheDocument()
    })
  })

  it('点击大封面按钮切换播放/暂停，且不会被窗口拖动劫持', async () => {
    mockTogglePlay.mockClear()
    render(<LyricsView onClose={() => {}} />)

    // 封面是真正的 button 并带 data-no-drag：不会被 useDragRegion 当成窗口拖动吞掉点击
    const coverBtn = screen.getByRole('button', { name: '暂停' })
    expect(coverBtn.tagName).toBe('BUTTON')
    expect(coverBtn).toHaveAttribute('data-no-drag')
    expect(coverBtn.style.transition).toContain('transform')

    fireEvent.click(coverBtn)
    await waitFor(() => expect(mockTogglePlay).toHaveBeenCalledTimes(1))
  })

  it('右键歌词区可调节字号并持久化，Esc 先关闭浮层而不退出歌词页', async () => {
    localStorage.removeItem('jlocal:lyrics-font-size')
    const onClose = vi.fn()
    render(<LyricsView onClose={onClose} />)

    const secondLine = await screen.findByText('这是第二句歌词')
    const row = secondLine.closest('[data-line-index]') as HTMLElement
    expect(row.style.fontSize).toBe('24px')

    fireEvent.contextMenu(row)
    expect(screen.getByRole('dialog', { name: '歌词字号调整' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '增大歌词字号' }))
    expect(row.style.fontSize).toBe('26px')
    expect(localStorage.getItem('jlocal:lyrics-font-size')).toBe('26')

    fireEvent.click(screen.getByRole('button', { name: '重置' }))
    expect(row.style.fontSize).toBe('24px')

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(screen.queryByRole('dialog', { name: '歌词字号调整' })).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    localStorage.removeItem('jlocal:lyrics-font-size')
  })

  it('点击全屏歌词进入沉浸模式，右上角按钮可退回正常模式且不影响歌词', async () => {
    const onClose = vi.fn()
    render(<LyricsView onClose={onClose} />)

    expect(document.querySelector('[data-lyrics-mode="normal"]')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
    await waitFor(() => {
      expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
    })

    // 沉浸模式：右上角只剩退出全屏键，歌词仍然渲染
    expect(screen.getByRole('button', { name: '退出全屏歌词' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '关闭歌词' })).not.toBeInTheDocument()
    expect(screen.getByText('这是第一句歌词')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '放大歌词' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '退出全屏歌词' }))
    await waitFor(
      () => {
        expect(document.querySelector('[data-lyrics-mode="normal"]')).toBeInTheDocument()
      },
      { timeout: 1500 }
    )
    expect(screen.getByRole('button', { name: '全屏歌词' })).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('沉浸模式按 Esc 先退出全屏，不直接关闭歌词页', async () => {
    const onClose = vi.fn()
    render(<LyricsView onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
    await waitFor(() => {
      expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
    })

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    await waitFor(
      () => {
        expect(document.querySelector('[data-lyrics-mode="normal"]')).toBeInTheDocument()
      },
      { timeout: 1500 }
    )
    expect(onClose).not.toHaveBeenCalled()
  })

  it('点击歌手 / 专辑名跳转到对应详情，沉浸模式同样可点', async () => {
    useEntityNavStore.setState({ request: null })
    render(<LyricsView onClose={() => {}} />)
    await screen.findByText('这是第一句歌词')

    fireEvent.click(screen.getByRole('button', { name: '查看专辑 Test Album' }))
    expect(useEntityNavStore.getState().request).toEqual({
      type: 'album',
      key: albumKeyOfSong(mockSong),
    })

    fireEvent.click(screen.getByRole('button', { name: '查看歌手 Test Artist' }))
    expect(useEntityNavStore.getState().request).toEqual({
      type: 'artist',
      key: artistKeyOfName('Test Artist'),
    })

    fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
    await waitFor(() => {
      expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 Test Artist' }))
    expect(useEntityNavStore.getState().request).toEqual({
      type: 'artist',
      key: artistKeyOfName('Test Artist'),
    })
    fireEvent.click(screen.getByRole('button', { name: '查看专辑 Test Album' }))
    expect(useEntityNavStore.getState().request).toEqual({
      type: 'album',
      key: albumKeyOfSong(mockSong),
    })
    useEntityNavStore.setState({ request: null })
  })

  it('歌词页的减号 / 加号直接调整字号并持久化', async () => {
    localStorage.removeItem('jlocal:lyrics-font-size')
    render(<LyricsView onClose={() => {}} />)
    const secondLine = await screen.findByText('这是第二句歌词')
    const row = secondLine.closest('[data-line-index]') as HTMLElement
    expect(row.style.fontSize).toBe('24px')

    fireEvent.click(screen.getByRole('button', { name: '放大歌词' }))
    expect(row.style.fontSize).toBe('26px')
    expect(localStorage.getItem('jlocal:lyrics-font-size')).toBe('26')

    fireEvent.click(screen.getByRole('button', { name: '缩小歌词' }))
    expect(row.style.fontSize).toBe('24px')
    expect(localStorage.getItem('jlocal:lyrics-font-size')).toBe('24')
    localStorage.removeItem('jlocal:lyrics-font-size')
  })

  it('应该显示歌词加载状态', async () => {
    render(<LyricsView onClose={() => {}} />)

    await waitFor(() => {
      expect(screen.getByText(/加载歌词中|这是第一句歌词/)).toBeInTheDocument()
    })
  })

  it('放大歌词右下角可在原版 / Win 版之间切换并持久化，切换后歌词与退出仍正常', async () => {
    mockTogglePlay.mockClear()
    localStorage.removeItem('jlocal:lyrics-immersive-style')
    try {
      render(<LyricsView onClose={() => {}} />)
      await screen.findByText('这是第一句歌词')

      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
      })

      // 默认（jsdom 非 Windows 平台）为原版，切换组与加减按钮相邻
      expect(document.querySelector('[data-lyrics-style="classic"]')).toBeInTheDocument()
      expect(screen.getByRole('group', { name: '放大歌词界面风格' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '放大歌词' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '缩小歌词' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '切换到原版歌词界面' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
      expect(screen.getByRole('button', { name: '切换到 Windows 适配歌词界面' })).toHaveAttribute(
        'aria-pressed',
        'false'
      )

      // 切到 Windows 适配版：布局替换，歌词 / 播放 / 退出仍然可用
      fireEvent.click(screen.getByRole('button', { name: '切换到 Windows 适配歌词界面' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="windows"]')).toBeInTheDocument()
      })
      expect(document.querySelector('[data-lyrics-style="classic"]')).not.toBeInTheDocument()
      expect(screen.getByRole('group', { name: '放大歌词界面风格' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '放大歌词' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '退出全屏歌词' })).toBeInTheDocument()
      expect(screen.getAllByText('这是第一句歌词').length).toBeGreaterThan(0)
      expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('windows')

      fireEvent.click(screen.getByRole('button', { name: '暂停' }))
      await waitFor(() => expect(mockTogglePlay).toHaveBeenCalledTimes(1))

      // 再切回原版
      fireEvent.click(screen.getByRole('button', { name: '切换到原版歌词界面' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="classic"]')).toBeInTheDocument()
      })
      expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('classic')
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it('会恢复上次选择的 Windows 放大歌词界面风格', async () => {
    localStorage.setItem('jlocal:lyrics-immersive-style', 'windows')
    try {
      render(<LyricsView onClose={() => {}} />)
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="windows"]')).toBeInTheDocument()
      })
      expect(screen.getByRole('button', { name: '切换到 Windows 适配歌词界面' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
      expect(screen.getByRole('button', { name: '查看专辑 Test Album' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '查看歌手 Test Artist' })).toBeInTheDocument()
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it('收到外部关闭事件后先播退场动画再回调 onClose', async () => {
    const onClose = vi.fn()
    render(<LyricsView onClose={onClose} />)

    act(() => {
      window.dispatchEvent(new Event(CLOSE_LYRICS_EVENT))
    })

    // 退场是 200ms 淡出：事件刚派发时还不该卸载
    expect(onClose).not.toHaveBeenCalled()
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1), { timeout: 1500 })
  })
})
