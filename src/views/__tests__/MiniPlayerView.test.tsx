import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, createEvent, act } from '../../test/utils'
import MiniPlayerView, {
  MINI_EXIT_HINT_DELAY_MS,
  MINI_TITLE_TIP_DELAY_MS,
  MINI_WHEEL_SEEK_DELAY_MS,
} from '../MiniPlayerView'
import { HOVER_HINT_SHOW_DELAY_MS } from '../../components/Tooltip'
import { useMiniQueueStore } from '../../stores/miniQueueStore'
import { usePlayerStore } from '../../stores/playerStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerSettingsStore, usePlayQueueStore } from '../../stores/playQueueStore'
import { useMiniLyricsStore } from '../../stores/miniLyricsStore'
import { toggleMiniLyricsPanel } from '../../stores/miniPanels'
import { useSongMenuStore } from '../../stores/songMenuStore'
import type { Song } from '../../types'
import { clearAlbumCoverPathRegistry, syncAlbumCoverPaths } from '../../utils/albumCoverCache'

const windowMocks = vi.hoisted(() => ({ minimize: vi.fn() }))
const menuMocks = vi.hoisted(() => ({ showMiniSongMenu: vi.fn() }))
const popupMocks = vi.hoisted(() => ({
  prewarmMiniPopup: vi.fn().mockResolvedValue(undefined),
  hideMiniPopup: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => windowMocks,
}))

vi.mock('../../utils/miniContextMenu', () => ({
  showMiniSongMenu: menuMocks.showMiniSongMenu,
}))

vi.mock('../../utils/miniPopup', () => popupMocks)

// 平台标记可切换：Windows / macOS 的 mini 右键菜单都带「最小化」
const platformMock = vi.hoisted(() => ({ isWindows: true, isMacOS: false }))
vi.mock('../../utils/platform', () => platformMock)

// 封面走 Tauri IPC，与 mini 模式交互无关：桩掉避免异步噪音；按需打开以覆盖预模糊层
const coverMock = vi.hoisted(() => ({
  value: null as string | null,
  path: undefined as string | undefined,
}))
vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: coverMock.value, isLoading: false, isSettled: true }),
  useRetainedSongCover: (path?: string) => {
    coverMock.path = path
    return { cover: coverMock.value, isLoading: false, isSettled: true }
  },
  prefetchCovers: vi.fn(),
}))

vi.mock('../../utils/miniControlBlur', () => ({
  getCachedMiniControlBlur: () => 'data:image/png;base64,AAAA',
  preblurMiniControlCover: vi.fn(),
}))

// 歌词走 IPC + LRC 解析，这里直接控制「当前歌词窗口」的返回值
const lyric = vi.hoisted(() => ({
  lines: [] as string[],
  activeIndex: -1,
  hasLyrics: false,
}))
vi.mock('../../hooks/useCurrentLyricLine', () => ({
  useCurrentLyricWindow: () => lyric,
}))

function makeSong(id: string, title: string, artist: string, album: string, path: string): Song {
  return {
    id,
    title,
    artist,
    album,
    duration: 200,
    path,
    created_at: '2026-01-01T00:00:00Z',
  }
}

const SONG = makeSong('1', '晴天', '周杰伦', '叶惠美', '/music/1.mp3')

