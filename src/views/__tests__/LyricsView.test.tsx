import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act, fireEvent } from '../../test/utils'
import LyricsView from '../LyricsView'
import { CLOSE_LYRICS_EVENT } from '../../hooks'
import { useEntityNavStore } from '../../stores/entityNavStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerSettingsStore, usePlayQueueStore } from '../../stores/playQueueStore'
import { useCoverStore } from '../../stores/coverStore'
import { __resetAlbumSurfaceChannelForTests } from '../../hooks/albumSurfaceChannel'
import { useBackgroundStore } from '../../stores/backgroundStore'
import { albumKeyOfSong } from '../../utils/albums'
import { artistKeyOfName } from '../../utils/artists'
import type { Song } from '../../types'
import { loadLyricSource, resetLyricsCacheForTests } from '../../utils/lyricsCache'
import { resetParsedLyricsCacheForTests } from '../../utils/lyricsParser'
import { IS_PRO_EDITION } from '../../config/edition'

const { mockSong, mockTogglePlay, mockLyricsState, mockCoverState, mockPlayerStoreState } =
  vi.hoisted(() => {
    const mockSong = {
      id: '1',
      title: 'Test Song',
      artist: 'Test Artist',
      album: 'Test Album',
      duration: 180,
      path: '/test/song.mp3',
      created_at: '2024-01-01T00:00:00Z',
    } as Song
    const mockTogglePlay = vi.fn()
    const mockLyricsState = {
      content: '[00:00.00]这是第一句歌词\n[00:05.00]这是第二句歌词',
    }
    const mockCoverState = {
      cover: null as string | null,
      isLoading: false,
      isSettled: true,
    }
    const mockPlayerStoreState = {
      currentSong: mockSong,
      currentTime: 0,
      isPlaying: true,
      seek: vi.fn(),
      togglePlay: mockTogglePlay,
      producerMode: false,
      setProducerMode: vi.fn(),
    }
    return { mockSong, mockTogglePlay, mockLyricsState, mockCoverState, mockPlayerStoreState }
  })

vi.mock('../../stores/playerStore', () => {
  const storeState = mockPlayerStoreState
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
  useSongCover: () => mockCoverState,
}))

// LyricsView 用的是 `import api from '../api'`（default 导出），mock 这条路径。
// 用普通函数而非 vi.fn().mockResolvedValue：setup.ts 的 afterEach 有 vi.restoreAllMocks()，
// 会清掉 vi.fn 的实现（此前靠已删除的 mock-api 兜底数据掩盖了这一问题）。
vi.mock('../../api', () => ({
  default: {
    getLyrics: () =>
      Promise.resolve({
        type: 'embedded' as const,
        content: mockLyricsState.content,
      }),
  },
}))

function switchStyleViaContextMenu(label: string): void {
  const line = document.querySelector('[data-line-index]') as HTMLElement
  fireEvent.contextMenu(line)
  const dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
  const button = Array.from(dialog.querySelectorAll('[role="menuitemradio"]')).find(
    (btn) => btn.textContent === label
  ) as HTMLElement
  expect(button).toBeTruthy()
  fireEvent.click(button)
}

