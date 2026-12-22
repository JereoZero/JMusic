import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor, act, fireEvent } from '../../test/utils'
import LyricsView from '../LyricsView'
import { CLOSE_LYRICS_EVENT } from '../../hooks'
import { useEntityNavStore } from '../../stores/entityNavStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import { useCoverStore } from '../../stores/coverStore'
import { useBackgroundStore } from '../../stores/backgroundStore'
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

  it('渐变 / 模糊背景主题下普通歌词页只叠半透明专辑色，让整屏背景穿透', async () => {
    useBackgroundStore.setState({ mode: 'gradient-3' })
    try {
      render(<LyricsView onClose={vi.fn()} />)
      await waitFor(() => expect(screen.getByText('这是第一句歌词')).toBeInTheDocument())
      const bg = document.querySelector('[data-lyrics-background="theme"]') as HTMLElement
      expect(bg).not.toBeNull()
      expect(bg.style.backgroundColor).toContain('color-mix')
    } finally {
      useBackgroundStore.setState({ mode: 'default' })
    }
  })

  it('歌词字号浮层为平面纯色并参考底边栏深度，随专辑色平滑过渡', async () => {
    const prevColors = useCoverStore.getState().colors
    act(() => {
      useCoverStore.setState({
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
        useCoverStore.setState({ colors: prevColors })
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
    // 直接挂在滚动容器下（与带 mask 的歌词视口同级），不会被歌词视口的 overflow-hidden 裁掉
    expect(resumeBtn.parentElement).toBe(scrollArea)

    fireEvent.click(resumeBtn)
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '回到当前播放' })).toBeNull()
    })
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

  it('右键菜单可微调当前歌曲的歌词偏移并持久化，提前在上、延后在下', async () => {
    localStorage.removeItem('jlocal:lyrics-offset-ms')
    render(<LyricsView onClose={vi.fn()} />)
    const secondLine = await screen.findByText('这是第二句歌词')
    const row = secondLine.closest('[data-line-index]') as HTMLElement

    fireEvent.contextMenu(row)
    const earlier = screen.getByRole('button', { name: '歌词提前 0.5 秒' })
    const later = screen.getByRole('button', { name: '歌词延后 0.5 秒' })
    expect(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.click(later)
    expect(JSON.parse(localStorage.getItem('jlocal:lyrics-offset-by-song') || '{}')).toEqual({
      '/test/song.mp3': 500,
    })
    expect(screen.getAllByText('延后 0.5s').length).toBeGreaterThan(0)

    fireEvent.click(earlier)
    expect(JSON.parse(localStorage.getItem('jlocal:lyrics-offset-by-song') || '{}')).toEqual({})

    fireEvent.click(later)
    fireEvent.click(screen.getByRole('button', { name: '归零' }))
    expect(JSON.parse(localStorage.getItem('jlocal:lyrics-offset-by-song') || '{}')).toEqual({})
    localStorage.removeItem('jlocal:lyrics-offset-by-song')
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

    fireEvent.click(screen.getByRole('button', { name: '重置' }))
    expect(row.style.fontSize).toBe('24px')

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(screen.queryByRole('dialog', { name: '歌词字号与偏移调整' })).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    localStorage.removeItem('jlocal:lyrics-font-size')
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
      { timeout: 2200 }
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
      { timeout: 2200 }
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
      const classicRoot = document.querySelector('[data-lyrics-style="classic"]')
      expect(classicRoot).toBeInTheDocument()
      expect(classicRoot).toHaveAttribute('data-lyrics-playing', 'true')
      expect(document.querySelectorAll('.lg-glass').length).toBeGreaterThan(0)
      expect(document.querySelector('.lg-cover-pop-play')).toBeInTheDocument()
      const sharedTopControls = document.querySelector('.lyrics-immersive-top-controls')
      expect(sharedTopControls).toBeInTheDocument()
      expect(sharedTopControls?.className).toContain('right-6')
      expect(sharedTopControls?.className).toContain('top-5')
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
      expect(screen.getByRole('button', { name: '切换到平面特效歌词界面' })).toHaveAttribute(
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
      // 样式2 去掉左侧专辑图 / 介绍栏：不再提供专辑 / 歌手入口，播放控制保留在底部弱化播放条
      expect(screen.queryByRole('button', { name: '添加到喜欢' })).toBeNull()
      expect(screen.queryByRole('button', { name: '查看专辑 Test Album' })).toBeNull()
      expect(screen.getByRole('button', { name: '暂停播放' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '上一首' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '下一首' })).toBeInTheDocument()
      expect(document.querySelector('.lyrics-dock-progress')).toBeInTheDocument()
      expect(screen.queryByText('NOW SINGING')).toBeNull()
      expect(screen.queryByRole('button', { name: '把当前歌曲设为下一首播放' })).toBeNull()
      expect(screen.getAllByText('这是第一句歌词').length).toBeGreaterThan(0)
      // 样式2 改为纯平面海报风格：不再有液态玻璃 / 玻璃镜片 / LIQUID 标识
      expect(document.querySelector('.lg-cover-lens')).toBeNull()
      expect(document.querySelectorAll('.lg-glass').length).toBe(0)
      expect(document.querySelector('.lyrics-liquid-fx')).toBeNull()
      expect(screen.queryAllByText('LIQUID')).toHaveLength(0)
      expect(screen.queryByText('FLAT')).toBeNull()
      // 样式2 去掉顶部信息条与底部操作提示条，右上角控件与其它样式共用固定位置
      expect(screen.queryByText('LYRICS')).toBeNull()
      expect(screen.queryByText(/滚轮浏览 · 点击歌词跳转/)).toBeNull()
      const style2TopControls = document.querySelector('.lyrics-immersive-top-controls')
      expect(style2TopControls).toHaveClass('right-6', 'top-5')
      expect(document.querySelector('.lyrics-style2-pane')).toBeInTheDocument()
      const pane = document.querySelector('.lyrics-style2-pane')
      expect(pane?.className).not.toContain('border')
      expect(pane?.className).not.toContain('rounded-')
      // 当前歌词使用随应用打包的 JLocal 展示字体，并带有变体数据属性
      const flatHero = document.querySelector('.lyrics-style2-hero') as HTMLElement
      expect(flatHero).toBeInTheDocument()
      expect(flatHero.style.getPropertyValue('--hero-font')).toMatch(
        /JLocal (Smiley Sans|ZCOOL KuaiLe)/
      )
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

      // 再切到第三套「平面特效」：右上角第三个圆点，布局与播放控制保持可用
      fireEvent.click(screen.getByRole('button', { name: '切换到平面特效歌词界面' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="flat-fx"]')).toBeInTheDocument()
      })
      expect(document.querySelector('[data-lyrics-style="windows"]')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: '切换到平面特效歌词界面' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
      expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('flat-fx')
      expect(screen.queryByText('LIQUID FX')).toBeNull()
      const fxTopControls = document.querySelector('.lyrics-immersive-top-controls')
      expect(fxTopControls).toHaveClass('right-6', 'top-5')
      expect(document.querySelector('.lyrics-liquid-fx')).toBeInTheDocument()
      expect(document.querySelectorAll('.lg-glass').length).toBeGreaterThan(0)
      expect(document.querySelector('.lg-cover-lens')).toBeInTheDocument()
      expect(document.querySelector('.lg-cover-pop-play')).toBeInTheDocument()
      expect(screen.getAllByText('这是第一句歌词').length).toBeGreaterThan(0)
      expect(screen.getByRole('button', { name: '退出全屏歌词' })).toBeInTheDocument()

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

  it('Agent 指定样式请求直接进入对应沉浸样式，并在新请求时切换', async () => {
    localStorage.removeItem('jlocal:lyrics-immersive-style')
    try {
      const { rerender } = render(
        <LyricsView onClose={() => {}} agentStyleRequest={{ style: 'flat-fx', seq: 1 }} />
      )
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="flat-fx"]')).toBeInTheDocument()
      })
      expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('flat-fx')
      expect(screen.getByRole('button', { name: '退出全屏歌词' })).toBeInTheDocument()

      rerender(<LyricsView onClose={() => {}} agentStyleRequest={{ style: 'windows', seq: 2 }} />)
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="windows"]')).toBeInTheDocument()
      })
      expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('windows')

      rerender(<LyricsView onClose={() => {}} agentStyleRequest={{ style: 'wild', seq: 3 }} />)
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="wild"]')).toBeInTheDocument()
      })
      expect(localStorage.getItem('jlocal:lyrics-immersive-style')).toBe('wild')
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it('样式切换按钮的悬停提示为 样式1 / 样式2 / 样式3 / 样式4', async () => {
    localStorage.removeItem('jlocal:lyrics-immersive-style')
    try {
      render(<LyricsView onClose={() => {}} />)
      await screen.findByText('这是第一句歌词')
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
      })
      const tips = screen.getAllByRole('tooltip').map((el) => el.textContent)
      expect(tips).toEqual(expect.arrayContaining(['样式1', '样式2', '样式3', '样式4']))
      expect(tips.join('|')).not.toContain('液态玻璃')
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
      expect(screen.getByRole('button', { name: '暂停播放' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '上一首' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '下一首' })).toBeInTheDocument()
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it('会恢复上次选择的平面特效放大歌词界面风格', async () => {
    localStorage.setItem('jlocal:lyrics-immersive-style', 'flat-fx')
    try {
      render(<LyricsView onClose={() => {}} />)
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="flat-fx"]')).toBeInTheDocument()
      })
      expect(screen.getByRole('button', { name: '切换到平面特效歌词界面' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
      expect(screen.getByRole('button', { name: '查看专辑 Test Album' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '查看歌手 Test Artist' })).toBeInTheDocument()
      expect(screen.getAllByText('这是第一句歌词').length).toBeGreaterThan(0)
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
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1), { timeout: 2200 })
  })

  it('沉浸歌词快捷操作：喜欢 / 隐藏 / 加入歌单（不再提供下一首播放）', async () => {
    const toggleLike = vi.fn()
    const toggleHidden = vi.fn()
    const openAdd = vi.fn()
    const prevLike = useLibraryStore.getState().toggleLike
    const prevHidden = useLibraryStore.getState().toggleHidden
    const prevOpenAdd = usePlaylistDialogStore.getState().openAdd
    useLibraryStore.setState({
      toggleLike,
      toggleHidden,
      likedPaths: new Set(),
      hiddenPaths: new Set(),
    })
    usePlaylistDialogStore.setState({ openAdd })

    try {
      render(<LyricsView onClose={() => {}} />)
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
      })

      fireEvent.click(screen.getByRole('button', { name: '添加到喜欢' }))
      expect(toggleLike).toHaveBeenCalledWith(mockSong.path, true)

      fireEvent.click(screen.getByRole('button', { name: '隐藏歌曲' }))
      expect(toggleHidden).toHaveBeenCalledWith(mockSong.path)

      fireEvent.click(screen.getByRole('button', { name: '把当前歌曲加入歌单' }))
      expect(openAdd).toHaveBeenCalledWith([mockSong.path], expect.any(Object))

      // 放大歌词里歌曲已在播放，不再显示「下一首播放」快捷按钮
      expect(screen.queryByRole('button', { name: '把当前歌曲设为下一首播放' })).toBeNull()
      expect(screen.queryByText('下一首播放')).toBeNull()
    } finally {
      useLibraryStore.setState({
        toggleLike: prevLike,
        toggleHidden: prevHidden,
        likedPaths: new Set(),
        hiddenPaths: new Set(),
      })
      usePlaylistDialogStore.setState({ openAdd: prevOpenAdd })
    }
  })

  it('放大歌词点击底部小封面按钮切回普通歌词页', async () => {
    const onClose = vi.fn()
    render(<LyricsView onClose={onClose} />)
    await screen.findByText('这是第一句歌词')
    fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
    await waitFor(() => {
      expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
    })

    const coverExit = screen.getByRole('button', { name: '退出全屏歌词，返回普通歌词页' })
    expect(coverExit).toHaveAttribute('data-no-drag')
    fireEvent.click(coverExit)
    await waitFor(
      () => {
        expect(document.querySelector('[data-lyrics-mode="normal"]')).toBeInTheDocument()
      },
      { timeout: 2200 }
    )
    expect(onClose).not.toHaveBeenCalled()
  })

  it('样式2 当前歌词锚定在视口约 42% 处，样式3 保持 30%，样式1 保持居中', async () => {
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

      // 样式2：当前行中心贴到视口 42%（252px），内容位移 252 - 60 = 192px
      bindGeometry('.lyrics-style2-hero-line')
      fireEvent.click(screen.getByRole('button', { name: '放大歌词' }))
      await waitFor(() => {
        expect(
          (document.querySelector('[data-lyrics-content]') as HTMLElement | null)?.style.transform
        ).toContain('translateY(192px)')
      })

      // 样式3：同样落在 30% 锚点
      fireEvent.click(screen.getByRole('button', { name: '切换到平面特效歌词界面' }))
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
      fireEvent.click(screen.getByRole('button', { name: '切换到原版歌词界面' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="classic"]')).toBeInTheDocument()
      })
      bindGeometry('.lg-lyric-capsule')
      fireEvent.click(screen.getByRole('button', { name: '放大歌词' }))
      await waitFor(() => {
        expect(
          (document.querySelector('[data-lyrics-content]') as HTMLElement | null)?.style.transform
        ).toContain('translateY(240px)')
      })
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
      localStorage.removeItem('jlocal:lyrics-font-size')
    }
  })

  it('原版与 Win 版当前歌词行留白充足，Win 版当前句逐字缩放且不依赖左右内边距缩进', async () => {
    localStorage.removeItem('jlocal:lyrics-immersive-style')
    try {
      render(<LyricsView onClose={() => {}} />)
      await screen.findByText('这是第一句歌词')
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="classic"]')).toBeInTheDocument()
      })
      const classicLine = document.querySelector('.lg-lyric-capsule')?.closest('[data-line-index]')
      expect(classicLine?.className).toContain('px-7')

      fireEvent.click(screen.getByRole('button', { name: '切换到 Windows 适配歌词界面' }))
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
  })

  it('样式切换点固定在右下角竖向排列，可切到样式4（狂野平面）', async () => {
    localStorage.removeItem('jlocal:lyrics-immersive-style')
    try {
      render(<LyricsView onClose={() => {}} />)
      await screen.findByText('这是第一句歌词')
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="classic"]')).toBeInTheDocument()
      })

      const switcher = screen.getByRole('group', { name: '放大歌词界面风格' })
      expect(switcher.className).toContain('absolute')
      expect(switcher.className).toContain('right-4')
      expect(switcher.className).toContain('bottom-32')
      expect(switcher.className).toContain('flex-col')
      expect(switcher.querySelectorAll('button')).toHaveLength(4)
      // 顶部右侧只保留退出按钮，样式点不再跟它挤在一起
      const topControls = document.querySelector('.lyrics-immersive-top-controls')
      expect(topControls?.querySelectorAll('button')).toHaveLength(1)

      fireEvent.click(screen.getByRole('button', { name: '切换到狂野平面歌词界面' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-style="wild"]')).toBeInTheDocument()
      })
      expect(screen.getByRole('button', { name: '切换到狂野平面歌词界面' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
      const wildPlay = document.querySelector('.lyrics-wild-play') as HTMLElement
      expect(wildPlay.className).toContain('h-[72px]')
      expect(wildPlay.className).toContain('w-[72px]')
      expect(wildPlay.style.color).toMatch(/#fff|rgb\(255, 255, 255\)/i)
      expect(document.querySelector('.lyrics-wild-hero')).toBeInTheDocument()
      // 背景用清晰三角与竖条替换右上角低对比圆环 / 大字标
      expect(document.querySelector('.lyrics-wild-tri')).toBeInTheDocument()
      expect(document.querySelector('.lyrics-wild-bars')).toBeInTheDocument()
      expect(document.querySelector('.lyrics-wild-ring-b')).toBeNull()
      expect(document.querySelector('.lyrics-wild-mark')).toBeNull()
      // 样式4 的样式点与样式1/2/3 共用同一锚点
      const wildSwitcher = screen.getByRole('group', { name: '放大歌词界面风格' })
      expect(wildSwitcher.className).toContain('right-4')
      expect(wildSwitcher.className).toContain('bottom-32')
      expect(wildSwitcher.className).toContain('flex-col')
    } finally {
      localStorage.removeItem('jlocal:lyrics-immersive-style')
    }
  })

  it('沉浸歌词右键菜单第一项为「返回常规界面」，点击后退出沉浸模式', async () => {
    localStorage.removeItem('jlocal:lyrics-immersive-style')
    try {
      render(<LyricsView onClose={() => {}} />)
      await screen.findByText('这是第一句歌词')
      fireEvent.click(screen.getByRole('button', { name: '全屏歌词' }))
      await waitFor(() => {
        expect(document.querySelector('[data-lyrics-mode="immersive"]')).toBeInTheDocument()
      })

      const line = document.querySelector('[data-line-index]') as HTMLElement
      fireEvent.contextMenu(line)
      const dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
      const buttons = Array.from(dialog.querySelectorAll('button'))
      expect(buttons[0].textContent).toContain('返回常规界面')
      expect(buttons[0].getAttribute('role')).toBe('menuitem')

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
  })
})