describe('MiniPlayerView', () => {
  beforeEach(() => {
    platformMock.isWindows = true
    platformMock.isMacOS = false
    usePlayerStore.setState({
      currentSong: SONG,
      isPlaying: true,
      currentTime: 50,
      duration: 200,
    })
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
    usePlayQueueStore.setState({ queue: [], originalQueue: [], currentIndex: -1 })
    useLibraryStore.setState({ likedPaths: new Set(), hiddenPaths: new Set() })
    useMiniLyricsStore.setState({ open: false })
    useMiniQueueStore.setState({ open: false })
    useSongMenuStore.setState({ menu: null, propertiesSong: null })
    localStorage.clear()
    windowMocks.minimize.mockReset().mockResolvedValue(undefined)
    menuMocks.showMiniSongMenu.mockReset().mockResolvedValue(undefined)
    lyric.lines = []
    lyric.activeIndex = -1
    lyric.hasLyrics = false
    coverMock.value = null
    coverMock.path = undefined
    clearAlbumCoverPathRegistry()
  })

  it('封面按专辑代表曲目路径加载，与主界面保持同一张图', () => {
    const songA = makeSong('a1', '第一首', '周杰伦', '叶惠美', '/music/a1.mp3')
    const songB = makeSong('a2', '第二首', '周杰伦', '叶惠美', '/music/a2.mp3')
    syncAlbumCoverPaths([songA, songB])
    usePlayerStore.setState({ currentSong: songB })

    render(<MiniPlayerView />)

    expect(coverMock.path).toBe(songA.path)
  })

  it('只展示当前歌曲：标题与歌手，没有队列', () => {
    render(<MiniPlayerView />)

    expect(screen.getByText('晴天')).toBeInTheDocument()
    expect(screen.getByText('周杰伦')).toBeInTheDocument()
    // mini 模式只留专辑图，不再有播放队列
    expect(screen.queryByText('播放队列')).not.toBeInTheDocument()
  })

  it('悬停先显示歌名与歌手，停留一段时间后在「双击返回」右侧追加「滚轮调整进度条」提示', () => {
    vi.useFakeTimers()
    try {
      const onExit = vi.fn()
      render(<MiniPlayerView onExit={onExit} />)
      const frame = document.querySelector('[data-mini-album-frame]') as HTMLElement
      const cover = screen.getByLabelText('双击专辑封面返回正常模式')
      expect(cover).not.toHaveAttribute('title')
      expect(screen.queryByText('双击返回')).not.toBeInTheDocument()
      expect(screen.queryByText('滚轮调整进度条')).not.toBeInTheDocument()

      fireEvent.mouseEnter(frame)
      expect(screen.getByText('晴天')).toBeInTheDocument()
      expect(screen.getByText('周杰伦')).toBeInTheDocument()
      expect(screen.queryByText('双击返回')).not.toBeInTheDocument()
      expect(screen.queryByText('滚轮调整进度条')).not.toBeInTheDocument()

      act(() => {
        vi.advanceTimersByTime(MINI_EXIT_HINT_DELAY_MS - 1)
      })
      expect(screen.queryByText('双击返回')).not.toBeInTheDocument()
      expect(screen.queryByText('滚轮调整进度条')).not.toBeInTheDocument()
      act(() => {
        vi.advanceTimersByTime(1)
      })
      const hint = document.querySelector('[data-mini-exit-hint]') as HTMLElement
      expect(hint).not.toBeNull()
      expect(screen.getByText('双击返回')).toBeInTheDocument()
      expect(screen.getByText('滚轮调整进度条')).toBeInTheDocument()
      expect(hint).toHaveTextContent('双击返回滚轮调整进度条')
      expect(hint).toHaveClass('whitespace-nowrap')

      fireEvent.mouseLeave(frame)
      expect(screen.queryByText('双击返回')).not.toBeInTheDocument()
      expect(screen.queryByText('滚轮调整进度条')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('标题或歌手被截断时，悬停小窗停留后弹出完整歌名与歌手', () => {
    vi.useFakeTimers()
    try {
      render(<MiniPlayerView />)
      const frame = document.querySelector('[data-mini-album-frame]') as HTMLElement
      const titleArea = document.querySelector('[data-mini-title-area]') as HTMLElement
      expect(titleArea.className).toContain('pointer-events-none')
      const titleEl = screen.getByText('晴天')
      const artistEl = screen.getByText('周杰伦')
      Object.defineProperty(titleEl, 'scrollWidth', { configurable: true, value: 180 })
      Object.defineProperty(titleEl, 'clientWidth', { configurable: true, value: 60 })
      Object.defineProperty(artistEl, 'scrollWidth', { configurable: true, value: 40 })
      Object.defineProperty(artistEl, 'clientWidth', { configurable: true, value: 60 })

      fireEvent.mouseEnter(frame)
      expect(document.querySelector('[data-mini-full-title-tip]')).toBeNull()
      act(() => {
        vi.advanceTimersByTime(MINI_TITLE_TIP_DELAY_MS - 1)
      })
      expect(document.querySelector('[data-mini-full-title-tip]')).toBeNull()
      act(() => {
        vi.advanceTimersByTime(1)
      })
      const tip = document.querySelector('[data-mini-full-title-tip]') as HTMLElement
      expect(tip).not.toBeNull()
      expect(tip).toHaveTextContent('晴天')
      expect(tip).toHaveTextContent('周杰伦')

      fireEvent.mouseLeave(frame)
      expect(document.querySelector('[data-mini-full-title-tip]')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('鼠标停在小窗内切歌，歌名更新后仍会重新检测截断并显示完整信息', () => {
    vi.useFakeTimers()
    try {
      render(<MiniPlayerView />)
      const frame = document.querySelector('[data-mini-album-frame]') as HTMLElement
      const mockTruncated = (text: string) => {
        const el = screen.getByText(text)
        Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 200 })
        Object.defineProperty(el, 'clientWidth', { configurable: true, value: 60 })
      }
      mockTruncated('晴天')
      fireEvent.mouseEnter(frame)
      act(() => {
        vi.advanceTimersByTime(MINI_TITLE_TIP_DELAY_MS)
      })
      expect(document.querySelector('[data-mini-full-title-tip]')).toHaveTextContent('晴天')

      // 指针没有离开标题区域时切歌：旧提示先隐藏，再按新歌名重新弹出
      const nextSong = makeSong(
        '2',
        '这是一首名字很长很长会被截断的歌',
        '周杰伦',
        '叶惠美',
        '/music/2.mp3'
      )
      act(() => {
        usePlayerStore.setState({ currentSong: nextSong })
      })
      expect(document.querySelector('[data-mini-full-title-tip]')).toBeNull()
      mockTruncated('这是一首名字很长很长会被截断的歌')
      act(() => {
        vi.advanceTimersByTime(MINI_TITLE_TIP_DELAY_MS)
      })
      expect(document.querySelector('[data-mini-full-title-tip]')).toHaveTextContent(
        '这是一首名字很长很长会被截断的歌'
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('未在播放时显示占位标题', () => {
    usePlayerStore.setState({ currentSong: null })
    render(<MiniPlayerView />)

    expect(screen.getByText('未在播放')).toBeInTheDocument()
  })

  describe('播放控制', () => {
    it('播放中显示暂停按钮，点击调用 togglePlay，暂停字形对齐 SF Symbol pause.fill', () => {
      const togglePlay = vi.spyOn(usePlayerStore.getState(), 'togglePlay').mockResolvedValue()
      render(<MiniPlayerView />)

      const pauseBtn = screen.getByRole('button', { name: '暂停' })
      const pauseIcon = pauseBtn.querySelector('[data-mini-pause-icon]') as SVGElement
      expect(pauseIcon).not.toBeNull()
      expect(pauseIcon).toHaveAttribute('width', '14')
      expect(pauseIcon).toHaveAttribute('height', '16')
      expect(pauseIcon).toHaveAttribute('viewBox', '0 0 14 16')
      const bars = pauseIcon.querySelectorAll('rect')
      expect(bars).toHaveLength(2)
      expect(bars[0]).toHaveAttribute('width', '5.5')
      expect(bars[0]).toHaveAttribute('height', '16')
      expect(bars[0]).toHaveAttribute('rx', '2.4')
      expect(pauseIcon.querySelectorAll('path')).toHaveLength(0)
      expect(pauseIcon).not.toHaveClass('translate-x-[1.5px]')

      fireEvent.click(pauseBtn)
      expect(togglePlay).toHaveBeenCalled()
    })

    it('暂停中显示播放按钮，播放字形对齐 SF Symbol play.fill', () => {
      usePlayerStore.setState({ isPlaying: false })
      render(<MiniPlayerView />)

      const playBtn = screen.getByRole('button', { name: '播放' })
      const playIcon = playBtn.querySelector('[data-mini-play-icon]') as SVGElement
      expect(playIcon).not.toBeNull()
      expect(playIcon).toHaveAttribute('width', '16')
      expect(playIcon).toHaveAttribute('height', '16.25')
      expect(playIcon).toHaveAttribute('viewBox', '0 0 16 16.25')
      const path = playIcon.querySelector('path') as SVGPathElement
      expect(path).not.toBeNull()
      expect(path).toHaveAttribute('d', 'M2 2L13.88 8.125 2 14.25Z')
      expect(path).toHaveAttribute('stroke-width', '4')
      expect(path).toHaveAttribute('stroke-linejoin', 'round')
      // 对齐 Mac 原生 SwiftUI `play.fill` 的 `.offset(x: 1.5)`；不能用 ml（flex 居中只会生效一半）
      expect(playIcon).toHaveClass('translate-x-[1.5px]')
      expect(playIcon).not.toHaveClass('ml-[1.5px]')
    })

    it('上一首 / 下一首', () => {
      const playPrev = vi.spyOn(usePlayerStore.getState(), 'playPrev').mockResolvedValue()
      const playNext = vi.spyOn(usePlayerStore.getState(), 'playNext').mockResolvedValue()
      render(<MiniPlayerView />)

      fireEvent.click(screen.getByRole('button', { name: '上一首' }))
      fireEvent.click(screen.getByRole('button', { name: '下一首' }))

      expect(playPrev).toHaveBeenCalled()
      expect(playNext).toHaveBeenCalled()
    })
  })

  describe('播放模式与喜欢', () => {
    it('播放模式按钮按 顺序播放 → 单曲循环 → 随机播放 → 随机热播 循环切换', () => {
      render(<MiniPlayerView />)

      const listBtn = screen.getByRole('button', { name: '顺序播放' })
      expect(listBtn).toHaveAttribute('aria-label', '顺序播放')
      fireEvent.click(listBtn)
      expect(usePlayerSettingsStore.getState().settings.playMode).toBe('loop')
      expect(screen.getByRole('button', { name: '单曲循环' })).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: '单曲循环' }))
      expect(usePlayerSettingsStore.getState().settings.playMode).toBe('shuffle')
      expect(screen.getByRole('button', { name: '随机播放' })).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: '随机播放' }))
      expect(usePlayerSettingsStore.getState().settings.playMode).toBe('hot')
      const hotBtn = screen.getByRole('button', { name: '随机热播' })
      expect(hotBtn.querySelector('[data-mode-icon="hot"]')).not.toBeNull()

      fireEvent.click(hotBtn)
      expect(usePlayerSettingsStore.getState().settings.playMode).toBe('list')
      expect(screen.getByRole('button', { name: '顺序播放' })).toBeInTheDocument()
    })

    it('随机播放 / 单曲循环开启时按钮显示对应模式与强调色，悬停玻璃圆与相邻按钮一致且不铺常驻底色', async () => {
      usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'shuffle' } })
      const { unmount } = render(<MiniPlayerView />)
      const shuffleBtn = screen.getByRole('button', { name: '随机播放' })
      expect(shuffleBtn.style.color).toContain('color-mix')
      expect(shuffleBtn.style.backgroundColor).toBe('')
      expect(shuffleBtn.className).not.toContain('bg-white/20')
      expect(shuffleBtn.className).not.toContain('mini-mode-btn')
      const shuffleGlass = shuffleBtn.querySelector('[data-mini-hover-glass]') as HTMLElement
      expect(shuffleGlass).not.toBeNull()
      expect(shuffleGlass).toHaveAttribute('data-mini-hover-glass', 'active')
      // 与上一首/下一首/喜欢共用同一套悬停玻璃圆：默认透明、悬停才出现，激活态仅叠加主题色
      expect(shuffleGlass.className).toContain('opacity-0')
      expect(shuffleGlass.className).toContain('group-hover/btn:opacity-100')
      expect(shuffleGlass.className).toContain('scale-[0.84]')
      // 过渡属性必须包含独立 `scale`：Tailwind v4 的 scale 不写入 transform，写 transform 会导致 0.84→1 瞬跳
      expect(shuffleGlass.className).toContain('transition-[opacity,scale,filter]')
      expect(shuffleGlass.className).toContain('duration-[120ms]')
      expect(shuffleGlass.className).toContain('ease-out')
      expect(shuffleGlass.querySelector('span')?.style.backgroundColor).toContain('36%')

      unmount()
      usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'loop' } })
      render(<MiniPlayerView />)
      const loopBtn = screen.getByRole('button', { name: '单曲循环' })
      const loopGlass = loopBtn.querySelector('[data-mini-hover-glass]') as HTMLElement
      expect(loopGlass).not.toBeNull()
      expect(loopGlass).toHaveAttribute('data-mini-hover-glass', 'active')

      // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取 CSS 做静态契约断言
      const fs = await import(/* @vite-ignore */ 'node:fs')
      const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
      const css = fs.readFileSync(`${cwd}/src/styles/base/utilities.css`, 'utf8') as string
      expect(css).not.toContain('.play-mode-btn.pb-btn::before')
      expect(css).not.toContain('.mini-mode-btn.m3-state::before')
    })

    it('底部控制与顶部按钮统一使用 Tooltip，不再出现原生 title，且同区域提示方向一致', () => {
      vi.useFakeTimers()
      try {
        render(<MiniPlayerView onExit={() => {}} />)

        const modeBtn = screen.getByRole('button', { name: '顺序播放' })
        const prevBtn = screen.getByRole('button', { name: '上一首' })
        const exitBtn = screen.getByRole('button', { name: '返回正常模式' })
        expect(screen.queryByRole('button', { name: '歌词' })).not.toBeInTheDocument()
        for (const btn of [modeBtn, prevBtn, exitBtn]) {
          expect(btn).not.toHaveAttribute('title')
        }

        fireEvent.mouseEnter(modeBtn)
        act(() => {
          vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS)
        })
        const modeTip = screen
          .getAllByRole('tooltip')
          .find((el) => el.textContent === '顺序播放') as HTMLElement
        expect(modeTip.className).toContain('opacity-100')
        fireEvent.mouseLeave(modeBtn)

        fireEvent.mouseEnter(prevBtn)
        act(() => {
          vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS)
        })
        const prevTip = screen
          .getAllByRole('tooltip')
          .find((el) => el.textContent === '上一首') as HTMLElement
        expect(prevTip.className).toContain('opacity-100')
        expect(prevTip.style.transform).toBe(modeTip.style.transform)
        fireEvent.mouseLeave(prevBtn)

        // 顶部只剩下返回主界面按钮，提示沿用右对齐不挤压
        fireEvent.mouseEnter(exitBtn)
        act(() => {
          vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS)
        })
        const exitTip = screen
          .getAllByRole('tooltip')
          .find((el) => el.textContent === '返回正常模式') as HTMLElement
        expect(exitTip.className).toContain('opacity-100')
        expect(exitTip.style.transform).toMatch(/^translate\(-100%(, 0(px)?)?\)$/)
        expect(exitTip.style.transform).not.toBe(modeTip.style.transform)
      } finally {
        vi.useRealTimers()
      }
    })

    it('开启歌词后底部控制行保持居中下移并给歌词留出空间', () => {
      lyric.lines = ['上一句', '当前句', '下一句']
      lyric.activeIndex = 1
      lyric.hasLyrics = true
      useMiniLyricsStore.setState({ open: true })
      render(<MiniPlayerView />)

      const controls = document.querySelector('[data-mini-controls]') as HTMLElement
      expect(controls).not.toBeNull()
      expect(controls.className).toContain('pb-24')
      expect(controls.className).not.toContain('pb-[104px]')
    })

    it('点击喜欢按钮对当前歌曲调用 toggleLike(path, true)', () => {
      const toggleLike = vi.spyOn(useLibraryStore.getState(), 'toggleLike').mockResolvedValue()
      render(<MiniPlayerView />)

      const btn = screen.getByRole('button', { name: '添加到喜欢' })
      expect(btn).toHaveAttribute('aria-pressed', 'false')
      fireEvent.click(btn)
      expect(toggleLike).toHaveBeenCalledWith('/music/1.mp3', true)
    })

    it('已喜欢的歌曲显示「取消喜欢」、按下态与强调色，但不再常驻背景圆圈', () => {
      useLibraryStore.setState({ likedPaths: new Set(['/music/1.mp3']) })
      render(<MiniPlayerView />)

      const likeBtn = screen.getByRole('button', { name: '取消喜欢' })
      expect(likeBtn).toHaveAttribute('aria-pressed', 'true')
      expect(likeBtn.style.color).toContain('color-mix')
      expect(likeBtn.className).not.toContain('bg-white/30')
      expect(likeBtn.querySelector('[data-mini-hover-glass="active"]')).not.toBeNull()
    })
  })

  describe('歌词', () => {
    it('默认不显示；打开共享 store 后显示上下三行歌词，当前句高亮且可换行，关闭后隐藏', () => {
      lyric.lines = ['上一句歌词', '故事的小黄花，从出生那年就飘着', '下一句歌词']
      lyric.activeIndex = 1
      lyric.hasLyrics = true
      render(<MiniPlayerView />)

      expect(screen.queryByText('故事的小黄花，从出生那年就飘着')).not.toBeInTheDocument()
      act(() => {
        useMiniLyricsStore.getState().setOpen(true)
      })
      expect(screen.getByText('上一句歌词')).toBeInTheDocument()
      expect(screen.getByText('下一句歌词')).toBeInTheDocument()

      const current = screen.getByText('故事的小黄花，从出生那年就飘着')
      // 当前句高亮，且不再使用 truncate / nowrap，长歌词可以换行显示
      expect(current).toHaveClass('text-white')
      expect(current).toHaveClass('font-semibold')
      expect(current).toHaveClass('whitespace-normal')
      expect(current).not.toHaveClass('truncate')
      expect(current).not.toHaveClass('whitespace-nowrap')

      act(() => {
        useMiniLyricsStore.getState().setOpen(false)
      })
      expect(screen.queryByText('故事的小黄花，从出生那年就飘着')).not.toBeInTheDocument()
    })

    it('对齐 macOS 原生 Mini：非当前歌词 42% 白细字重，并限制两行', () => {
      lyric.lines = ['上一句歌词', '当前句歌词', '下一句歌词']
      lyric.activeIndex = 1
      lyric.hasLyrics = true
      useMiniLyricsStore.setState({ open: true })
      render(<MiniPlayerView />)

      for (const text of ['上一句歌词', '下一句歌词']) {
        const inactive = screen.getByText(text)
        expect(inactive).toHaveClass('text-white/[0.42]')
        expect(inactive).toHaveClass('font-normal')
        expect(inactive).toHaveClass('line-clamp-2')
      }
      const active = screen.getByText('当前句歌词')
      expect(active).toHaveClass('text-white')
      expect(active).toHaveClass('font-semibold')
      expect(active).toHaveClass('line-clamp-2')
    })

    it('歌词开关由共享 store 驱动：Agent 打开后直接显示，不再渲染顶部歌词图标', () => {
      lyric.lines = ['上一句', '当前句', '下一句']
      lyric.activeIndex = 1
      lyric.hasLyrics = true
      useMiniLyricsStore.getState().setOpen(true)
      render(<MiniPlayerView onExit={() => {}} />)

      expect(screen.getByText('当前句')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: '歌词' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: '返回正常模式' })).toBeInTheDocument()
    })

    it('开启歌词但没有歌词内容时显示占位', () => {
      render(<MiniPlayerView />)
      act(() => {
        useMiniLyricsStore.getState().setOpen(true)
      })
      expect(screen.getByText('暂无歌词')).toBeInTheDocument()
    })

    it('不传 onExit 时顶部不渲染歌词图标或返回按钮', () => {
      render(<MiniPlayerView />)
      expect(screen.queryByRole('button', { name: '歌词' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: '返回正常模式' })).not.toBeInTheDocument()
    })
  })

  describe('正方形等比缩放热区', () => {
    it('只提供右侧整条与右下角 2 个大热区，且都标记为不参与窗口拖动', () => {
      const { container } = render(<MiniPlayerView />)
      const handles = Array.from(
        container.querySelectorAll<HTMLElement>('[data-mini-resize-handle]')
      )
      expect(handles.map((handle) => handle.getAttribute('data-mini-resize-handle'))).toEqual([
        'e',
        'se',
      ])
      for (const handle of handles) {
        expect(handle).toHaveAttribute('data-no-drag')
      }
      expect(handles[0].style.width).toContain('clamp(18px')
      expect(handles[1].style.width).toContain('clamp(36px')
    })

    it('默认控制条贴底 pb-5，返回键放大到 36px，顺序播放图标对齐 list.bullet 为 16×13', () => {
      const { container } = render(<MiniPlayerView onExit={() => {}} />)
      const controls = document.querySelector('[data-mini-controls]') as HTMLElement
      expect(controls.className).toContain('pb-5')
      expect(controls.className).toContain('gap-2')
      const exitBtn = screen.getByRole('button', { name: '返回正常模式' })
      expect(exitBtn.className).toContain('h-9')
      expect(exitBtn.className).toContain('w-9')
      const modeBtn = screen.getByRole('button', { name: '顺序播放' })
      expect(modeBtn.className).not.toContain('mini-mode-btn')
      const modeGlass = modeBtn.querySelector('[data-mini-hover-glass]') as HTMLElement
      expect(modeGlass).not.toBeNull()
      expect(modeGlass).toHaveAttribute('data-mini-hover-glass', 'idle')
      const listIcon = modeBtn.querySelector('[data-mode-icon="list"]')
      expect(listIcon).not.toBeNull()
      expect(listIcon).toHaveAttribute('width', '16')
      expect(listIcon).toHaveAttribute('height', '13')
      expect(listIcon).toHaveAttribute('viewBox', '0 0 16 13')
      expect(listIcon?.querySelectorAll('line')).toHaveLength(3)
      expect(listIcon?.querySelectorAll('ellipse')).toHaveLength(3)
      expect(container).toBeTruthy()
    })
  })

  describe('右键菜单', () => {
    it('Windows 右键调用 Mini 菜单并带上歌曲、最小化与返回主界面动作，同时阻止 WebView 原生菜单', () => {
      const onExit = vi.fn()
      render(<MiniPlayerView onExit={onExit} />)

      const cover = screen.getByLabelText('双击专辑封面返回正常模式')
      const event = createEvent.contextMenu(cover, { clientX: 120, clientY: 80 })
      fireEvent(cover, event)

      expect(event.defaultPrevented).toBe(true)
      expect(menuMocks.showMiniSongMenu).toHaveBeenCalledTimes(1)
      const [song, options] = menuMocks.showMiniSongMenu.mock.calls[0]
      expect(song).toMatchObject({ path: '/music/1.mp3' })
      expect(options).toMatchObject({ x: 120, y: 80 })
      expect(typeof options.onMinimize).toBe('function')
      expect(typeof options.onBackToMain).toBe('function')

      options.onMinimize()
      expect(windowMocks.minimize).toHaveBeenCalledTimes(1)
      options.onBackToMain()
      expect(onExit).toHaveBeenCalledTimes(1)
      // 原生菜单不再生成窗口内 HTML 菜单
      expect(screen.queryByRole('menu')).toBeNull()
    })

    it('未在播放时右键仍可最小化，但歌曲为 null', () => {
      usePlayerStore.setState({ currentSong: null })
      render(<MiniPlayerView />)

      const root = screen.getByText('未在播放').closest('[data-drag-region]') as HTMLElement
      fireEvent.contextMenu(root, { clientX: 50, clientY: 50 })

      expect(menuMocks.showMiniSongMenu).toHaveBeenCalledTimes(1)
      const [song, options] = menuMocks.showMiniSongMenu.mock.calls[0]
      expect(song).toBeNull()
      expect(typeof options.onMinimize).toBe('function')
      options.onMinimize()
      expect(windowMocks.minimize).toHaveBeenCalledTimes(1)
    })

    it('macOS React Mini 右键同样提供最小化（最小化主窗口，由托盘 / Dock「显示界面」恢复）', () => {
      platformMock.isWindows = false
      platformMock.isMacOS = true
      render(<MiniPlayerView onExit={vi.fn()} />)

      const cover = screen.getByLabelText('双击专辑封面返回正常模式')
      fireEvent.contextMenu(cover, { clientX: 90, clientY: 70 })

      expect(menuMocks.showMiniSongMenu).toHaveBeenCalledTimes(1)
      const [, options] = menuMocks.showMiniSongMenu.mock.calls[0]
      expect(typeof options.onMinimize).toBe('function')
      options.onMinimize()
      expect(windowMocks.minimize).toHaveBeenCalledTimes(1)
    })
  })

  describe('正在播放列表', () => {
    const SONG_TWO = makeSong('2', '七里香', '周杰伦', '七里香', '/music/2.mp3')

    it('开启后在专辑框外侧下方显示队列面板，点击歌曲行直接切歌', () => {
      usePlayQueueStore.setState({
        queue: [SONG, SONG_TWO],
        originalQueue: [SONG, SONG_TWO],
        currentIndex: 0,
      })
      useMiniQueueStore.setState({ open: true })
      const playSongAtIndex = vi
        .spyOn(usePlayerStore.getState(), 'playSongAtIndex')
        .mockResolvedValue()

      render(<MiniPlayerView />)

      expect(screen.getByText('正在播放列表')).toBeInTheDocument()
      expect(screen.getByText('2 首')).toBeInTheDocument()
      const list = screen.getByRole('list', { name: '正在播放列表' })
      expect(list).toHaveAttribute('data-mini-queue-list')
      expect(list).toHaveTextContent('晴天')
      expect(list).toHaveTextContent('七里香')
      const albumFrame = document.querySelector('[data-mini-album-frame]') as HTMLElement
      const queuePanel = document.querySelector('[data-mini-queue-panel]') as HTMLElement
      expect(albumFrame).not.toBeNull()
      expect(queuePanel).not.toBeNull()
      // 列表必须在专辑框外面（窗口下方附加区域），不再压在专辑框里
      expect(albumFrame.contains(queuePanel)).toBe(false)
      expect(queuePanel.parentElement).toBe(albumFrame.parentElement)

      fireEvent.click(screen.getAllByRole('listitem')[1])
      expect(playSongAtIndex).toHaveBeenCalledWith(1)
    })

    it('队列为空时显示占位，关闭按钮会收起列表', () => {
      useMiniQueueStore.setState({ open: true })
      render(<MiniPlayerView />)

      expect(screen.getByText('播放队列为空')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: '隐藏正在播放列表' }))
      expect(useMiniQueueStore.getState().open).toBe(false)
      expect(screen.queryByRole('list', { name: '正在播放列表' })).not.toBeInTheDocument()
    })

    it('主队列删除/重排/清空后，Mini 弹层队列面板即时保持同源同步', () => {
      const SONG_THREE = makeSong('3', '星晴', '周杰伦', 'Jay', '/music/3.mp3')
      usePlayerStore.setState({ currentSong: SONG, isPlaying: false })
      usePlayQueueStore.setState({
        queue: [SONG, SONG_TWO, SONG_THREE],
        originalQueue: [SONG, SONG_TWO, SONG_THREE],
        queueIds: ['q1', 'q2', 'q3'],
        originalQueueIds: ['q1', 'q2', 'q3'],
        currentIndex: 0,
      })
      useMiniQueueStore.setState({ open: true })
      render(<MiniPlayerView />)

      expect(screen.getByText('3 首')).toBeInTheDocument()

      // 主队列删除中间项
      act(() => {
        usePlayQueueStore.getState().removeFromQueue(1)
      })
      expect(screen.getByText('2 首')).toBeInTheDocument()
      expect(screen.queryByText('七里香')).not.toBeInTheDocument()
      expect(
        screen.getAllByRole('listitem').map((item) => item.getAttribute('aria-current'))
      ).toEqual(['true', null])

      // 主队列重排：当前歌曲索引随队列移动，Mini 高亮行同步变化
      act(() => {
        usePlayQueueStore.setState({
          queue: [SONG, SONG_TWO, SONG_THREE],
          originalQueue: [SONG, SONG_TWO, SONG_THREE],
          queueIds: ['q1', 'q2', 'q3'],
          originalQueueIds: ['q1', 'q2', 'q3'],
          currentIndex: 0,
        })
        usePlayQueueStore.getState().moveInQueue(2, 0)
      })
      const reordered = screen.getAllByRole('listitem')
      expect(reordered).toHaveLength(3)
      expect(reordered[0]).toHaveTextContent('星晴')
      expect(reordered[1]).toHaveTextContent('晴天')
      expect(reordered[1]).toHaveAttribute('aria-current', 'true')

      // 清空待播：仅保留当前及之前，Mini 列表与高亮同步收缩
      act(() => {
        usePlayQueueStore.getState().clearUpcoming()
      })
      expect(screen.getByText('2 首')).toBeInTheDocument()
      expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
        expect.stringContaining('星晴'),
        expect.stringContaining('晴天'),
      ])
      expect(screen.getAllByRole('listitem')[1]).toHaveAttribute('aria-current', 'true')

      // 清空队列：Mini 面板显示空占位
      act(() => {
        usePlayerStore.setState({ currentSong: null })
        usePlayQueueStore.getState().clearQueue()
      })
      expect(screen.getByText('播放队列为空')).toBeInTheDocument()
      expect(screen.getByText('0 首')).toBeInTheDocument()
      expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
    })

    it('同 path 重复项在 Mini 队列中按条目位置独立删除，不串位', () => {
      usePlayerStore.setState({ currentSong: SONG, isPlaying: false })
      usePlayQueueStore.setState({
        queue: [SONG, SONG, SONG_TWO],
        originalQueue: [SONG, SONG, SONG_TWO],
        queueIds: ['d1', 'd2', 'd3'],
        originalQueueIds: ['d1', 'd2', 'd3'],
        currentIndex: 1,
      })
      useMiniQueueStore.setState({ open: true })
      render(<MiniPlayerView />)
      expect(screen.getByText('3 首')).toBeInTheDocument()

      act(() => {
        usePlayQueueStore.getState().removeFromQueue(0)
      })
      const rows = screen.getAllByRole('listitem')
      expect(screen.getByText('2 首')).toBeInTheDocument()
      expect(rows).toHaveLength(2)
      expect(rows[0]).toHaveTextContent('晴天')
      expect(rows[0]).toHaveAttribute('aria-current', 'true')
      expect(rows[1]).toHaveTextContent('七里香')
    })

    it('打开正在播放列表会收起歌词，切换歌词会收起列表（互斥）', () => {
      lyric.lines = ['上一句', '当前句', '下一句']
      lyric.activeIndex = 1
      lyric.hasLyrics = true
      useMiniQueueStore.setState({ open: true })
      render(<MiniPlayerView />)

      expect(screen.getByRole('list', { name: '正在播放列表' })).toBeInTheDocument()
      act(() => {
        toggleMiniLyricsPanel()
      })
      expect(useMiniLyricsStore.getState().open).toBe(true)
      expect(useMiniQueueStore.getState().open).toBe(false)
      expect(screen.getByText('当前句')).toBeInTheDocument()
      expect(screen.queryByRole('list', { name: '正在播放列表' })).not.toBeInTheDocument()
    })
  })

  it('左键点击或拖动底部进度条不再跳转当前歌曲位置', () => {
    const originalSeek = usePlayerStore.getState().seek
    const seek = vi.fn().mockResolvedValue(undefined)
    usePlayerStore.setState({ seek })
    try {
      const { container } = render(<MiniPlayerView />)

      const readonly = container.querySelector('[data-mini-progress-readonly]') as HTMLElement
      expect(readonly).not.toBeNull()
      expect(readonly).toHaveClass('pointer-events-none')
      expect(container.querySelector('[data-mini-progress-hit]')).toBeNull()
      fireEvent.pointerDown(readonly, { pointerId: 1, button: 0, clientX: 50 })
      fireEvent.pointerUp(readonly, { pointerId: 1, clientX: 100, button: 0 })
      fireEvent.click(readonly, { clientX: 100 })

      expect(seek).not.toHaveBeenCalled()
    } finally {
      usePlayerStore.setState({ seek: originalSeek })
    }
  })

  it('专辑框内滚轮先移动进度条预览，停下 200ms 后合并成一次 seek', () => {
    vi.useFakeTimers()
    const originalSeek = usePlayerStore.getState().seek
    const seek = vi.fn().mockResolvedValue(undefined)
    usePlayerStore.setState({ seek })
    try {
      const { container } = render(<MiniPlayerView />)
      const frame = container.querySelector('[data-mini-album-frame]') as HTMLElement
      const fill = container.querySelector('[data-mini-progress] > div') as HTMLElement
      expect(fill.style.width).toBe('25%')
      expect(fill.style.minWidth).toBe('3px')

      fireEvent.wheel(frame, { deltaY: -120 })
      fireEvent.wheel(frame, { deltaY: -120 })
      // 连续滚轮只移动进度条预览：50s + 0.5s + 0.5s = 51s，占 200s 的 25.5%
      expect(fill.style.width).toBe('25.5%')
      expect(seek).not.toHaveBeenCalled()

      act(() => {
        vi.advanceTimersByTime(MINI_WHEEL_SEEK_DELAY_MS - 1)
      })
      expect(seek).not.toHaveBeenCalled()
      act(() => {
        vi.advanceTimersByTime(1)
      })
      expect(seek).toHaveBeenCalledTimes(1)
      expect(seek).toHaveBeenCalledWith(51)
    } finally {
      usePlayerStore.setState({ seek: originalSeek })
      vi.useRealTimers()
    }
  })

  describe('退出 mini 模式', () => {
    it('双击封面触发退出', () => {
      const onExit = vi.fn()
      render(<MiniPlayerView onExit={onExit} />)

      fireEvent.doubleClick(screen.getByLabelText('双击专辑封面返回正常模式'))
      expect(onExit).toHaveBeenCalledTimes(1)
    })

    it('单击封面不触发退出', () => {
      const onExit = vi.fn()
      render(<MiniPlayerView onExit={onExit} />)

      fireEvent.click(screen.getByLabelText('双击专辑封面返回正常模式'))
      expect(onExit).not.toHaveBeenCalled()
    })

    it('右上角展开按钮也能退出', () => {
      const onExit = vi.fn()
      render(<MiniPlayerView onExit={onExit} />)

      fireEvent.click(screen.getByRole('button', { name: '返回正常模式' }))
      expect(onExit).toHaveBeenCalledTimes(1)
    })

    it('不传 onExit 时没有展开按钮', () => {
      render(<MiniPlayerView />)

      expect(screen.queryByRole('button', { name: '返回正常模式' })).not.toBeInTheDocument()
    })

    it('专辑框带内描边高光，且激活态悬浮玻璃圆使用 36% 主题色叠层', () => {
      useLibraryStore.setState({ likedPaths: new Set([SONG.path]) })
      render(<MiniPlayerView />)

      const frame = document.querySelector('[data-mini-album-frame]') as HTMLElement
      const outline = frame.querySelector('[data-mini-album-outline]') as HTMLElement
      expect(outline).not.toBeNull()
      expect(outline.className).toContain('ring-white/[0.08]')
      expect(outline.className).toContain('pointer-events-none')

      const activeGlass = frame.querySelector('[data-mini-hover-glass="active"]') as HTMLElement
      const tint = activeGlass.querySelector('span') as HTMLElement
      expect(tint.style.backgroundColor).toContain('36%')
    })

    it('对齐当前 Mac 原生 Mini：切歌用描边小图标、空心喜欢用轻描边、18px 圆角、悬浮层压在歌词之上', () => {
      const { container } = render(<MiniPlayerView onExit={() => {}} />)

      const prevIcon = screen.getByRole('button', { name: '上一首' }).querySelector('svg')
      const nextIcon = screen.getByRole('button', { name: '下一首' }).querySelector('svg')
      for (const icon of [prevIcon, nextIcon]) {
        expect(icon).not.toBeNull()
        if (!icon) throw new Error('切歌图标未渲染')
        expect(icon).toHaveAttribute('width', '10')
        expect(icon).toHaveAttribute('height', '11')
        expect(icon).toHaveAttribute('viewBox', '0 0 10 11')
        expect(icon).toHaveAttribute('fill', 'none')
        expect(icon).toHaveAttribute('stroke', 'currentColor')
        expect(icon).toHaveAttribute('stroke-width', '1.2')
        expect(icon).toHaveClass('mini-control-icon')
        expect(icon.querySelectorAll('path')).toHaveLength(2)
      }

      const emptyHeart = screen.getByRole('button', { name: '添加到喜欢' }).querySelector('svg')
      expect(emptyHeart).not.toBeNull()
      expect(emptyHeart).toHaveAttribute('width', '19')
      expect(emptyHeart).toHaveAttribute('height', '19')
      expect(emptyHeart).toHaveAttribute('stroke-width', '1.45')
      expect(emptyHeart).toHaveAttribute('fill', 'none')
      expect(emptyHeart).toHaveClass('mini-control-icon')

      const frame = container.querySelector('[data-mini-album-frame]') as HTMLElement
      expect(frame).toHaveClass('rounded-[18px]')
      const hoverLayer = container.querySelector('[data-mini-hover-layer]') as HTMLElement
      expect(hoverLayer).toHaveClass('z-20')

      // 中央播放 / 暂停键保持原位：不挂悬停/按压缩放，图标本体固定，仅按下轻压暗
      const playBtn = screen.getByRole('button', { name: '暂停' })
      expect(playBtn.className).toContain('mini-static-btn')
      expect(playBtn.className).not.toContain('mini-control-motion')
      expect(playBtn.className).not.toContain('dock-hover-scale')
      expect(playBtn.className).not.toContain('dock-hover-group-scale')
      expect(playBtn.className).not.toContain('gravity-press')
      expect(playBtn.className).not.toContain('m3-state')
      // 普通控制键改用专用缩放类，并去掉叠加在玻璃底上的 m3-state 白膜
      for (const name of ['上一首', '下一首', '顺序播放', '添加到喜欢']) {
        const btn = screen.getByRole('button', { name })
        expect(btn.className).toContain('mini-control-motion')
        expect(btn.className).not.toContain('m3-state')
        expect(btn.className).not.toContain('dock-hover-scale')
      }
    })

    it('已喜欢保留实心强调色爱心，不沿用空心细描边', () => {
      useLibraryStore.setState({ likedPaths: new Set([SONG.path]) })
      render(<MiniPlayerView />)

      const filledHeart = screen.getByRole('button', { name: '取消喜欢' }).querySelector('svg')
      expect(filledHeart).not.toBeNull()
      expect(filledHeart).toHaveAttribute('width', '19')
      expect(filledHeart).toHaveAttribute('height', '19')
      expect(filledHeart).toHaveAttribute('fill', 'currentColor')
      expect(filledHeart).toHaveAttribute('stroke-width', '1.8')
    })
  })

  describe('就近预模糊与玻璃边缘', () => {
    function mockRect(left: number, top: number, width: number, height: number): DOMRect {
      return {
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        x: left,
        y: top,
        toJSON: () => ({}),
      } as DOMRect
    }

    it('Windows 用按钮自身 CSS 玻璃替代整图预模糊与装饰高光，指针靠近也不生成预模糊层', () => {
      coverMock.value = 'AAAA'
      render(<MiniPlayerView onExit={() => {}} />)
      const frame = document.querySelector('[data-mini-album-frame]') as HTMLElement
      const pauseBtn = screen.getByRole('button', { name: '暂停' })
      const returnBtn = screen.getByRole('button', { name: '返回正常模式' })

      fireEvent.mouseMove(frame, { clientX: 120, clientY: 198 })
      fireEvent.mouseMove(frame, { clientX: 290, clientY: 30 })

      expect(document.querySelector('[data-mini-control-blur]')).toBeNull()
      expect(document.querySelector('[data-mini-glass-highlights]')).toBeNull()
      expect(pauseBtn.querySelector('[data-mini-glass-highlights]')).toBeNull()
      expect(returnBtn.querySelector('[data-mini-glass-highlights]')).toBeNull()
      // 四个普通控制键保留统一的悬停玻璃节点，Windows 材质由 base.css 的 CSS backdrop-filter 接管
      expect(frame.querySelectorAll('[data-mini-hover-glass]')).toHaveLength(4)
    })

    it('非 Windows 回退仍保留预计算毛玻璃：鼠标在下一首附近不误触发播放键预模糊', () => {
      platformMock.isWindows = false
      platformMock.isMacOS = true
      coverMock.value = 'AAAA'
      render(<MiniPlayerView onExit={() => {}} />)
      const frame = document.querySelector('[data-mini-album-frame]') as HTMLElement
      const pauseBtn = screen.getByRole('button', { name: '暂停' })
      const nextBtn = screen.getByRole('button', { name: '下一首' })
      // 240 宽布局：播放键中心 (120, 198)，下一首中心 (168, 198)，中心距 48px
      vi.spyOn(pauseBtn, 'getBoundingClientRect').mockReturnValue(mockRect(98, 176, 44, 44))
      vi.spyOn(nextBtn, 'getBoundingClientRect').mockReturnValue(mockRect(150, 180, 36, 36))
      const pauseBlur = document.querySelector('[data-mini-control-blur="pause"]') as HTMLElement
      expect(pauseBlur).not.toBeNull()
      expect(pauseBlur).toHaveClass('opacity-0')
      // 预模糊层在渐变遮罩之下、只做低强度模糊，不再叠加额外提亮滤镜
      expect(document.querySelector('[data-mini-hover-layer]')?.contains(pauseBlur)).toBe(false)
      expect(pauseBlur).toHaveClass('z-[9]')
      expect(pauseBlur.style.filter).toBe('')

      // 下一首中心：旧版 54px 判定会误亮播放键模糊
      fireEvent.mouseMove(frame, { clientX: 168, clientY: 198 })
      expect(pauseBlur).toHaveClass('opacity-0')
      // 下一首左缘（距播放键中心 30px），也不应触发
      fireEvent.mouseMove(frame, { clientX: 150, clientY: 198 })
      expect(pauseBlur).toHaveClass('opacity-0')
      // 即使事件目标在下一首按钮上且坐标重叠，也按目标按钮隔离
      fireEvent.mouseMove(nextBtn, { clientX: 120, clientY: 198 })
      expect(pauseBlur).toHaveClass('opacity-0')

      // 离开下一首后，播放键自身与外扩 6px 内才亮起（22 + 6 = 28px）
      fireEvent.mouseMove(frame, { clientX: 146, clientY: 198 })
      expect(pauseBlur).toHaveClass('opacity-100')
      fireEvent.mouseMove(frame, { clientX: 120, clientY: 198 })
      expect(pauseBlur).toHaveClass('opacity-100')
      fireEvent.mouseMove(frame, { clientX: 149, clientY: 198 })
      expect(pauseBlur).toHaveClass('opacity-0')
    })

    it('非 Windows 回退的玻璃叠层仍收成克制顶光与细描边，悬停玻璃使用低饱和轻模糊', () => {
      platformMock.isWindows = false
      platformMock.isMacOS = true
      render(<MiniPlayerView onExit={() => {}} />)
      const pauseBtn = screen.getByRole('button', { name: '暂停' })
      const highlights = pauseBtn.querySelector('[data-mini-glass-highlights]') as HTMLElement
      expect(highlights).not.toBeNull()
      expect(highlights.style.background).toContain('linear-gradient')
      expect(highlights.style.background).not.toContain('radial-gradient')
      expect(highlights.querySelector('span')).toBeNull()
      expect(highlights.style.boxShadow).toContain('rgba(255, 255, 255, 0.1) 0px 0px 0px 1px inset')
      expect(highlights.style.boxShadow).toContain('rgba(255, 255, 255, 0.16) 0px 1px inset')
      expect(highlights.style.boxShadow).not.toContain('5px')

      const modeGlass = screen
        .getByRole('button', { name: '顺序播放' })
        .querySelector('[data-mini-hover-glass]') as HTMLElement
      expect(modeGlass.className).toContain('backdrop-blur-[6px]')
      expect(modeGlass.className).toContain('backdrop-saturate-[1.15]')
      expect(modeGlass.className).not.toContain('backdrop-contrast')
    })

    it('非 Windows 回退的右上角返回键常驻轻玻璃圆底并改用左上/右下箭头，预模糊仍只在靠近时淡入', () => {
      platformMock.isWindows = false
      platformMock.isMacOS = true
      coverMock.value = 'AAAA'
      render(<MiniPlayerView onExit={() => {}} />)
      const frame = document.querySelector('[data-mini-album-frame]') as HTMLElement
      const returnBtn = screen.getByRole('button', { name: '返回正常模式' })
      vi.spyOn(returnBtn, 'getBoundingClientRect').mockReturnValue(mockRect(272, 12, 36, 36))
      const highlights = returnBtn.querySelector('[data-mini-glass-highlights]') as HTMLElement
      const returnBlur = document.querySelector('[data-mini-control-blur="return"]') as HTMLElement

      expect(returnBtn).toHaveAttribute('data-mini-return-glass', 'visible')
      expect(returnBtn).toHaveClass('bg-black/[0.06]')
      expect(returnBtn).toHaveClass('mini-control-motion')
      expect(returnBtn.className).not.toContain('m3-state')
      expect(highlights).not.toHaveClass('opacity-0')
      expect(returnBtn.className).not.toContain('shadow-none')

      const returnIcon = returnBtn.querySelector('[data-mini-return-icon]') as SVGElement
      expect(returnIcon).not.toBeNull()
      expect(returnIcon).toHaveAttribute('width', '16')
      expect(returnIcon).toHaveAttribute('height', '17')
      expect(returnIcon).toHaveAttribute('viewBox', '0 0 16 17')
      expect(returnIcon).toHaveAttribute('stroke-width', '2')
      const arrowPaths = Array.from(returnIcon.querySelectorAll('path')).map((path) =>
        path.getAttribute('d')
      )
      expect(arrowPaths).toEqual([
        'M6.56 1H1V6',
        'M1 1L6.56 7',
        'M9.44 15.9H15V10.9',
        'M15 15.9L9.44 9.9',
      ])

      expect(returnBlur).not.toBeNull()
      expect(returnBlur).toHaveClass('opacity-0')

      // 远离返回键：玻璃圆仍在，但预模糊不亮起
      fireEvent.mouseMove(frame, { clientX: 40, clientY: 240 })
      expect(returnBtn).toHaveAttribute('data-mini-return-glass', 'visible')
      expect(returnBlur).toHaveClass('opacity-0')

      // 靠近返回键：预模糊淡入
      fireEvent.mouseMove(frame, { clientX: 290, clientY: 30 })
      expect(returnBlur).toHaveClass('opacity-100')
      expect(returnBlur.style.filter).toBe('')

      // 离开附近后预模糊淡出，常驻玻璃圆底保持可见
      fireEvent.mouseMove(frame, { clientX: 240, clientY: 30 })
      expect(returnBtn).toHaveAttribute('data-mini-return-glass', 'visible')
      expect(returnBlur).toHaveClass('opacity-0')
    })

    it('靠近底部进度条不再单独弹出旧版滚轮提示，滚轮说明统一放在「双击返回」右侧', () => {
      render(<MiniPlayerView onExit={() => {}} />)
      const frame = document.querySelector('[data-mini-album-frame]') as HTMLElement
      vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue(mockRect(0, 0, 320, 320))

      fireEvent.mouseMove(frame, { clientX: 160, clientY: 306 })
      expect(document.querySelector('[data-mini-progress-hint]')).toBeNull()
      expect(screen.queryByText('滚轮调节进度条')).not.toBeInTheDocument()
    })

    it('上一首 / 下一首使用与当前 Mac 原生 Mini 一致的描边小图标', () => {
      render(<MiniPlayerView onExit={() => {}} />)
      const prev = screen
        .getByRole('button', { name: '上一首' })
        .querySelector('[data-mini-skip-icon="prev"]') as SVGElement
      const next = screen
        .getByRole('button', { name: '下一首' })
        .querySelector('[data-mini-skip-icon="next"]') as SVGElement
      for (const icon of [prev, next]) {
        expect(icon).not.toBeNull()
        expect(icon.getAttribute('fill')).toBe('none')
        expect(icon.getAttribute('stroke')).toBe('currentColor')
        expect(icon.getAttribute('stroke-width')).toBe('1.2')
        expect(icon.getAttribute('viewBox')).toBe('0 0 10 11')
        expect(icon.getAttribute('width')).toBe('10')
        expect(icon.getAttribute('height')).toBe('11')
        expect(icon.querySelector('rect')).toBeNull()
        expect(icon.querySelectorAll('path')).toHaveLength(2)
      }
      expect(prev.querySelectorAll('path')[0].getAttribute('d')).toBe('M0.95 1.1V9.9')
      expect(prev.querySelectorAll('path')[1].getAttribute('d')).toBe('M9 1.1L2.65 5.5 9 9.9Z')
      expect(next.querySelectorAll('path')[0].getAttribute('d')).toBe('M9.05 1.1V9.9')
      expect(next.querySelectorAll('path')[1].getAttribute('d')).toBe('M1 1.1L7.35 5.5 1 9.9Z')
    })
  })
})