describe('LyricsView', () => {
  beforeEach(() => {
    mockLyricsState.content = '[00:00.00]这是第一句歌词\n[00:05.00]这是第二句歌词'
    resetLyricsCacheForTests()
    resetParsedLyricsCacheForTests()
    __resetAlbumSurfaceChannelForTests()
  })

  it('启动预加载命中共享歌词缓存时，首次打开不显示「加载歌词中...」', async () => {
    await loadLyricSource(mockSong.path)
    render(<LyricsView onClose={() => {}} />)

    expect(screen.queryByText('加载歌词中...')).toBeNull()
    await waitFor(() => expect(screen.getByText('这是第一句歌词')).toBeInTheDocument())
  })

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

  it('渐变 / 模糊背景主题下普通歌词页只叠半透明专辑色，让整屏背景穿透', async () => {
    act(() => {
      useBackgroundStore.setState({ mode: 'gradient-2' })
    })
    try {
      render(<LyricsView onClose={vi.fn()} />)
      await waitFor(() => expect(screen.getByText('这是第一句歌词')).toBeInTheDocument())
      const bg = document.querySelector('[data-lyrics-background="theme"]') as HTMLElement
      expect(bg).not.toBeNull()
      expect(bg.style.backgroundColor).toContain('color-mix')
    } finally {
      act(() => {
        useBackgroundStore.setState({ mode: 'plane-1' })
      })
    }
  })

  it('歌词字号浮层为平面纯色并参考底边栏深度，随专辑色平滑过渡', async () => {
    const prevState = useCoverStore.getState()
    const prevColors = prevState.colors
    act(() => {
      useCoverStore.setState({
        path: mockSong.path,
        colorsPath: mockSong.path,
        colors: { ...prevColors, lyrics: '#1f5f8b', playerBar: '#1b2b3b' },
      })
    })
    try {
      render(<LyricsView onClose={vi.fn()} />)
      const line = await screen.findByText('这是第二句歌词')
      fireEvent.contextMenu(line.closest('[data-line-index]') as HTMLElement)

      const dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
      // 平面化：不再是液态玻璃浮层，也没有半透明 / 模糊
      expect(dialog).not.toHaveClass('lg-glass')
      expect(dialog).toHaveClass('border')
      const firstAccent = dialog.style.getPropertyValue('--lyrics-accent')
      expect(firstAccent).not.toBe('')
      const firstBg = dialog.style.backgroundColor
      expect(firstBg).toMatch(/rgb\(27, 43, 59\)|#1b2b3b/i)

      // 切到另一张专辑后，底色经过约 1s 缓入缓出平滑过渡到新的底边栏同深度颜色
      act(() => {
        useCoverStore.setState({
          path: mockSong.path,
          colorsPath: mockSong.path,
          colors: { ...prevColors, lyrics: '#8b3a1f', playerBar: '#3b1b0f' },
        })
      })
      await waitFor(
        () => {
          const nextDialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
          expect(nextDialog.style.backgroundColor).toMatch(/rgb\(59, 27, 15\)|#3b1b0f/i)
          expect(nextDialog.style.getPropertyValue('--lyrics-accent')).not.toBe(firstAccent)
        },
        { timeout: 2200 }
      )
    } finally {
      act(() => {
        useCoverStore.setState({
          colors: prevColors,
          path: prevState.path,
          colorsPath: prevState.colorsPath,
        })
      })
    }
  })

  it('手动滚动歌词时「回到当前播放」按钮绝对定位在歌词容器内，不被 m3-state 改回文档流裁切', async () => {
    render(<LyricsView onClose={vi.fn()} />)
    await screen.findByText('这是第二句歌词')
    const scrollArea = document.querySelector('[data-lyrics-scroll]') as HTMLElement
    expect(scrollArea).not.toBeNull()

    fireEvent.wheel(scrollArea, { deltaY: 160 })
    const resumeBtn = await screen.findByRole('button', { name: '回到当前播放' })
    expect(resumeBtn).toHaveAttribute('type', 'button')
    expect(resumeBtn).toHaveAttribute('data-no-drag')
    expect(resumeBtn.className).toContain('absolute')
    expect(resumeBtn.className).toContain('z-30')
    expect(resumeBtn.className).not.toContain('m3-state')
    expect(resumeBtn.className).toContain('dock-hover-scale')
    expect(resumeBtn.className).toContain('[--dock-hover-scale:1.04]')
    expect(resumeBtn.className).toContain('[--dock-press-scale:0.96]')
    // 直接挂在滚动容器下（与带 mask 的歌词视口同级），不会被歌词视口的 overflow-hidden 裁掉
    expect(resumeBtn.parentElement).toBe(scrollArea)

    fireEvent.click(resumeBtn)
    await waitFor(
      () => {
        expect(screen.queryByRole('button', { name: '回到当前播放' })).toBeNull()
      },
      { timeout: 3000 }
    )
  })

  it('滚轮越过边界后停止，橡皮筋回弹到边界位置且仍保持手动浏览态', async () => {
    render(<LyricsView onClose={() => {}} />)
    await screen.findByText('这是第一句歌词')
    const scrollArea = document.querySelector('[data-lyrics-scroll]') as HTMLElement
    const content = document.querySelector('[data-lyrics-content]') as HTMLElement
    Object.defineProperty(scrollArea, 'clientHeight', { configurable: true, value: 600 })
    Object.defineProperty(content, 'offsetHeight', { configurable: true, value: 200 })

    // 触发一次重新居中对齐，让 autoOffset 按 mock 出的视口 / 内容尺寸计算
    fireEvent.click(screen.getByRole('button', { name: '放大歌词' }))
    await waitFor(() => expect(content.style.transform).not.toBe(''))

    const translateY = () => {
      const match = /translateY\((-?[\d.]+)px\)/.exec(content.style.transform)
      return match ? Number(match[1]) : NaN
    }

    // 连续向上滚两次：第二次越过末行边界（手动偏移阻尼后约 154px）
    fireEvent.wheel(scrollArea, { deltaY: -100 })
    fireEvent.wheel(scrollArea, { deltaY: -100 })

    // 越界态：位移越过边界对应位置
    await waitFor(() => expect(translateY()).toBeGreaterThan(400))
    // 回弹后回到边界：手动偏移归 0，位移回到 autoOffset 边界值
    await waitFor(() => expect(translateY()).toBe(400), { timeout: 800 })
    // 回弹不退出手动浏览，「回到当前播放」按钮仍在
    expect(screen.getByRole('button', { name: '回到当前播放' })).toBeInTheDocument()
  })

  it('越界状态下点「回到当前播放」取消回弹定时器并归零手动偏移', async () => {
    render(<LyricsView onClose={() => {}} />)
    await screen.findByText('这是第一句歌词')
    const scrollArea = document.querySelector('[data-lyrics-scroll]') as HTMLElement
    const content = document.querySelector('[data-lyrics-content]') as HTMLElement
    Object.defineProperty(scrollArea, 'clientHeight', { configurable: true, value: 600 })
    Object.defineProperty(content, 'offsetHeight', { configurable: true, value: 200 })

    fireEvent.click(screen.getByRole('button', { name: '放大歌词' }))
    await waitFor(() => expect(content.style.transform).not.toBe(''))

    const translateY = () => {
      const match = /translateY\((-?[\d.]+)px\)/.exec(content.style.transform)
      return match ? Number(match[1]) : NaN
    }

    fireEvent.wheel(scrollArea, { deltaY: -100 })
    fireEvent.wheel(scrollArea, { deltaY: -100 })
    await waitFor(() => expect(translateY()).toBeGreaterThan(400))

    const resumeBtn = await screen.findByRole('button', { name: '回到当前播放' })
    expect(document.querySelector('[data-lyrics-scrolling="true"]')).not.toBeNull()
    fireEvent.click(resumeBtn)
    await waitFor(
      () => {
        expect(screen.queryByRole('button', { name: '回到当前播放' })).toBeNull()
      },
      { timeout: 3000 }
    )
    // 手动偏移归零，位移回到自动定位位置；定位使用带减速过冲的弹簧过渡而非瞬间跳转
    expect(translateY()).toBe(300)
    await waitFor(() => {
      expect(content.style.transition).toContain('cubic-bezier(0.2, 1.32, 0.32, 1)')
    })
    expect(document.querySelector('[data-lyrics-scrolling="false"]')).not.toBeNull()
  })

  it('切歌封面加载中保留上一张封面（不闪空白），取色未完成时保留旧颜色', async () => {
    const prevState = useCoverStore.getState()
    act(() => {
      useCoverStore.setState({
        path: '/test/song.mp3',
        cover: 'OLD_COVER',
        isLoading: false,
        colors: { ...prevState.colors, lyrics: '#1f5f8b' },
        colorsPath: '/test/song.mp3',
      })
    })
    try {
      render(<LyricsView onClose={vi.fn()} />)
      await waitFor(() => expect(screen.getByText('这是第一句歌词')).toBeInTheDocument())
      expect(screen.getByAltText('Test Song')).toBeInTheDocument()

      // 模拟切到未缓存歌曲：coverStore 同步把 cover 清空、进入 loading
      act(() => {
        useCoverStore.setState({
          path: '/next/song.mp3',
          cover: null,
          isLoading: true,
          colors: { lyrics: null, playerBar: null, main: null, sidebar: null, accent: null },
          colorsPath: null,
        })
      })
      // 新封面未到前仍展示上一张，不会变成占位图造成闪烁
      const stillShown = screen.getByAltText('Test Song')
      expect(stillShown).toBeInTheDocument()
      expect(stillShown.getAttribute('src')).toContain('OLD_COVER')
    } finally {
      act(() => {
        useCoverStore.setState({
          path: prevState.path,
          cover: prevState.cover,
          isLoading: prevState.isLoading,
          colors: prevState.colors,
          colorsPath: prevState.colorsPath,
        })
      })
    }
  })

  it('打开歌词后首张高清封面未就绪就切歌：后续新歌仍保留新旧封面淡入', async () => {
    const prevSong = mockPlayerStoreState.currentSong
    mockCoverState.cover = 'INITIAL_COVER'
    mockCoverState.isLoading = false
    mockCoverState.isSettled = false
    try {
      const { rerender } = render(<LyricsView onClose={vi.fn()} />)
      await waitFor(() =>
        expect(document.querySelectorAll('[data-lyrics-cover-art="image"]')).toHaveLength(1)
      )

      // 初始歌曲的高清封面还没 settle 就切到下一首：新歌不应继承「直出不淡入」保护
      mockPlayerStoreState.currentSong = {
        ...mockSong,
        id: '2',
        title: 'Next Test Song',
        album: 'Next Album',
        path: '/test/next-song.mp3',
      }
      mockCoverState.cover = 'NEXT_COVER'
      mockCoverState.isSettled = false
      rerender(<LyricsView onClose={vi.fn()} />)

      await waitFor(() =>
        expect(document.querySelectorAll('[data-lyrics-cover-art="image"]')).toHaveLength(2)
      )
    } finally {
      mockPlayerStoreState.currentSong = prevSong
      mockCoverState.cover = null
      mockCoverState.isLoading = false
      mockCoverState.isSettled = true
    }
  })

  it('歌词一 P4 切歌时等高清封面落定后只做一次交叉淡入，不先淡入低清再淡入高清', async () => {
    const prevSong = mockPlayerStoreState.currentSong
    const prevCoverStore = useCoverStore.getState()
    mockCoverState.cover = 'A_HD'
    mockCoverState.isLoading = false
    mockCoverState.isSettled = true
    act(() => {
      useCoverStore.setState({
        path: '/test/song.mp3',
        cover: 'A_LOW',
        isLoading: false,
      })
    })
    try {
      const { rerender } = render(<LyricsView onClose={vi.fn()} />)
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
      })
      await waitFor(() => {
        const imgs = document.querySelectorAll('[data-lyrics-cover-art="image"]')
        expect(imgs).toHaveLength(1)
        expect(imgs[0].getAttribute('src')).toContain('A_HD')
      })

      // 切到 B：高清还在路上，200px 低清先到，不应提前从 A 高清淡入到 B 低清
      mockPlayerStoreState.currentSong = {
        ...mockSong,
        id: '2',
        title: 'Next Test Song',
        album: 'Next Album',
        path: '/test/next-song.mp3',
      }
      mockCoverState.cover = null
      mockCoverState.isLoading = false
      mockCoverState.isSettled = false
      act(() => {
        useCoverStore.setState({
          path: '/test/next-song.mp3',
          cover: 'B_LOW',
          isLoading: false,
        })
      })
      rerender(<LyricsView onClose={vi.fn()} />)
      await waitFor(() => {
        const imgs = document.querySelectorAll('[data-lyrics-cover-art="image"]')
        expect(imgs).toHaveLength(1)
        expect(imgs[0].getAttribute('src')).toContain('A_HD')
      })

      // 高清到达后只发生一次 A 高清 → B 高清的交叉淡入
      mockCoverState.cover = 'B_HD'
      mockCoverState.isSettled = true
      rerender(<LyricsView onClose={vi.fn()} />)
      await waitFor(() => {
        const imgs = Array.from(document.querySelectorAll('[data-lyrics-cover-art="image"]'))
        expect(imgs).toHaveLength(2)
        expect(imgs[0].getAttribute('src')).toContain('A_HD')
        expect(imgs[1].getAttribute('src')).toContain('B_HD')
        expect(imgs[1]).toHaveClass('crossfade-image-enter')
      })
    } finally {
      mockPlayerStoreState.currentSong = prevSong
      mockCoverState.cover = null
      mockCoverState.isLoading = false
      mockCoverState.isSettled = true
      act(() => {
        useCoverStore.setState({
          path: prevCoverStore.path,
          cover: prevCoverStore.cover,
          isLoading: prevCoverStore.isLoading,
        })
      })
    }
  })

  it('右键菜单用上下箭头按 0.5s / 50ms / 1ms 三档调节歌词偏移并持久化', async () => {
    localStorage.removeItem('jlocal:lyrics-offset-by-song')
    localStorage.removeItem('jlocal:lyrics-offset-step-ms')
    render(<LyricsView onClose={vi.fn()} />)
    const secondLine = await screen.findByText('这是第二句歌词')
    const row = secondLine.closest('[data-line-index]') as HTMLElement

    fireEvent.contextMenu(row)
    // 默认步进 50ms，上下箭头左右并排（上=提前，下=延后）
    const earlier = screen.getByRole('button', { name: '歌词提前 50 毫秒' })
    const later = screen.getByRole('button', { name: '歌词延后 50 毫秒' })
    expect(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('button', { name: '步进 50 毫秒' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: '步进 0.5 秒' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(screen.getByRole('button', { name: '步进 1 毫秒' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(screen.queryByRole('slider')).toBeNull()

    fireEvent.click(later)
    expect(JSON.parse(localStorage.getItem('jlocal:lyrics-offset-by-song') || '{}')).toEqual({
      '/test/song.mp3': 50,
    })

    // 切到 1ms 档：箭头 aria 与单次步进都随之变化，验证真实 1ms 精度
    fireEvent.click(screen.getByRole('button', { name: '步进 1 毫秒' }))
    expect(localStorage.getItem('jlocal:lyrics-offset-step-ms')).toBe('1')
    fireEvent.click(screen.getByRole('button', { name: '歌词延后 1 毫秒' }))
    expect(JSON.parse(localStorage.getItem('jlocal:lyrics-offset-by-song') || '{}')).toEqual({
      '/test/song.mp3': 51,
    })
    fireEvent.click(screen.getByRole('button', { name: '歌词提前 1 毫秒' }))
    expect(JSON.parse(localStorage.getItem('jlocal:lyrics-offset-by-song') || '{}')).toEqual({
      '/test/song.mp3': 50,
    })

    // 切回 0.5s 档
    fireEvent.click(screen.getByRole('button', { name: '步进 0.5 秒' }))
    fireEvent.click(screen.getByRole('button', { name: '歌词延后 0.5 秒' }))
    expect(JSON.parse(localStorage.getItem('jlocal:lyrics-offset-by-song') || '{}')).toEqual({
      '/test/song.mp3': 550,
    })

    fireEvent.click(screen.getByRole('button', { name: '重置歌词偏移' }))
    expect(JSON.parse(localStorage.getItem('jlocal:lyrics-offset-by-song') || '{}')).toEqual({})
    localStorage.removeItem('jlocal:lyrics-offset-by-song')
    localStorage.removeItem('jlocal:lyrics-offset-step-ms')
  })

  it('右键歌词区可调节字号并持久化，Esc 先关闭浮层而不退出歌词页', async () => {
    localStorage.removeItem('jlocal:lyrics-font-size')
    const onClose = vi.fn()
    render(<LyricsView onClose={onClose} />)

    const secondLine = await screen.findByText('这是第二句歌词')
    const row = secondLine.closest('[data-line-index]') as HTMLElement
    expect(row.style.fontSize).toBe('24px')

    fireEvent.contextMenu(row)
    expect(screen.getByRole('dialog', { name: '歌词字号与偏移调整' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '增大歌词字号' }))
    expect(row.style.fontSize).toBe('26px')
    expect(localStorage.getItem('jlocal:lyrics-font-size')).toBe('26')

    fireEvent.click(screen.getByRole('button', { name: '重置歌词字号' }))
    expect(row.style.fontSize).toBe('24px')
    expect(screen.queryByRole('slider')).toBeNull()

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(screen.getByRole('dialog', { name: '歌词字号与偏移调整' })).toHaveAttribute(
      'data-state',
      'closing'
    )
    expect(onClose).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '歌词字号与偏移调整' })).not.toBeInTheDocument()
    })
    localStorage.removeItem('jlocal:lyrics-font-size')
  })

  it('普通歌词页右键菜单与全屏歌词共用同一 B3 布局', async () => {
    render(<LyricsView onClose={() => {}} />)
    const secondLine = await screen.findByText('这是第二句歌词')
    fireEvent.contextMenu(secondLine.closest('[data-line-index]') as HTMLElement)
    const dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
    expect(dialog).toHaveClass('w-[228px]', 'rounded-[16px]')
    expect(dialog.querySelector('[role="menuitem"]')?.textContent).toContain('进入全屏歌词')
    const styleGroup = dialog.querySelector(
      '[role="group"][aria-label="切换歌词样式"]'
    ) as HTMLElement
    expect(styleGroup).toBeInTheDocument()
    expect(styleGroup.querySelectorAll('[role="menuitemradio"]')).toHaveLength(
      IS_PRO_EDITION ? 8 : 3
    )
    expect(styleGroup).toHaveClass('flex-wrap')
    expect(screen.getByRole('button', { name: '减小歌词字号' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '增大歌词字号' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /歌词提前/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /歌词延后/ })).toBeInTheDocument()
  })

  it('普通歌词右上角全屏按钮与上、右边界保持等距', async () => {
    render(<LyricsView onClose={() => {}} />)
    await screen.findByText('这是第一句歌词')
    const fullscreenBtn = screen.getByRole('button', { name: '全屏歌词' })
    const controls = fullscreenBtn.parentElement?.parentElement as HTMLElement
    expect(controls).toHaveClass('lyrics-normal-top-controls', 'top-8', 'right-8')
  })

  it('点击全屏歌词进入沉浸模式，右上角按钮可退回正常模式且不影响歌词', async () => {
    const onClose = vi.fn()
    render(<LyricsView onClose={onClose} />)

    expect(document.querySelector('[data-lyrics-mode="normal"]')).toBeInTheDocument()
    // 普通歌词页不再放容易和窗口关闭键混淆的 X，只保留全屏入口
    expect(screen.queryByRole('button', { name: '关闭歌词' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
    await waitFor(() => {
      expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
    })

    // 沉浸模式：右上角只剩圆形退出全屏图标（无「退出」文字，箭头为 SF 方向），歌词仍然渲染
    const exitButton = screen.getByRole('button', { name: '退出全屏歌词' })
    expect(exitButton).toHaveClass('lyrics-immersive-exit', 'rounded-full', 'h-9', 'w-9')
    expect(exitButton.textContent).toBe('')
    expect(exitButton.querySelector('[data-lyrics-fullscreen-icon="exit"]')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '关闭歌词' })).not.toBeInTheDocument()
    expect(screen.getByText('这是第一句歌词')).toBeInTheDocument()
    // 歌词一（P4）：无底栏、无字号加减、无喜欢/随机等快捷按钮，左侧是无框主控台
    const consoleEl = document.querySelector('.lyrics-classic-console') as HTMLElement
    expect(consoleEl).toBeInTheDocument()
    expect(consoleEl.querySelector('.lyrics-classic-title')).toHaveTextContent(mockSong.title)
    expect(consoleEl.querySelector('.lyrics-classic-meta')).toHaveTextContent('Test Artist')
    expect(consoleEl.querySelector('.lyrics-classic-meta')).toHaveTextContent('专辑 Test Album')
    expect(consoleEl.querySelector('.lyrics-classic-play')).toBeInTheDocument()
    // 背景使用 P4 光场渐变，不再退回旧版专辑封面模糊底图
    expect(document.querySelector('.lyrics-classic-field')).toBeInTheDocument()
    expect(document.querySelector('.lyrics-immersive-bg-preblur')).toBeNull()
    // 10 系上一首 / 下一首沿用双三角图标，并叠两层滚动副本供切歌左右滚动
    const skips = Array.from(consoleEl.querySelectorAll('.lyrics-classic-skip-btn'))
    expect(skips).toHaveLength(2)
    expect(skips[0].querySelector('[data-apple-skip-icon]')).toHaveAttribute(
      'data-apple-skip-icon',
      'prev'
    )
    expect(skips[1].querySelector('[data-apple-skip-icon]')).toHaveAttribute(
      'data-apple-skip-icon',
      'next'
    )
    for (const skip of skips) {
      const icons = Array.from(skip.querySelectorAll('[data-apple-skip-icon]'))
      expect(icons).toHaveLength(2)
      expect(icons[0].querySelectorAll('path')).toHaveLength(2)
    }
    expect(consoleEl.querySelector('[role="slider"][aria-label="播放进度"]')).toBeInTheDocument()
    expect(consoleEl.querySelectorAll('[data-progress-time]')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: '放大歌词' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '缩小歌词' })).not.toBeInTheDocument()
    expect(document.querySelector('.lyrics-classic-font-controls')).not.toBeInTheDocument()
    expect(document.querySelector('.lyrics-classic-controls')).not.toBeInTheDocument()
    expect(document.querySelector('.lyrics-immersive-dock')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '退出全屏歌词' }))
    await waitFor(
      () => {
        expect(document.querySelector('[data-lyrics-mode="normal"]')).toBeInTheDocument()
      },
      { timeout: 2200 }
    )
    expect(screen.getByRole('button', { name: '全屏歌词' })).toBeInTheDocument()
    expect(
      screen
        .getByRole('button', { name: '全屏歌词' })
        .querySelector('[data-lyrics-fullscreen-icon="enter"]')
    ).toBeInTheDocument()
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
      { timeout: 2200 }
    )
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Aura 模式复用标准版 P4 沉浸歌词，右上角退出按钮直接返回小窗', async () => {
    localStorage.removeItem('jlocal:lyrics-immersive-style')
    const onClose = vi.fn()
    render(
      <LyricsView
        onClose={onClose}
        immersiveExitMode="close"
        immersiveExitLabel="返回小窗 (Esc)"
        immersiveExitAriaLabel="返回小窗"
      />
    )

    expect(document.querySelector('[data-lyrics-style="lightfield"]')).toBeInTheDocument()
    expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '退出全屏歌词' })).not.toBeInTheDocument()
    const exits = screen.getAllByRole('button', { name: '返回小窗' })
    expect(exits).toHaveLength(1)
    fireEvent.click(exits[0])
    await waitFor(
      () => {
        expect(onClose).toHaveBeenCalledTimes(1)
      },
      { timeout: 2200 }
    )
    expect(document.querySelector('[data-lyrics-mode="normal"]')).not.toBeInTheDocument()
  })

  // 本用例只覆盖标准/Aura 的样式 6 偏好（Pro 版在下面的单独用例覆盖）。
  it.runIf(!IS_PRO_EDITION)(
    'Aura 模式读取标准版样式偏好，右键菜单可切换样式且「返回主界面」回到小窗',
    async () => {
      localStorage.setItem('jlocal:lyrics-immersive-style', 'apple-css')
      const onClose = vi.fn()
      try {
        render(
          <LyricsView
            onClose={onClose}
            immersiveExitMode="close"
            immersiveExitLabel="返回小窗 (Esc)"
            immersiveExitAriaLabel="返回小窗"
          />
        )

        expect(document.querySelector('[data-lyrics-style="apple-css"]')).toBeInTheDocument()
        expect(document.querySelector('[data-apple-css-variant="6-1-2b6"]')).toBeInTheDocument()
        expect(screen.getAllByRole('button', { name: '返回小窗' }).length).toBeGreaterThan(0)

        fireEvent.contextMenu(document.querySelector('[data-apple-lyrics="css"]') as HTMLElement)
        const dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
        const styleButtons = Array.from(
          dialog.querySelectorAll('[role="menuitemradio"]')
        ) as HTMLElement[]
        expect(styleButtons.map((btn) => btn.textContent)).toEqual(['1', '12', '6'])
        fireEvent.click(styleButtons[0])
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="lightfield"]')).toBeInTheDocument()
        })
        expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('classic')

        fireEvent.contextMenu(document.querySelector('[data-line-index]') as HTMLElement)
        fireEvent.click(screen.getByRole('menuitem', { name: '返回主界面' }))
        await waitFor(
          () => {
            expect(onClose).toHaveBeenCalledTimes(1)
          },
          { timeout: 2200 }
        )
        expect(document.querySelector('[data-lyrics-mode="normal"]')).not.toBeInTheDocument()
      } finally {
        localStorage.removeItem('jlocal:lyrics-immersive-style')
      }
    }
  )

  it('Aura 模式按 Esc 直接返回小窗，不落到普通歌词页', async () => {
    const onClose = vi.fn()
    render(
      <LyricsView
        onClose={onClose}
        immersiveExitMode="close"
        immersiveExitLabel="返回小窗 (Esc)"
        immersiveExitAriaLabel="返回小窗"
      />
    )
    expect(document.querySelector('[data-lyrics-style="lightfield"]')).toBeInTheDocument()

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    await waitFor(
      () => {
        expect(onClose).toHaveBeenCalledTimes(1)
      },
      { timeout: 2200 }
    )
    expect(document.querySelector('[data-lyrics-mode="normal"]')).not.toBeInTheDocument()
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

  it('普通歌词当前行只比普通行略大并轻微加粗，不再使用过粗字重', async () => {
    render(<LyricsView onClose={() => {}} />)
    const inner = await screen.findByText('这是第一句歌词')
    const line = inner.closest('[data-line-index]') as HTMLElement
    const capsule = line.querySelector('span.relative.inline-block') as HTMLElement

    // 24px * 1.18 ≈ 28px，外加 1.05 的轻微高亮缩放；字重从 semibold 降为 medium
    await waitFor(() => expect(line.style.fontSize).toBe('28px'))
    expect(capsule).toHaveClass('font-medium', 'scale-105')
    expect(capsule).not.toHaveClass('font-semibold', 'scale-110')
  })

  it('应该显示歌词加载状态', async () => {
    render(<LyricsView onClose={() => {}} />)

    await waitFor(() => {
      expect(screen.getByText(/加载歌词中|这是第一句歌词/)).toBeInTheDocument()
    })
  })

  it.runIf(IS_PRO_EDITION)(
    '歌词样式可通过右键菜单切换并持久化，切换后歌词与退出仍正常',
    async () => {
      mockTogglePlay.mockClear()
      localStorage.removeItem('jlocal:lyrics-immersive-style')
      try {
        render(<LyricsView onClose={() => {}} />)
        await screen.findByText('这是第一句歌词')

        fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
        })

        // 默认（jsdom 非 Windows 平台）为样式 1 光场版：无字号加减与快捷按钮，主控在左侧无框展开
        const classicRoot = document.querySelector('[data-lyrics-style="lightfield"]')
        expect(classicRoot).toBeInTheDocument()
        expect(classicRoot).toHaveAttribute('data-lyrics-playing', 'true')
        expect(document.querySelector('.lyrics-classic-console')).toBeInTheDocument()
        expect(document.querySelector('.lyrics-10-cover-button')).toBeInTheDocument()
        const sharedTopControls = document.querySelector('.lyrics-immersive-top-controls')
        expect(sharedTopControls).toBeInTheDocument()
        expect(sharedTopControls?.className).toContain('right-6')
        expect(sharedTopControls?.className).toContain('top-5')
        expect(screen.queryByRole('group', { name: '放大歌词界面风格' })).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: '暂停播放' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: '放大歌词' })).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: '缩小歌词' })).not.toBeInTheDocument()

        // 切到 Windows 适配版：布局替换，歌词 / 播放 / 退出仍然可用
        switchStyleViaContextMenu('3')
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="windows"]')).toBeInTheDocument()
        })
        expect(document.querySelector('[data-lyrics-style="lightfield"]')).not.toBeInTheDocument()
        expect(screen.queryByRole('group', { name: '放大歌词界面风格' })).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: '放大歌词' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: '退出全屏歌词' })).toBeInTheDocument()
        // 样式3（Windows 适配版）去掉左侧专辑图 / 介绍栏：不再提供专辑 / 歌手入口，播放控制保留在底部弱化播放条
        expect(screen.queryByRole('button', { name: '添加到喜欢' })).toBeNull()
        expect(screen.queryByRole('button', { name: '查看专辑 Test Album' })).toBeNull()
        expect(screen.getByRole('button', { name: '暂停播放' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: '上一首' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: '下一首' })).toBeInTheDocument()
        expect(document.querySelector('.lyrics-dock-progress')).toBeInTheDocument()
        expect(screen.queryByText('NOW SINGING')).toBeNull()
        expect(screen.queryByRole('button', { name: '把当前歌曲设为下一首播放' })).toBeNull()
        expect(document.querySelector('.lyrics-style2-hero-main')?.textContent).toBe(
          '这是第一句歌词'
        )
        // 回声层必须使用与主句相同的逐字缩字，防止未缩放文本换行压住下一句
        expect(document.querySelector('.lyrics-style2-hero-echo')?.textContent).toBe(
          '这是第一句歌词'
        )
        expect(document.querySelector('.lyrics-style2-hero-echo span')?.getAttribute('style')).toBe(
          document.querySelector('.lyrics-style2-hero-main span')?.getAttribute('style')
        )
        // 样式3（Windows 适配版）改为纯平面海报风格：不再有液态玻璃 / 玻璃镜片 / LIQUID 标识
        expect(document.querySelector('.lg-cover-lens')).toBeNull()
        expect(document.querySelectorAll('.lg-glass').length).toBe(0)
        expect(document.querySelector('.lyrics-liquid-fx')).toBeNull()
        expect(screen.queryAllByText('LIQUID')).toHaveLength(0)
        expect(screen.queryByText('FLAT')).toBeNull()
        // 样式3（Windows 适配版）去掉顶部信息条与底部操作提示条，右上角控件与其它样式共用固定位置
        expect(screen.queryByText('LYRICS')).toBeNull()
        expect(screen.queryByText(/滚轮浏览 · 点击歌词跳转/)).toBeNull()
        const style2TopControls = document.querySelector('.lyrics-immersive-top-controls')
        expect(style2TopControls).toHaveClass('right-6', 'top-5')
        expect(document.querySelector('.lyrics-style2-pane')).toBeInTheDocument()
        const pane = document.querySelector('.lyrics-style2-pane')
        expect(pane?.className).not.toContain('border')
        expect(pane?.className).not.toContain('rounded-')
        // 当前歌词使用系统展示字族（与 macOS 观感一致），并带有变体数据属性
        const flatHero = document.querySelector('.lyrics-style2-hero') as HTMLElement
        expect(flatHero).toBeInTheDocument()
        expect(flatHero.style.getPropertyValue('--hero-font')).toContain('-apple-system')
        expect(flatHero.style.getPropertyValue('--hero-font')).toContain('Microsoft YaHei UI')
        expect(document.querySelector('.lyrics-style2-hero-line')).toHaveAttribute(
          'data-hero-variant'
        )
        expect(document.querySelector('.lyrics-style2-hero-backdrop')).toBeInTheDocument()
        expect(document.querySelector('.lyrics-style2-hero-echo')).toBeInTheDocument()
        // 当前句逐字渲染，用于按字数调字号 + 可控范围内逐字大小微扰
        const heroChars = flatHero.querySelectorAll('.lyrics-style2-hero-main > span')
        expect(heroChars.length).toBe(7)
        expect(flatHero.parentElement?.className).toContain('justify-center')
        expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('windows')

        // 再切到平面特效：统一通过右键菜单切换，布局与播放控制保持可用
        switchStyleViaContextMenu('2')
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="flat-fx"]')).toBeInTheDocument()
        })
        expect(document.querySelector('[data-lyrics-style="windows"]')).not.toBeInTheDocument()
        expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('flat-fx')
        expect(screen.queryByText('LIQUID FX')).toBeNull()
        const fxTopControls = document.querySelector('.lyrics-immersive-top-controls')
        expect(fxTopControls).toHaveClass('right-6', 'top-5')
        expect(document.querySelector('.lyrics-liquid-fx')).toBeInTheDocument()
        expect(document.querySelectorAll('.lg-glass').length).toBeGreaterThan(0)
        expect(document.querySelector('.lg-cover-lens')).toBeInTheDocument()
        expect(document.querySelector('.lg-cover-pop-play')).toBeInTheDocument()
        expect(document.querySelector('.lyrics-fx-main')?.textContent).toBe('这是第一句歌词')
        // 样式2（flat-fx）当前句不再渲染扫光高光层，文字保持静态纯白
        expect(document.querySelector('.lyrics-fx-sheen')).toBeNull()
        expect(screen.getByRole('button', { name: '退出全屏歌词' })).toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: '暂停' }))
        await waitFor(() => expect(mockTogglePlay).toHaveBeenCalledTimes(1))

        // 再切回样式 1（光场版）
        switchStyleViaContextMenu('1')
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="lightfield"]')).toBeInTheDocument()
        })
        expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('classic')
      } finally {
        localStorage.removeItem('jlocal:lyrics-immersive-style')
      }
    }
  )

  it.runIf(!IS_PRO_EDITION)(
    '标准版右键菜单保留样式 1 / 12 / 6，可切换并持久化，进入与退出沉浸仍正常',
    async () => {
      mockTogglePlay.mockClear()
      localStorage.removeItem('jlocal:lyrics-immersive-style')
      try {
        render(<LyricsView onClose={() => {}} />)
        await screen.findByText('这是第一句歌词')
        fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
        })
        expect(document.querySelector('[data-lyrics-style="lightfield"]')).toBeInTheDocument()
        expect(document.querySelector('.lyrics-10-cover-button')).toBeInTheDocument()

        const line = document.querySelector('[data-line-index]') as HTMLElement
        fireEvent.contextMenu(line)
        const dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
        const styleButtons = Array.from(
          dialog.querySelectorAll('[role="menuitemradio"]')
        ) as HTMLElement[]
        expect(styleButtons.map((btn) => btn.textContent)).toEqual(['1', '12', '6'])
        expect(styleButtons[0]).toHaveAttribute('aria-checked', 'true')
        fireEvent.click(styleButtons[2])

        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="apple-css"]')).toBeInTheDocument()
        })
        expect(document.querySelector('[data-lyrics-style="lightfield"]')).not.toBeInTheDocument()
        expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('apple-css')
        expect(document.querySelector('[data-apple-css-variant="6-1-2b6"]')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: '退出全屏歌词' })).toBeInTheDocument()
        expect(screen.getAllByRole('button', { name: '暂停播放' }).length).toBeGreaterThan(0)
        expect(screen.getByRole('button', { name: '上一首' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: '下一首' })).toBeInTheDocument()

        switchStyleViaContextMenu('1')
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="lightfield"]')).toBeInTheDocument()
        })
        expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('classic')
        fireEvent.click(screen.getByRole('button', { name: '暂停播放' }))
        await waitFor(() => expect(mockTogglePlay).toHaveBeenCalledTimes(1))

        fireEvent.click(screen.getByRole('button', { name: '退出全屏歌词' }))
        await waitFor(
          () => {
            expect(document.querySelector('[data-lyrics-mode="normal"]')).toBeInTheDocument()
          },
          { timeout: 2200 }
        )
      } finally {
        localStorage.removeItem('jlocal:lyrics-immersive-style')
      }
    }
  )

  it('Agent 指定样式请求直接进入对应沉浸样式，并在新请求时切换', async () => {
    localStorage.removeItem('jlocal:lyrics-immersive-style')
    try {
      const firstStyle = IS_PRO_EDITION ? 'flat-fx' : 'apple-css'
      const secondStyle = IS_PRO_EDITION ? 'windows' : 'classic'
      const secondRootStyle = secondStyle === 'classic' ? 'lightfield' : secondStyle
      const { rerender } = render(
        <LyricsView onClose={() => {}} agentStyleRequest={{ style: firstStyle, seq: 1 }} />
      )
      await waitFor(() => {
        expect(document.querySelector(`[data-lyrics-style="${firstStyle}"]`)).toBeInTheDocument()
      })
      expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe(firstStyle)
      expect(screen.getByRole('button', { name: '退出全屏歌词' })).toBeInTheDocument()

      rerender(<LyricsView onClose={() => {}} agentStyleRequest={{ style: secondStyle, seq: 2 }} />)
      await waitFor(() => {
        expect(
          document.querySelector(`[data-lyrics-style="${secondRootStyle}"]`)
        ).toBeInTheDocument()
      })
      expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe(secondStyle)

      if (IS_PRO_EDITION) {
        rerender(<LyricsView onClose={() => {}} agentStyleRequest={{ style: 'wild', seq: 3 }} />)
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="wild"]')).toBeInTheDocument()
        })
        expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('wild')
      } else {
        // 标准版构建不含样式 2/3/4：收到隐藏样式请求时不切换，也不写入非法偏好
        rerender(<LyricsView onClose={() => {}} agentStyleRequest={{ style: 'flat-fx', seq: 3 }} />)
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="lightfield"]')).toBeInTheDocument()
        })
        expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('classic')
      }
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it('沉浸歌词不再显示常驻样式切换按钮，右键菜单选项仅保留当前构建支持的样式', async () => {
    localStorage.removeItem('jlocal:lyrics-immersive-style')
    try {
      render(<LyricsView onClose={() => {}} />)
      await screen.findByText('这是第一句歌词')
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
      })
      expect(screen.queryByRole('group', { name: '放大歌词界面风格' })).not.toBeInTheDocument()

      const line = document.querySelector('[data-line-index]') as HTMLElement
      fireEvent.contextMenu(line)
      const dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
      const styleButtons = Array.from(
        dialog.querySelectorAll('[role="menuitemradio"]')
      ) as HTMLElement[]
      const expectedStyleLabels = IS_PRO_EDITION
        ? ['1', '2', '3', '4', '6', '7-1', '7-2', '12']
        : ['1', '12', '6']
      expect(styleButtons.map((btn) => btn.textContent)).toEqual(expectedStyleLabels)
      for (const btn of styleButtons) {
        expect(btn).toHaveClass('h-5', 'min-w-[32px]', 'rounded-[5px]')
      }
      const styleGroup = styleButtons[0].closest(
        '[role="group"][aria-label="切换歌词样式"]'
      ) as HTMLElement
      expect(styleGroup).toHaveClass('flex', 'items-center', 'gap-0.5', 'flex-wrap')
      expect(dialog.textContent).toContain('歌词样式')
      expect(dialog.textContent).not.toContain('开发中')
      expect(styleButtons.map((btn) => btn.getAttribute('aria-label'))).toEqual(
        expectedStyleLabels.map((label) => `切换歌词样式 ${label}`)
      )
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it('沉浸歌词右键菜单切换到正式样式 6：统一落到 62B6 定稿变体并持久化 apple-css', async () => {
    localStorage.removeItem('jlocal:lyrics-immersive-style')
    try {
      render(<LyricsView onClose={() => {}} />)
      await screen.findByText('这是第一句歌词')
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
      })

      let line = document.querySelector('[data-line-index]') as HTMLElement
      fireEvent.contextMenu(line)
      expect(screen.queryByRole('menuitemradio', { name: '切换歌词样式 6-1-1' })).toBeNull()
      expect(screen.queryByRole('menuitemradio', { name: '切换歌词样式 6-1-2' })).toBeNull()
      expect(screen.queryByRole('menuitemradio', { name: '切换歌词样式 6-2' })).toBeNull()
      fireEvent.click(screen.getByRole('menuitemradio', { name: '切换歌词样式 6' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="apple-css"]')).toBeInTheDocument()
      })
      expect(document.querySelector('[data-apple-css-variant="6-1-2b6"]')).toBeInTheDocument()
      expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('apple-css')

      line = document.querySelector('[data-line-index]') as HTMLElement
      fireEvent.contextMenu(line)
      fireEvent.click(screen.getByRole('menuitemradio', { name: '切换歌词样式 1' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="lightfield"]')).toBeInTheDocument()
      })
      expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('classic')
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it.runIf(IS_PRO_EDITION)('会恢复上次选择的 Windows 放大歌词界面风格', async () => {
    localStorage.setItem('jlocal:lyrics-immersive-style', 'windows')
    try {
      render(<LyricsView onClose={() => {}} />)
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="windows"]')).toBeInTheDocument()
      })
      expect(screen.queryByRole('group', { name: '放大歌词界面风格' })).not.toBeInTheDocument()
      const line = document.querySelector('[data-line-index]') as HTMLElement
      fireEvent.contextMenu(line)
      const dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
      const styleButtons = Array.from(
        dialog.querySelectorAll('[role="menuitemradio"]')
      ) as HTMLElement[]
      expect(styleButtons[2]).toHaveAttribute('aria-checked', 'true')
      expect(screen.getByRole('button', { name: '暂停播放' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '上一首' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '下一首' })).toBeInTheDocument()
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it.runIf(IS_PRO_EDITION)('会恢复上次选择的平面特效放大歌词界面风格', async () => {
    localStorage.setItem('jlocal:lyrics-immersive-style', 'flat-fx')
    try {
      render(<LyricsView onClose={() => {}} />)
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="flat-fx"]')).toBeInTheDocument()
      })
      expect(screen.queryByRole('group', { name: '放大歌词界面风格' })).not.toBeInTheDocument()
      const line = document.querySelector('[data-line-index]') as HTMLElement
      fireEvent.contextMenu(line)
      const dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
      const styleButtons = Array.from(
        dialog.querySelectorAll('[role="menuitemradio"]')
      ) as HTMLElement[]
      expect(styleButtons[1]).toHaveAttribute('aria-checked', 'true')
      expect(screen.getByRole('button', { name: '查看专辑 Test Album' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '查看歌手 Test Artist' })).toBeInTheDocument()
      await waitFor(() => {
        expect(document.querySelector('.lyrics-fx-main')?.textContent).toBe('这是第一句歌词')
      })
      expect(document.querySelector('.lyrics-fx-sheen')).toBeNull()
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it('打开/关闭普通歌词页：封面从底栏飞向大封面并可反向飞回，低性能模式跳过覆盖层', async () => {
    const originalAnimateDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'animate')
    const animations: Array<{
      onfinish: (() => void) | null
      cancel: ReturnType<typeof vi.fn>
    }> = []
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: vi.fn(() => {
        const anim = { onfinish: null as (() => void) | null, cancel: vi.fn() }
        animations.push(anim)
        return anim
      }),
    })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.hasAttribute('data-lyrics-normal-cover')) {
        return { left: 200, top: 120, width: 280, height: 280 } as DOMRect
      }
      if (this.hasAttribute('data-playerbar-cover')) {
        return { left: 20, top: 640, width: 48, height: 48 } as DOMRect
      }
      return { left: 0, top: 0, width: 0, height: 0 } as DOMRect
    })
    const playerCover = document.createElement('button')
    playerCover.setAttribute('data-playerbar-cover', '')
    document.body.appendChild(playerCover)
    const onClose = vi.fn()
    try {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
      // 模拟打开歌词前由 useViewNavigation 抓取底栏封面位置
      const { captureLyricsEntryOrigin } = await import('../../utils/lyricsEntryMotion')
      captureLyricsEntryOrigin()
      render(<LyricsView onClose={onClose} />)

      const overlay = document.querySelector('[data-lyrics-cover-morph="enter"]') as HTMLElement
      expect(overlay).not.toBeNull()
      // 覆盖层按目标 280px 大尺寸布局，从 0.17 倍缩小态反放到 1 倍，避免 48px 小层被放大发糊
      expect(overlay.style.left).toBe('200px')
      expect(overlay.style.top).toBe('120px')
      expect(overlay.style.width).toBe('280px')
      expect(overlay.style.height).toBe('280px')
      expect(overlay.style.borderRadius).toBe('24px')
      const normalCover = document.querySelector('[data-lyrics-normal-cover]') as HTMLElement
      expect(normalCover).toHaveClass('motion-cover-hidden')
      expect(animations).toHaveLength(1)
      const animateMock = Element.prototype.animate as unknown as ReturnType<typeof vi.fn>
      const [frames, options] = animateMock.mock.calls[0] as [
        Array<Record<string, string>>,
        { duration: number; easing: string; fill: string },
      ]
      expect(frames[0].transform).toContain('translate3d(-296px, 404px, 0)')
      expect(frames[0].transform).toContain('scale(0.1714, 0.1714)')
      expect(frames[0].borderRadius).toBe('70px')
      expect(frames[1].transform).toContain('translate3d(0px, 0px, 0)')
      expect(frames[1].transform).toContain('scale(1, 1)')
      expect(frames[1].borderRadius).toBe('24px')
      expect(options).toMatchObject({
        duration: 420,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'both',
      })

      act(() => animations[0].onfinish?.())
      expect(document.querySelector('[data-lyrics-cover-morph]')).toBeNull()
      expect(normalCover).not.toHaveClass('motion-cover-hidden')

      // 关闭：普通页封面反向飞回底栏封面位置，内容同步淡出，动画时长后再卸载
      act(() => {
        window.dispatchEvent(new Event(CLOSE_LYRICS_EVENT))
      })
      const leaveOverlay = document.querySelector(
        '[data-lyrics-cover-morph="leave"]'
      ) as HTMLElement
      expect(leaveOverlay).not.toBeNull()
      expect(normalCover).toHaveClass('motion-cover-hidden')
      expect(animations).toHaveLength(2)
      const [leaveFrames, leaveOptions] = animateMock.mock.calls[1] as [
        Array<Record<string, string>>,
        { duration: number; easing: string; fill: string },
      ]
      expect(leaveFrames[1].transform).toContain('translate3d(-296px, 404px, 0)')
      expect(leaveFrames[1].transform).toContain('scale(0.1714, 0.1714)')
      expect(leaveFrames[1].borderRadius).toBe('70px')
      expect(leaveOptions).toMatchObject({
        duration: 320,
        easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
        fill: 'both',
      })
      expect(onClose).not.toHaveBeenCalled()
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1), { timeout: 900 })
    } finally {
      playerCover.remove()
      if (originalAnimateDescriptor) {
        Object.defineProperty(Element.prototype, 'animate', originalAnimateDescriptor)
      } else {
        delete (Element.prototype as unknown as { animate?: unknown }).animate
      }
    }
  })

  it('普通歌词页 ↔ 全屏歌词共享封面：进入飞到沉浸封面，退出飞回普通大封面', async () => {
    const originalAnimateDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'animate')
    const animations: Array<{
      onfinish: (() => void) | null
      cancel: ReturnType<typeof vi.fn>
    }> = []
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: vi.fn(() => {
        const anim = { onfinish: null as (() => void) | null, cancel: vi.fn() }
        animations.push(anim)
        return anim
      }),
    })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.hasAttribute('data-lyrics-normal-cover')) {
        return { left: 200, top: 120, width: 280, height: 280 } as DOMRect
      }
      if (this.hasAttribute('data-lyrics-cover-target')) {
        return { left: 420, top: 140, width: 320, height: 320 } as DOMRect
      }
      return { left: 0, top: 0, width: 0, height: 0 } as DOMRect
    })
    const onClose = vi.fn()
    try {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
      render(<LyricsView onClose={onClose} />)
      expect(document.querySelector('[data-lyrics-immersive-cover-morph]')).toBeNull()

      // 进入全屏歌词：普通 280 封面飞到沉浸封面（320）位置
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      const enterOverlay = document.querySelector(
        '[data-lyrics-immersive-cover-morph="enter"]'
      ) as HTMLElement
      expect(enterOverlay).not.toBeNull()
      expect(enterOverlay.style.left).toBe('420px')
      expect(enterOverlay.style.top).toBe('140px')
      expect(enterOverlay.style.width).toBe('320px')
      expect(enterOverlay.style.height).toBe('320px')
      const target = document.querySelector(
        '[data-lyrics-mode="immersive"] [data-lyrics-cover-target]'
      ) as HTMLElement
      const stage = target.closest('[data-lyrics-cover-stage]') as HTMLElement
      expect(stage).toHaveClass('motion-cover-hidden')
      const animateMock = Element.prototype.animate as unknown as ReturnType<typeof vi.fn>
      const [enterFrames, enterOptions] = animateMock.mock.calls[0] as [
        Array<Record<string, string>>,
        { duration: number; easing: string; fill: string },
      ]
      expect(enterFrames[0].transform).toContain('translate3d(-240px, -40px, 0)')
      expect(enterFrames[0].transform).toContain('scale(0.875, 0.875)')
      expect(enterFrames[1].transform).toContain('translate3d(0px, 0px, 0)')
      expect(enterFrames[1].transform).toContain('scale(1, 1)')
      expect(enterOptions).toMatchObject({
        duration: 420,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'both',
      })

      act(() => animations[0].onfinish?.())
      expect(document.querySelector('[data-lyrics-immersive-cover-morph]')).toBeNull()
      expect(stage).not.toHaveClass('motion-cover-hidden')

      // 退出全屏歌词：沉浸封面飞回普通歌词页大封面，淡出期间普通页垫在下方
      fireEvent.click(document.querySelector('.lyrics-immersive-exit') as HTMLElement)
      const leaveOverlay = document.querySelector(
        '[data-lyrics-immersive-cover-morph="leave"]'
      ) as HTMLElement
      expect(leaveOverlay).not.toBeNull()
      expect(leaveOverlay.style.width).toBe('320px')
      const normalCover = document.querySelector('[data-lyrics-normal-cover]') as HTMLElement
      expect(normalCover).toHaveClass('motion-cover-hidden')
      expect(animations).toHaveLength(2)
      const [leaveFrames, leaveOptions] = animateMock.mock.calls[1] as [
        Array<Record<string, string>>,
        { duration: number; easing: string; fill: string },
      ]
      expect(leaveFrames[0].transform).toContain('translate3d(0px, 0px, 0)')
      expect(leaveFrames[1].transform).toContain('translate3d(-240px, -40px, 0)')
      expect(leaveFrames[1].transform).toContain('scale(0.875, 0.875)')
      expect(leaveOptions).toMatchObject({
        duration: 320,
        easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
        fill: 'both',
      })

      act(() => animations[1].onfinish?.())
      expect(document.querySelector('[data-lyrics-immersive-cover-morph]')).toBeNull()
      expect(normalCover).not.toHaveClass('motion-cover-hidden')
      await waitFor(
        () => expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeNull(),
        { timeout: 600 }
      )
      expect(document.querySelector('[data-lyrics-mode="normal"]')).not.toBeNull()
      expect(onClose).not.toHaveBeenCalled()
    } finally {
      if (originalAnimateDescriptor) {
        Object.defineProperty(Element.prototype, 'animate', originalAnimateDescriptor)
      } else {
        delete (Element.prototype as unknown as { animate?: unknown }).animate
      }
    }
  })

  it('低性能模式不创建歌词封面覆盖层，仍按原淡出退场', async () => {
    const onClose = vi.fn()
    document.documentElement.classList.add('low-performance')
    try {
      render(<LyricsView onClose={onClose} />)
      expect(document.querySelector('[data-lyrics-cover-morph]')).toBeNull()
      act(() => {
        window.dispatchEvent(new Event(CLOSE_LYRICS_EVENT))
      })
      expect(onClose).not.toHaveBeenCalled()
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1), { timeout: 600 })
    } finally {
      document.documentElement.classList.remove('low-performance')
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
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1), { timeout: 2200 })
  })

  it('歌词一（P4）不再渲染快捷操作，整窗任意位置右键都能调出完整歌词菜单', async () => {
    render(<LyricsView onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
    await waitFor(() => {
      expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
    })

    // 喜欢 / 隐藏 / 加入歌单 / 下一首播放全部收进右键菜单，不在主控台常驻
    expect(screen.queryByRole('button', { name: '添加到喜欢' })).toBeNull()
    expect(screen.queryByRole('button', { name: '隐藏歌曲' })).toBeNull()
    expect(screen.queryByRole('button', { name: '把当前歌曲加入歌单' })).toBeNull()
    expect(screen.queryByRole('button', { name: '把当前歌曲设为下一首播放' })).toBeNull()
    expect(screen.queryByText('下一首播放')).toBeNull()

    // 不止右侧歌词框：封面 / 主控台 / 整窗空白处右键都弹出同一套正常歌词菜单
    const classicRoot = document.querySelector('[data-lyrics-style="lightfield"]') as HTMLElement
    const contextTargets = [
      classicRoot,
      classicRoot.querySelector('.lyrics-10-cover-button') as HTMLElement,
      classicRoot.querySelector('.lyrics-classic-title') as HTMLElement,
      classicRoot.querySelector('[role="slider"][aria-label="播放进度"]') as HTMLElement,
    ]
    for (const target of contextTargets) {
      fireEvent.contextMenu(target)
      const menu = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
      expect(menu).toBeInTheDocument()
      const items = Array.from(menu.querySelectorAll('[role="menuitem"]')).map(
        (item) => item.textContent
      )
      expect(items).toEqual(expect.arrayContaining(['返回主界面']))
      // 关闭菜单，避免影响下一次断言
      fireEvent.keyDown(window, { key: 'Escape' })
    }
  })

  it('歌词一（P4）不再渲染底部播放条与底栏退出，右上角退出仍切回普通歌词页', async () => {
    const onClose = vi.fn()
    render(<LyricsView onClose={onClose} />)
    await screen.findByText('这是第一句歌词')
    fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
    await waitFor(() => {
      expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
    })

    expect(document.querySelector('.lyrics-immersive-dock')).toBeNull()
    expect(screen.queryByRole('button', { name: '退出全屏歌词，返回普通歌词页' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '退出全屏歌词' }))
    await waitFor(
      () => {
        expect(document.querySelector('[data-lyrics-mode="normal"]')).toBeInTheDocument()
      },
      { timeout: 2200 }
    )
    expect(onClose).not.toHaveBeenCalled()
  })

  it.runIf(IS_PRO_EDITION)(
    '样式4 底栏与字号控件右键也打开歌词菜单，舞台空白可拖动而歌词行保持可点击',
    async () => {
      localStorage.setItem('jlocal:lyrics-immersive-style', 'wild')
      try {
        render(<LyricsView onClose={() => {}} />)
        await screen.findByText('这是第一句歌词')
        fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="wild"]')).toBeInTheDocument()
        })

        // 整块沉浸舞台（包含底栏空白区）都接入歌词右键菜单，不再冒泡到空白区域提示
        const root = document.querySelector('[data-lyrics-style="wild"]') as HTMLElement
        expect(root).toHaveAttribute('data-context-hint')
        expect(root).toHaveAttribute('data-drag-region')

        const plusBtn = screen.getByRole('button', { name: '放大歌词' })
        fireEvent.contextMenu(plusBtn)
        expect(screen.getByRole('dialog', { name: '歌词字号与偏移调整' })).toBeInTheDocument()

        const dock = document.querySelector('.lyrics-wild-dock') as HTMLElement
        fireEvent.contextMenu(dock)
        expect(screen.getByRole('dialog', { name: '歌词字号与偏移调整' })).toBeInTheDocument()

        // 歌词行自身排除窗口拖动以保证点击跳转；舞台容器不再整块禁用拖动
        const line = document.querySelector('[data-line-index]') as HTMLElement
        expect(line).toHaveAttribute('data-no-drag')
        const pane = line.closest('[data-lyrics-scroll]')?.parentElement as HTMLElement
        expect(pane).not.toHaveAttribute('data-no-drag')
      } finally {
        localStorage.removeItem('jlocal:lyrics-immersive-style')
      }
    }
  )

  it.runIf(IS_PRO_EDITION)(
    '样式3 当前歌词锚定在视口约 47% 处，样式2 保持 30%，样式1 保持居中',
    async () => {
      localStorage.setItem('jlocal:lyrics-immersive-style', 'windows')
      localStorage.removeItem('jlocal:lyrics-font-size')
      try {
        render(<LyricsView onClose={() => {}} />)
        await screen.findByText('这是第一句歌词')
        fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="windows"]')).toBeInTheDocument()
        })

        // 模拟 600px 高的歌词视口，当前行中心位于内容流 60px 处（offsetTop 50 + 高度 20 / 2）
        const bindGeometry = (activeSelector: string) => {
          const scrollArea = document.querySelector('[data-lyrics-scroll]') as HTMLElement
          const activeRow = document
            .querySelector(activeSelector)
            ?.closest('[data-line-index]') as HTMLElement
          expect(scrollArea).not.toBeNull()
          expect(activeRow).not.toBeNull()
          Object.defineProperty(scrollArea, 'clientHeight', { configurable: true, value: 600 })
          Object.defineProperty(activeRow, 'offsetTop', { configurable: true, value: 50 })
          Object.defineProperty(activeRow, 'offsetHeight', { configurable: true, value: 20 })
        }

        // 样式3：当前行中心贴到视口 47%（282px），内容位移 282 - 60 = 222px
        bindGeometry('.lyrics-style2-hero-line')
        fireEvent.click(screen.getByRole('button', { name: '放大歌词' }))
        await waitFor(() => {
          expect(
            (document.querySelector('[data-lyrics-content]') as HTMLElement | null)?.style.transform
          ).toContain('translateY(222px)')
        })

        // 样式2：同样的 600px 视口落在 30% 锚点
        switchStyleViaContextMenu('2')
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="flat-fx"]')).toBeInTheDocument()
        })
        bindGeometry('.lyrics-fx-hero-line')
        fireEvent.click(screen.getByRole('button', { name: '缩小歌词' }))
        await waitFor(() => {
          expect(
            (document.querySelector('[data-lyrics-content]') as HTMLElement | null)?.style.transform
          ).toContain('translateY(120px)')
        })

        // 样式1：回到垂直居中（300 - 60 = 240px）
        switchStyleViaContextMenu('1')
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="lightfield"]')).toBeInTheDocument()
        })
        bindGeometry('.lg-lyric-capsule')
        // P4 的歌词一不再常驻字号加减键：经整窗右键菜单改字号，同样触发当前行重新居中
        fireEvent.contextMenu(document.querySelector('.lg-lyric-capsule') as HTMLElement)
        fireEvent.click(screen.getByRole('button', { name: '增大歌词字号' }))
        await waitFor(() => {
          expect(
            (document.querySelector('[data-lyrics-content]') as HTMLElement | null)?.style.transform
          ).toContain('translateY(240px)')
        })
      } finally {
        localStorage.removeItem('jlocal:lyrics-immersive-style')
        localStorage.removeItem('jlocal:lyrics-font-size')
      }
    }
  )

  it.runIf(IS_PRO_EDITION)(
    '原版与 Win 版当前歌词行留白充足，Win 版当前句逐字缩放且不依赖左右内边距缩进',
    async () => {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
      try {
        render(<LyricsView onClose={() => {}} />)
        await screen.findByText('这是第一句歌词')
        fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="lightfield"]')).toBeInTheDocument()
        })
        const classicLine = document
          .querySelector('.lg-lyric-capsule')
          ?.closest('[data-line-index]')
        expect(classicLine).toHaveClass('lyrics-p4-line', 'is-current')
        expect(classicLine?.querySelector('.lyrics-p4-line-inner')).toHaveClass('lg-lyric-capsule')

        switchStyleViaContextMenu('3')
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="windows"]')).toBeInTheDocument()
        })
        const winHero = document.querySelector('.lyrics-style2-hero-line')
        expect(winHero?.className).toContain('pt-2')
        expect(winHero?.className).toContain('pb-7')
        const heroContent = winHero?.firstElementChild as HTMLElement
        expect(heroContent.style.paddingLeft).toBe('')
        expect(heroContent.style.paddingRight).toBe('')
        const heroChars = Array.from(
          heroContent.querySelectorAll('.lyrics-style2-hero-main > span')
        ) as HTMLElement[]
        expect(heroChars.length).toBe(7)
        expect(heroChars.every((el) => parseFloat(el.style.fontSize) > 0.9)).toBe(true)
        expect(new Set(heroChars.map((el) => el.style.fontSize)).size).toBeGreaterThan(1)
      } finally {
        localStorage.removeItem('jlocal:lyrics-immersive-style')
      }
    }
  )

  it.runIf(IS_PRO_EDITION)('歌词样式统一由右键菜单切换，可切到样式4（狂野平面）', async () => {
    localStorage.removeItem('jlocal:lyrics-immersive-style')
    try {
      render(<LyricsView onClose={() => {}} />)
      await screen.findByText('这是第一句歌词')
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="lightfield"]')).toBeInTheDocument()
      })

      // 歌词样式统一由右键菜单切换，右下角不再有常驻样式切换点
      expect(screen.queryByRole('group', { name: '放大歌词界面风格' })).not.toBeInTheDocument()
      // 顶部右侧只保留退出按钮
      const topControls = document.querySelector('.lyrics-immersive-top-controls')
      expect(topControls?.querySelectorAll('button')).toHaveLength(1)

      let line = document.querySelector('[data-line-index]') as HTMLElement
      fireEvent.contextMenu(line)
      const styleDialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
      const wildStyleButton = Array.from(
        styleDialog.querySelectorAll('[role="menuitemradio"]')
      ).find((btn) => btn.textContent === '4') as HTMLElement
      fireEvent.click(wildStyleButton)
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="wild"]')).toBeInTheDocument()
      })
      const wildPlay = document.querySelector('.lyrics-wild-play') as HTMLElement
      expect(wildPlay.className).toContain('h-[72px]')
      expect(wildPlay.className).toContain('w-[72px]')
      expect(wildPlay.style.color).toMatch(/#fff|rgb\(255, 255, 255\)/i)
      // 播放键去掉外框色块，只留放大的图标
      expect(wildPlay.style.backgroundColor).toBe('')
      expect(wildPlay.style.boxShadow).toBe('')
      expect(wildPlay.querySelector('svg')?.getAttribute('width')).toBe('46')
      expect(document.querySelector('.lyrics-wild-hero')).toBeInTheDocument()
      // 左上角 NOW SINGING 标签补足留白，当前句与后续歌词之间留出间距
      expect(document.querySelector('.lyrics-wild-stamp')).toBeInTheDocument()
      expect(document.querySelector('.lyrics-wild-stamp')).toHaveTextContent('NOW SINGING')
      // 样式4 顶部不再渐隐（改用顶部实色的 wild-fade，避免边缘歌词被压暗）
      expect(document.querySelector('.lyrics-wild-fade')).toBeInTheDocument()
      expect(document.querySelector('.lyrics-style2-fade')).toBeNull()
      expect(document.querySelector('.lyrics-wild-hero-main')).toBeInTheDocument()
      expect(document.querySelector('[data-lyrics-style="wild"]')).toHaveAttribute(
        'data-wild-variant'
      )
      expect(document.querySelector('.lyrics-wild-hero-line')?.className).toContain('pb-10')
      // 右上角锐角三角形装饰已移除，只保留色块与圆环
      expect(document.querySelector('.lyrics-wild-tri')).toBeNull()
      expect(document.querySelector('.lyrics-wild-bars')).toBeNull()
      expect(document.querySelector('.lyrics-wild-geo-plus')).toBeNull()
      expect(document.querySelector('.lyrics-wild-geo-diamond')).toBeNull()
      expect(document.querySelector('.lyrics-wild-ring-b')).toBeNull()
      expect(document.querySelector('.lyrics-wild-mark')).toBeNull()
      // 右下角没有常驻样式切换点
      expect(screen.queryByRole('group', { name: '放大歌词界面风格' })).not.toBeInTheDocument()
      line = document.querySelector('[data-line-index]') as HTMLElement
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it('可按偏好进入样式 6（Apple DOM 扫光 62B6 定稿）并支持点行切换焦点', async () => {
    localStorage.setItem('jlocal:lyrics-immersive-style', 'apple-css')
    try {
      render(<LyricsView onClose={() => {}} />)
      await screen.findByText('这是第一句歌词')
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="apple-css"]')).toBeInTheDocument()
      })
      const root = document.querySelector('[data-apple-lyrics="css"]') as HTMLElement
      expect(root).not.toBeNull()
      expect(root).toHaveAttribute('data-apple-css-variant', '6-1-2b6')
      const rows = Array.from(root.querySelectorAll('.lyrics-apple-line'))
      expect(rows).toHaveLength(2)
      expect(rows[0]).toHaveClass('is-active')
      expect(root.querySelector('.lyrics-apple-line-text-sweep')).toBeInTheDocument()
      expect(root.querySelector('.lyrics-apple-play')).toBeInTheDocument()
      expect(root.querySelector('.lyrics-apple-mode')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '添加到喜欢' })).toBeInTheDocument()
      // 喜欢按钮只保留右侧播控区一个，左侧快捷区不再重复
      expect(root.querySelectorAll('button[aria-label="添加到喜欢"]')).toHaveLength(1)
      // 60 系列口径：取消进度条下方的字号加减与快捷操作区，保持界面干净
      expect(root.querySelector('.lyrics-apple-utility')).toBeNull()
      expect(screen.queryByRole('button', { name: '缩小歌词' })).toBeNull()
      expect(screen.queryByRole('button', { name: '放大歌词' })).toBeNull()
      expect(screen.queryByRole('button', { name: '隐藏歌曲' })).toBeNull()
      expect(screen.queryByRole('button', { name: '把当前歌曲加入歌单' })).toBeNull()
      // 上一首 / 下一首是完整双三角图标，不是竖线+单三角的 Lucide Skip*
      const skips = Array.from(root.querySelectorAll('.lyrics-apple-skip'))
      expect(skips).toHaveLength(2)
      for (const skip of skips) {
        const layers = skip.querySelectorAll('[data-apple-skip-icon]')
        expect(layers).toHaveLength(2)
        expect(skip.querySelectorAll('path')).toHaveLength(4)
      }
      expect(root.querySelector('.lyrics-apple-line-translation')).toBeNull()

      fireEvent.click(rows[1])
      await waitFor(() => {
        expect(rows[1]).toHaveClass('is-active')
        expect(rows[0]).not.toHaveClass('is-active')
      })
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it('6 号播控的播放模式循环与右侧喜欢按钮接到真实 store 动作', async () => {
    const originalCycle = usePlayQueueStore.getState().cyclePlayMode
    const originalToggleLike = useLibraryStore.getState().toggleLike
    const originalSettings = usePlayerSettingsStore.getState().settings
    const cycleSpy = vi.fn()
    const likeSpy = vi.fn().mockResolvedValue(undefined)
    usePlayQueueStore.setState({ cyclePlayMode: cycleSpy })
    useLibraryStore.setState({ toggleLike: likeSpy })
    usePlayerSettingsStore.setState({ settings: { ...originalSettings, playMode: 'list' } })
    localStorage.setItem('jlocal:lyrics-immersive-style', 'apple-css')
    try {
      render(<LyricsView onClose={() => {}} />)
      await screen.findByText('这是第一句歌词')
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="apple-css"]')).toBeInTheDocument()
      })

      fireEvent.click(screen.getByRole('button', { name: '顺序播放' }))
      expect(cycleSpy).toHaveBeenCalledTimes(1)

      fireEvent.click(screen.getByRole('button', { name: '添加到喜欢' }))
      await waitFor(() => expect(likeSpy).toHaveBeenCalledWith(mockSong.path, true))
    } finally {
      act(() => {
        usePlayQueueStore.setState({ cyclePlayMode: originalCycle })
        useLibraryStore.setState({ toggleLike: originalToggleLike })
        usePlayerSettingsStore.setState({ settings: originalSettings })
      })
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it.runIf(IS_PRO_EDITION)(
    'Pro 版可按偏好进入样式 7（整行柔光扫过），当前句整行点亮、不按词拆分',
    async () => {
      mockLyricsState.content = `[00:00.00]<00:00.00>这<00:00.20>是<00:00.40>第一句歌词<00:01.00>
[00:05.00]普通第二句`
      localStorage.setItem('jlocal:lyrics-immersive-style', 'apple-token')
      try {
        render(<LyricsView onClose={() => {}} />)
        await screen.findByText('这是第一句歌词')
        fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="apple-token-71"]')).toBeInTheDocument()
        })
        const root = document.querySelector('[data-apple-lyrics="token"]') as HTMLElement
        expect(root).not.toBeNull()
        expect(root).toHaveAttribute('data-apple-token-variant', '7-1')
        const rows = Array.from(root.querySelectorAll('.lyrics-apple-line'))
        expect(rows).toHaveLength(2)
        expect(rows[0]).toHaveClass('is-active')
        // 整行只保留一个 .lyrics-apple-token-line，不再按词拆成多个 [data-apple-token]
        const activeLine = rows[0].querySelector('[data-apple-token-line]') as HTMLElement
        expect(activeLine).not.toBeNull()
        expect(activeLine).toHaveClass('lyrics-apple-token-line-71')
        expect(activeLine.textContent).toBe('这是第一句歌词这是第一句歌词')
        expect(rows[0].querySelectorAll('[data-apple-token]')).toHaveLength(1)
        expect(rows[0].querySelector('.lyrics-apple-token-line-71-base')?.textContent).toBe(
          '这是第一句歌词'
        )
        expect(rows[0].querySelector('.lyrics-apple-token-line-71-sweep')?.textContent).toBe(
          '这是第一句歌词'
        )
        expect(rows[1].querySelector('[data-apple-token]')).toBeNull()

        fireEvent.click(rows[1])
        await waitFor(() => {
          expect(rows[1]).toHaveClass('is-active')
          const nextActive = rows[1].querySelector('[data-apple-token-line]') as HTMLElement
          expect(nextActive).not.toBeNull()
          expect(rows[1].querySelector('.lyrics-apple-token-line-71-base')?.textContent).toBe(
            '普通第二句'
          )
          expect(rows[0].querySelector('[data-apple-token]')).toBeNull()
        })
      } finally {
        mockLyricsState.content = '[00:00.00]这是第一句歌词\n[00:05.00]这是第二句歌词'
        localStorage.removeItem('jlocal:lyrics-immersive-style')
      }
    }
  )

  it.runIf(!IS_PRO_EDITION)('标准版忽略 Pro 专属的样式7 偏好并回退默认样式', async () => {
    localStorage.setItem('jlocal:lyrics-immersive-style', 'apple-token')
    try {
      render(<LyricsView onClose={() => {}} />)
      await screen.findByText('这是第一句歌词')
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
      })
      expect(document.querySelector('[data-lyrics-style="apple-token"]')).toBeNull()
      expect(document.querySelector('.lyrics-apple-root')).toBeNull()
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it('普通歌词右键菜单第一项为「进入全屏歌词」，点击后进入沉浸模式', async () => {
    localStorage.removeItem('jlocal:lyrics-immersive-style')
    try {
      render(<LyricsView onClose={() => {}} />)
      const line = (await screen.findByText('这是第一句歌词')).closest(
        '[data-line-index]'
      ) as HTMLElement
      fireEvent.contextMenu(line)
      const dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
      const buttons = Array.from(dialog.querySelectorAll('button'))
      expect(buttons[0].textContent).toContain('进入全屏歌词')
      expect(buttons[0].getAttribute('role')).toBe('menuitem')

      fireEvent.click(buttons[0])
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
      })
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: '歌词字号与偏移调整' })).not.toBeInTheDocument()
      })
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it.runIf(!IS_PRO_EDITION)('标准版忽略旧版保存的隐藏样式偏好并统一回退样式 1', async () => {
    try {
      for (const legacy of [
        'windows',
        'flat-fx',
        'apple-css-2',
        'wild',
        'apple-token',
        'lightfield',
      ]) {
        localStorage.setItem('jlocal:lyrics-immersive-style', legacy)
        const { unmount } = render(<LyricsView onClose={() => {}} />)
        await screen.findByText('这是第一句歌词')
        fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
        })
        expect(document.querySelector('[data-lyrics-style="lightfield"]')).toBeInTheDocument()
        expect(document.querySelector('[data-lyrics-style="wild"]')).toBeNull()
        expect(document.querySelector('[data-lyrics-style="windows"]')).toBeNull()
        expect(document.querySelector('[data-lyrics-style="flat-fx"]')).toBeNull()
        expect(document.querySelector('[data-lyrics-style="apple-css-2"]')).toBeNull()

        const line = document.querySelector('[data-line-index]') as HTMLElement
        fireEvent.contextMenu(line)
        const dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
        const styleButtons = Array.from(
          dialog.querySelectorAll('[role="menuitemradio"]')
        ) as HTMLElement[]
        expect(styleButtons.map((btn) => btn.textContent)).toEqual(['1', '12', '6'])
        unmount()
      }
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it.runIf(IS_PRO_EDITION)(
    '沉浸歌词右键菜单第一项为「返回主界面」，第二项可切换当前构建支持的歌词样式并退出沉浸模式',
    async () => {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
      try {
        render(<LyricsView onClose={() => {}} />)
        await screen.findByText('这是第一句歌词')
        fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
        })

        let line = document.querySelector('[data-line-index]') as HTMLElement
        fireEvent.contextMenu(line)
        let dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
        let buttons = Array.from(dialog.querySelectorAll('button'))
        expect(buttons[0].textContent).toContain('返回主界面')
        expect(buttons[0].getAttribute('role')).toBe('menuitem')

        // 第二个选项：歌词样式区，选项按当前构建显示 1-4、6-7 或 1-3、6
        expect(dialog.textContent).toContain('歌词样式')
        expect(dialog.textContent).not.toContain('开发中')
        const styleButtons = Array.from(
          dialog.querySelectorAll('[role="menuitemradio"]')
        ) as HTMLElement[]
        expect(styleButtons.map((btn) => btn.textContent)).toEqual([
          '1',
          '2',
          '3',
          '4',
          '6',
          '7-1',
          '7-2',
          '12',
        ])
        expect(styleButtons[0]).toHaveAttribute('aria-checked', 'true')
        expect(styleButtons[1]).toHaveAttribute('aria-checked', 'false')

        fireEvent.click(styleButtons[1])
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="flat-fx"]')).toBeInTheDocument()
        })
        expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('flat-fx')
        await waitFor(() => {
          expect(
            screen.queryByRole('dialog', { name: '歌词字号与偏移调整' })
          ).not.toBeInTheDocument()
        })

        line = document.querySelector('[data-line-index]') as HTMLElement
        fireEvent.contextMenu(line)
        dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
        buttons = Array.from(dialog.querySelectorAll('button'))
        const reopenedStyleButtons = Array.from(
          dialog.querySelectorAll('[role="menuitemradio"]')
        ) as HTMLElement[]
        expect(reopenedStyleButtons[1]).toHaveAttribute('aria-checked', 'true')

        fireEvent.click(buttons[0])
        await waitFor(
          () => {
            expect(document.querySelector('[data-lyrics-mode="normal"]')).toBeInTheDocument()
          },
          { timeout: 2200 }
        )
      } finally {
        localStorage.removeItem('jlocal:lyrics-immersive-style')
      }
    }
  )

  it.runIf(!IS_PRO_EDITION)(
    '标准版沉浸歌词右键菜单样式区含 1 / 12 / 6，可切到 6 并返回主界面',
    async () => {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
      try {
        render(<LyricsView onClose={() => {}} />)
        await screen.findByText('这是第一句歌词')
        fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
        })

        let line = document.querySelector('[data-line-index]') as HTMLElement
        fireEvent.contextMenu(line)
        let dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
        let buttons = Array.from(dialog.querySelectorAll('button'))
        expect(buttons[0].textContent).toContain('返回主界面')
        expect(buttons[0].getAttribute('role')).toBe('menuitem')

        const styleButtons = Array.from(
          dialog.querySelectorAll('[role="menuitemradio"]')
        ) as HTMLElement[]
        expect(styleButtons.map((btn) => btn.textContent)).toEqual(['1', '12', '6'])
        expect(styleButtons[0]).toHaveAttribute('aria-checked', 'true')
        expect(styleButtons[1]).toHaveAttribute('aria-checked', 'false')

        fireEvent.click(styleButtons[2])
        await waitFor(() => {
          expect(document.querySelector('[data-lyrics-style="apple-css"]')).toBeInTheDocument()
        })
        expect(document.querySelector('[data-apple-css-variant="6-1-2b6"]')).toBeInTheDocument()
        expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('apple-css')
        await waitFor(() => {
          expect(
            screen.queryByRole('dialog', { name: '歌词字号与偏移调整' })
          ).not.toBeInTheDocument()
        })

        line = document.querySelector('[data-line-index]') as HTMLElement
        fireEvent.contextMenu(line)
        dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
        buttons = Array.from(dialog.querySelectorAll('button'))
        const reopenedStyleButtons = Array.from(
          dialog.querySelectorAll('[role="menuitemradio"]')
        ) as HTMLElement[]
        expect(reopenedStyleButtons[2]).toHaveAttribute('aria-checked', 'true')

        fireEvent.click(buttons[0])
        await waitFor(
          () => {
            expect(document.querySelector('[data-lyrics-mode="normal"]')).toBeInTheDocument()
          },
          { timeout: 2200 }
        )
      } finally {
        localStorage.removeItem('jlocal:lyrics-immersive-style')
      }
    }
  )
})
