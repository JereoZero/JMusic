import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, createEvent, act, waitFor } from '../../test/utils'
import MiniPlayerView, {
  MINI_EXIT_FEEDBACK_MS,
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
import { useMiniScrimTestStore } from '../../stores/miniScrimTestStore'
import { toggleMiniLyricsPanel } from '../../stores/miniPanels'
import type { Song } from '../../types'
import { clearAlbumCoverPathRegistry, syncAlbumCoverPaths } from '../../utils/albumCoverCache'

const editionMenuMock = vi.hoisted(() => ({
  handleContextMenu: vi.fn((event: { preventDefault: () => void }) => {
    event.preventDefault()
  }),
}))
vi.mock('@edition-mini-menu', () => ({
  useMiniPlayerContextMenu: () => ({ handleContextMenu: editionMenuMock.handleContextMenu }),
}))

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
    useMiniScrimTestStore.getState().reset()
    localStorage.clear()
    editionMenuMock.handleContextMenu.mockClear()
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

  it('临时遮罩测试开启后显示 HUD，可切档位并切换多张本地封面', () => {
    const songA = makeSong('t1', '白底封面', '歌手甲', '专辑甲', '/music/t1.mp3')
    const songB = makeSong('t2', '亮黄封面', '歌手乙', '专辑乙', '/music/t2.mp3')
    syncAlbumCoverPaths([songA, songB])
    useLibraryStore.setState({ songs: [songA, songB] })
    useMiniScrimTestStore.setState({ enabled: true, levelIndex: 1, coverIndex: 0 })
    const { container } = render(<MiniPlayerView />)

    const hud = container.querySelector('[data-mini-scrim-test-hud]') as HTMLElement
    expect(hud).not.toBeNull()
    expect(screen.getByText('L2 偏轻')).toBeInTheDocument()
    expect(container.querySelector('[data-mini-player-root]')).toHaveAttribute(
      'data-mini-scrim-test',
      'L2'
    )
    expect(coverMock.path).toBe(songA.path)

    fireEvent.click(screen.getByRole('button', { name: '下一档' }))
    expect(useMiniScrimTestStore.getState().levelIndex).toBe(2)
    expect(screen.getByText('L3 标准')).toBeInTheDocument()
    expect(screen.getByText('白底封面')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '下一张封面' }))
    expect(useMiniScrimTestStore.getState().coverIndex).toBe(1)
    expect(coverMock.path).toBe(songB.path)
    expect(screen.getByText('亮黄封面')).toBeInTheDocument()
    expect(screen.getByText('2/2')).toBeInTheDocument()

    fireEvent.keyDown(window, { key: '[' })
    expect(useMiniScrimTestStore.getState().levelIndex).toBe(1)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(useMiniScrimTestStore.getState().enabled).toBe(false)
  })

  it('遮罩测试开启时 Esc 由分层栈捕获，不再冒泡到全局退出监听', () => {
    useMiniScrimTestStore.setState({ enabled: true, levelIndex: 2 })
    const globalEsc = vi.fn()
    window.addEventListener('keydown', globalEsc)
    render(<MiniPlayerView />)

    fireEvent.keyDown(window, { key: 'Escape' })

    expect(useMiniScrimTestStore.getState().enabled).toBe(false)
    expect(globalEsc).not.toHaveBeenCalled()
    window.removeEventListener('keydown', globalEsc)
  })

  it('小窗里 Ctrl+Alt+Shift+T 可以开关临时遮罩测试', () => {
    const { container } = render(<MiniPlayerView />)
    expect(useMiniScrimTestStore.getState().enabled).toBe(false)
    expect(container.querySelector('[data-mini-scrim-test-hud]')).toBeNull()

    fireEvent.keyDown(window, {
      key: 'T',
      code: 'KeyT',
      ctrlKey: true,
      altKey: true,
      shiftKey: true,
    })
    expect(useMiniScrimTestStore.getState().enabled).toBe(true)
    expect(container.querySelector('[data-mini-scrim-test-hud]')).not.toBeNull()

    fireEvent.keyDown(window, {
      key: 'T',
      code: 'KeyT',
      ctrlKey: true,
      altKey: true,
      shiftKey: true,
    })
    expect(useMiniScrimTestStore.getState().enabled).toBe(false)
    expect(container.querySelector('[data-mini-scrim-test-hud]')).toBeNull()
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
      // 与 Mac 原生 Mini 对齐：亮玻璃面板，不再使用近黑不透明块
      expect(tip).toHaveClass('mini-glass-panel')
      expect(tip.className).not.toContain('bg-black/80')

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
    it('播放中显示暂停按钮，点击调用 togglePlay 并触发 SF Bounce，玻璃圆内字形由 data-playing 驱动', () => {
      const togglePlay = vi.spyOn(usePlayerStore.getState(), 'togglePlay').mockResolvedValue()
      render(<MiniPlayerView />)

      const pauseBtn = screen.getByRole('button', { name: '暂停' })
      expect(pauseBtn).toHaveAttribute('data-mini-control', 'pause')
      expect(pauseBtn).toHaveAttribute('data-playing', 'true')
      expect(pauseBtn).toHaveClass('mini-glass-btn', 'mini-play-btn', 'h-[46px]', 'w-[46px]')
      const glyph = pauseBtn.querySelector('[data-mini-play-glyph]') as HTMLElement
      expect(glyph).not.toBeNull()
      expect(glyph).toHaveClass('mini-play-glyph', 'mini-control-icon-glass')
      // 旧版静态 SVG 暂停/播放图标已由双伪元素形变字形替代
      expect(pauseBtn.querySelector('[data-mini-pause-icon]')).toBeNull()
      expect(pauseBtn.querySelector('[data-mini-play-icon]')).toBeNull()

      fireEvent.click(pauseBtn)
      expect(togglePlay).toHaveBeenCalled()
      expect(pauseBtn).toHaveAttribute('data-apple-pop', 'true')
    })

    it('暂停中显示播放按钮，云母玻璃圆内使用同一 28×28 播放字形', () => {
      usePlayerStore.setState({ isPlaying: false })
      render(<MiniPlayerView />)

      const playBtn = screen.getByRole('button', { name: '播放' })
      expect(playBtn).toHaveAttribute('data-playing', 'false')
      expect(playBtn).toHaveClass('mini-glass-btn', 'mini-play-btn', 'h-[46px]', 'w-[46px]')
      const glyph = playBtn.querySelector('[data-mini-play-glyph]') as HTMLElement
      expect(glyph).not.toBeNull()
      expect(glyph).toHaveClass('mini-play-glyph')
      expect(playBtn.querySelector('[data-mini-play-icon]')).toBeNull()
    })

    it('上一首 / 下一首点击触发对应方向的滚动状态', () => {
      vi.useFakeTimers()
      try {
        const playPrev = vi.spyOn(usePlayerStore.getState(), 'playPrev').mockResolvedValue()
        const playNext = vi.spyOn(usePlayerStore.getState(), 'playNext').mockResolvedValue()
        render(<MiniPlayerView />)

        const prevBtn = screen.getByRole('button', { name: '上一首' })
        const nextBtn = screen.getByRole('button', { name: '下一首' })
        fireEvent.click(prevBtn)
        expect(playPrev).toHaveBeenCalled()
        expect(prevBtn).toHaveAttribute('data-skip-flash', 'a')
        expect(prevBtn).toHaveAttribute('data-skip-direction', 'prev')

        fireEvent.click(nextBtn)
        expect(playNext).toHaveBeenCalled()
        expect(nextBtn).toHaveAttribute('data-skip-flash', 'b')
        expect(nextBtn).toHaveAttribute('data-skip-direction', 'next')
        expect(prevBtn).not.toHaveAttribute('data-skip-flash')

        act(() => {
          vi.advanceTimersByTime(400)
        })
        expect(nextBtn).not.toHaveAttribute('data-skip-flash')
      } finally {
        vi.useRealTimers()
      }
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
      expect(hotBtn.style.color).toBe('')

      fireEvent.click(hotBtn)
      expect(usePlayerSettingsStore.getState().settings.playMode).toBe('list')
      expect(screen.getByRole('button', { name: '顺序播放' })).toBeInTheDocument()
    })

    it('随机播放 / 单曲循环开启时按钮显示对应模式与纯白图标（不再用主题色），使用玻璃圆并挂统一缩放节奏', async () => {
      usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'shuffle' } })
      const { unmount } = render(<MiniPlayerView />)
      const shuffleBtn = screen.getByRole('button', { name: '随机播放' })
      expect(shuffleBtn.style.color).toBe('')
      expect(shuffleBtn.style.backgroundColor).toBe('')
      expect(shuffleBtn.className).not.toContain('bg-white/20')
      expect(shuffleBtn.className).not.toContain('mini-mode-btn')
      // 与歌词 6 / Mac 新方案一致：模式键使用常驻玻璃圆，不依赖 hover 玻璃节点
      expect(shuffleBtn).toHaveClass('mini-glass-btn', 'dock-hover-scale')
      expect(shuffleBtn).toHaveClass('[--dock-hover-scale:1.08]', '[--dock-press-scale:0.9]')
      expect(shuffleBtn).toHaveClass('h-[38px]', 'w-[38px]')
      expect(shuffleBtn.querySelector('[data-mini-hover-glass]')).toBeNull()
      expect(shuffleBtn.querySelector('[data-mode-icon]')).not.toBeNull()

      unmount()
      usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'loop' } })
      render(<MiniPlayerView />)
      const loopBtn = screen.getByRole('button', { name: '单曲循环' })
      expect(loopBtn).toHaveClass('mini-glass-btn')
      expect(loopBtn.style.color).toBe('')
      expect(loopBtn.querySelector('[data-mini-hover-glass]')).toBeNull()
      expect(loopBtn.querySelector('[data-mode-icon="loop"]')).not.toBeNull()

      // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取 CSS 做静态契约断言
      const fs = await import(/* @vite-ignore */ 'node:fs')
      const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
      const utilities = fs.readFileSync(`${cwd}/src/styles/base/utilities.css`, 'utf8') as string
      expect(utilities).not.toContain('.play-mode-btn.pb-btn::before')
      expect(utilities).not.toContain('.mini-mode-btn.m3-state::before')

      const base = fs.readFileSync(`${cwd}/src/styles/base/base.css`, 'utf8') as string
      expect(base).toContain('.mini-glass-btn')
      expect(base).toContain('--jlocal-glass-surface-bg: rgba(255, 255, 255, 0.14)')
      expect(base).toContain('--jlocal-glass-surface-filter: blur(18px) saturate(150%)')
      expect(base).toContain('background: var(--jlocal-glass-surface-bg)')
      expect(base).not.toContain('.mini-aux-btn')
      expect(base).toContain(
        'mask-image: linear-gradient(90deg, transparent 0, #000 4px, #000 26px, transparent 30px)'
      )
      expect(base).toContain('@keyframes mini-skip-next-out-a')
      expect(base).toContain('@keyframes mini-play-bounce')
      expect(base).toContain('transition: transform 280ms cubic-bezier(0.34, 1.32, 0.64, 1);')
      expect(base).toContain(
        'html.platform-windows [data-mini-player-root] .mini-glass-btn-refract:not(:disabled):active {'
      )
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

    it('已喜欢的歌曲显示「取消喜欢」、按下态与玻璃提亮主题色，玻璃圆不再常驻主题色圆底', () => {
      useLibraryStore.setState({ likedPaths: new Set(['/music/1.mp3']) })
      render(<MiniPlayerView />)

      const likeBtn = screen.getByRole('button', { name: '取消喜欢' })
      expect(likeBtn).toHaveAttribute('aria-pressed', 'true')
      expect(likeBtn.style.color).toContain('color-mix')
      expect(likeBtn.style.color).toContain('in oklab')
      expect(likeBtn.style.color).toContain('64%')
      expect(likeBtn.style.color).not.toContain('in srgb')
      expect(likeBtn.className).not.toContain('bg-white/30')
      expect(likeBtn).toHaveClass('mini-glass-btn')
      expect(likeBtn.querySelector('[data-mini-hover-glass]')).toBeNull()
      const heartSvgs = likeBtn.querySelectorAll('[data-mini-heart] svg')
      expect(heartSvgs).toHaveLength(2)
      expect(heartSvgs[0]).toHaveAttribute('width', '22')
      expect(heartSvgs[0]).toHaveAttribute('fill', 'none')
      expect(heartSvgs[1]).toHaveAttribute('width', '22')
      expect(heartSvgs[1]).toHaveAttribute('fill', 'currentColor')
    })

    it('点击喜欢时心形挂填满动效并在结束后清理；已喜欢初始渲染和切歌不误播', () => {
      vi.useFakeTimers()
      try {
        vi.spyOn(useLibraryStore.getState(), 'toggleLike').mockResolvedValue()
        const { unmount } = render(<MiniPlayerView />)
        const btn = screen.getByRole('button', { name: '添加到喜欢' })
        const initialHeart = btn.querySelector('[data-mini-heart]') as HTMLElement
        expect(initialHeart).toHaveAttribute('data-liked', 'false')
        expect(initialHeart).not.toHaveAttribute('data-mini-heart-anim')

        fireEvent.click(btn)
        const likeHeart = btn.querySelector('[data-mini-heart]') as HTMLElement
        expect(likeHeart).toHaveAttribute('data-mini-heart-anim', 'like')
        expect(likeHeart.getAttribute('data-liked')).toBe('false')
        act(() => {
          vi.advanceTimersByTime(340)
        })
        expect(btn.querySelector('[data-mini-heart]')).not.toHaveAttribute('data-mini-heart-anim')
        unmount()

        useLibraryStore.setState({ likedPaths: new Set(['/music/1.mp3']) })
        render(<MiniPlayerView />)
        const likedBtn = screen.getByRole('button', { name: '取消喜欢' })
        expect(likedBtn.querySelector('[data-mini-heart]')).not.toHaveAttribute(
          'data-mini-heart-anim'
        )
        fireEvent.click(likedBtn)
        const unlikeHeart = likedBtn.querySelector('[data-mini-heart]') as HTMLElement
        expect(unlikeHeart).toHaveAttribute('data-mini-heart-anim', 'unlike')
        act(() => {
          vi.advanceTimersByTime(240)
        })
        expect(likedBtn.querySelector('[data-mini-heart]')).not.toHaveAttribute(
          'data-mini-heart-anim'
        )
      } finally {
        vi.useRealTimers()
      }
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

    it('对齐默认标准遮罩：非当前歌词 58% 白细字重，并限制两行', () => {
      lyric.lines = ['上一句歌词', '当前句歌词', '下一句歌词']
      lyric.activeIndex = 1
      lyric.hasLyrics = true
      useMiniLyricsStore.setState({ open: true })
      render(<MiniPlayerView />)

      for (const text of ['上一句歌词', '下一句歌词']) {
        const inactive = screen.getByText(text)
        expect(inactive).toHaveClass('text-white/[0.58]')
        expect(inactive).toHaveClass('font-normal')
        expect(inactive).toHaveClass('line-clamp-2')
      }
      const active = screen.getByText('当前句歌词')
      expect(active).toHaveClass('text-white')
      expect(active).toHaveClass('font-semibold')
      expect(active).toHaveClass('line-clamp-2')
    })

    it('歌词遮罩使用贴边柔和渐变与贴近字形的单层轻投影，不再叠大半径 drop-shadow 黑块', () => {
      lyric.lines = ['上一句歌词', '当前句歌词', '下一句歌词']
      lyric.activeIndex = 1
      lyric.hasLyrics = true
      useMiniLyricsStore.setState({ open: true })
      const { container } = render(<MiniPlayerView onExit={() => {}} />)

      const overlay = container.querySelector('[data-mini-lyrics]') as HTMLElement
      expect(overlay).not.toBeNull()
      const overlayStyle = overlay.getAttribute('style') ?? ''
      expect(overlayStyle).toContain('linear-gradient(to top')
      expect(overlayStyle).toContain('rgba(0, 0, 0, 0.6) 0%')
      expect(overlayStyle).toContain('rgba(0, 0, 0, 0.204) 52%')
      expect(overlayStyle).not.toContain('0.52')
      expect(overlayStyle).not.toContain('0.95')

      const activeLyric = screen.getByText('当前句歌词')
      const activeStyle = activeLyric.getAttribute('style') ?? ''
      expect(activeStyle).toContain('text-shadow')
      expect(activeStyle).toContain('0px 1px 2px')
      expect(activeStyle).not.toContain('filter')
      expect(activeStyle).not.toContain('drop-shadow')
      expect(activeLyric.className).not.toContain('drop-shadow-[')

      expect(container.querySelector('[data-mini-hover-scrim="top"]')).not.toBeNull()
      expect(container.querySelector('[data-mini-hover-scrim="bottom"]')).toBeNull()

      const hoverLayer = container.querySelector('[data-mini-hover-layer]') as HTMLElement
      const progress = container.querySelector('[data-mini-progress-readonly]') as HTMLElement
      expect(hoverLayer).toHaveClass('z-20')
      expect(progress).toHaveClass('z-[21]')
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
    it('只保留右下角一个缩放热区，并标记为不参与窗口拖动', () => {
      const { container } = render(<MiniPlayerView />)
      const handles = Array.from(
        container.querySelectorAll<HTMLElement>('[data-mini-resize-handle]')
      )
      expect(handles).toHaveLength(1)
      expect(handles[0]).toHaveAttribute('data-mini-resize-handle', 'se')
      expect(handles[0]).toHaveAttribute('data-no-drag')
      expect(handles[0].style.width).toContain('clamp(96px')
      expect(handles[0].style.height).toContain('clamp(96px')
      expect(handles[0].className).toContain('cursor-default')
      expect(handles[0].className).not.toContain('cursor-ew-resize')
      expect(handles[0].className).not.toContain('cursor-nwse-resize')
      // 其他方向和旧的 L 形顶层抓取带都不再提供
      expect(container.querySelector('[data-mini-resize-handle="e"]')).toBeNull()
      expect(container.querySelector('[data-mini-corner-priority]')).toBeNull()
    })

    it('右下角热区位于未裁切的专辑框外壳内，交互浮层（z-50）与按钮优先命中', () => {
      const { container } = render(<MiniPlayerView onExit={() => {}} />)
      const frame = container.querySelector('[data-mini-album-frame]') as HTMLElement
      const surface = frame.querySelector('[data-mini-album-surface]') as HTMLElement
      const layer = frame.querySelector('[data-mini-interaction-layer]') as HTMLElement
      const handle = frame.querySelector('[data-mini-resize-handle="se"]') as HTMLElement
      expect(surface).not.toBeNull()
      // 外层只在 surface 内裁切圆角；热区是外壳直接子元素，不继承 overflow-hidden
      expect(surface.className).toContain('overflow-hidden')
      expect(surface.querySelector('[data-mini-resize-handle]')).toBeNull()
      expect(handle).not.toBeNull()
      expect(layer).not.toBeNull()
      // surface 带 clip-path / isolation 会形成独立层叠上下文，交互层不能放在里面
      expect(surface.contains(layer)).toBe(false)
      expect(surface.querySelector('[data-mini-hover-layer]')).toBeNull()
      expect(surface.querySelector('[data-mini-progress-readonly]')).toBeNull()
      expect(layer.className).toContain('z-50')
      expect(layer.className).toContain('pointer-events-none')
      expect(layer.style.clipPath).toContain('round 18px')

      const hoverLayer = layer.querySelector('[data-mini-hover-layer]') as HTMLElement
      const progress = layer.querySelector('[data-mini-progress-readonly]') as HTMLElement
      expect(hoverLayer).not.toBeNull()
      expect(hoverLayer).toHaveClass('z-20')
      expect(progress).toHaveClass('z-[21]')

      // 交互层排在右下角缩放热区之后，且 z-50 高于热区 z-6
      expect(handle.compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

      const exitBtn = screen.getByRole('button', { name: '返回正常模式' })
      const likeBtn = screen.getByRole('button', { name: '添加到喜欢' })
      expect(layer.contains(exitBtn)).toBe(true)
      expect(layer.contains(likeBtn)).toBe(true)
      expect(exitBtn).toHaveClass('pointer-events-auto')
      expect(likeBtn).toHaveClass('pointer-events-auto')
    })

    it('默认控制条贴底 pb-5，控制行 38/38/46/38/38 间距 4px，退出 36px 玻璃圆，顺序播放图标 18×15', () => {
      const { container } = render(<MiniPlayerView onExit={() => {}} />)
      const controls = document.querySelector('[data-mini-controls]') as HTMLElement
      expect(controls.className).toContain('pb-5')
      expect(controls.className).toContain('gap-1')
      const exitBtn = screen.getByRole('button', { name: '返回正常模式' })
      expect(exitBtn).toHaveClass('mini-glass-btn', 'mini-exit-btn', 'h-9', 'w-9')
      expect(exitBtn.className).not.toContain('dock-hover-scale')
      const modeBtn = screen.getByRole('button', { name: '顺序播放' })
      expect(modeBtn.className).not.toContain('mini-mode-btn')
      expect(modeBtn).toHaveClass('mini-glass-btn', 'h-[38px]', 'w-[38px]')
      expect(modeBtn.querySelector('[data-mini-hover-glass]')).toBeNull()
      const listIcon = modeBtn.querySelector('[data-mode-icon="list"]')
      expect(listIcon).not.toBeNull()
      expect(listIcon).toHaveAttribute('width', '18')
      expect(listIcon).toHaveAttribute('height', '15')
      expect(listIcon).toHaveAttribute('viewBox', '0 0 16 13')
      expect(listIcon?.querySelectorAll('line')).toHaveLength(3)
      expect(listIcon?.querySelectorAll('ellipse')).toHaveLength(3)
      expect(container).toBeTruthy()
    })
  })
  describe('右键菜单', () => {
    it('右键交给版次 hook，并阻止 WebView 原生菜单', () => {
      render(<MiniPlayerView onExit={vi.fn()} />)

      const cover = screen.getByLabelText('双击专辑封面返回正常模式')
      const event = createEvent.contextMenu(cover, { clientX: 120, clientY: 80 })
      fireEvent(cover, event)

      expect(event.defaultPrevented).toBe(true)
      expect(editionMenuMock.handleContextMenu).toHaveBeenCalledTimes(1)
      // 原生菜单 / 独立弹窗由版次 hook 负责，不在页面内生成 HTML 菜单
      expect(screen.queryByRole('menu')).toBeNull()
    })

    it('外层注入空状态入口时显示「选择音乐文件夹」，点击触发回调且不展开歌词', async () => {
      const onExit = vi.fn()
      const onTrigger = vi.fn().mockResolvedValue(true)
      usePlayerStore.setState({ currentSong: null, isPlaying: false })
      useLibraryStore.setState({ songs: [], hiddenPaths: new Set(), isLoading: false })
      render(
        <MiniPlayerView
          onExit={onExit}
          activationMode="lyrics"
          emptyAction={{ kind: 'choose-folder', onTrigger }}
        />
      )

      const button = screen.getByRole('button', { name: '选择音乐文件夹' })
      expect(button).toHaveAttribute('data-mini-empty-action', 'choose-folder')
      fireEvent.click(button)

      await waitFor(() => expect(onTrigger).toHaveBeenCalledTimes(1))
      expect(onExit).not.toHaveBeenCalled()
    })

    it('外层注入播放本地入口时显示「播放本地音乐」', async () => {
      const onTrigger = vi.fn().mockResolvedValue(true)
      usePlayerStore.setState({ currentSong: null, isPlaying: false })
      render(
        <MiniPlayerView
          onExit={vi.fn()}
          activationMode="lyrics"
          emptyAction={{ kind: 'play-local', onTrigger }}
        />
      )

      const button = screen.getByRole('button', { name: '播放本地音乐' })
      expect(button).toHaveAttribute('data-mini-empty-action', 'play-local')
      fireEvent.click(button)

      await waitFor(() => expect(onTrigger).toHaveBeenCalledTimes(1))
    })

    it('标准版 Mini 空曲库不显示空状态入口', () => {
      usePlayerStore.setState({ currentSong: null, isPlaying: false })
      useLibraryStore.setState({ songs: [], hiddenPaths: new Set(), isLoading: false })
      render(<MiniPlayerView />)

      expect(screen.queryByRole('button', { name: '选择音乐文件夹' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: '播放本地音乐' })).not.toBeInTheDocument()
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
      expect(readonly).toHaveClass('pointer-events-none', 'z-[21]')
      expect(container.querySelector('[data-mini-progress-hit]')).toBeNull()
      // 默认保持低亮度，靠近专辑框时提亮并带一点微光；层级高于歌词遮罩 z-10 与 hover 蒙版 z-20
      const progressTrack = container.querySelector('[data-mini-progress]') as HTMLElement
      expect(progressTrack).toHaveClass(
        'opacity-40',
        'group-hover:opacity-100',
        'group-hover:bg-white/20',
        'group-hover:shadow-[0_0_7px_rgba(255,255,255,0.28)]'
      )
      const progressFill = progressTrack.firstElementChild as HTMLElement
      expect(progressFill).toHaveClass('bg-white/75', 'group-hover:bg-white/95')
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

    it('600ms 内连续两次点击封面（小幅抖动）也触发退出，不依赖原生 dblclick', () => {
      const onExit = vi.fn()
      const nowSpy = vi.spyOn(Date, 'now')
      let now = 1000
      nowSpy.mockImplementation(() => now)
      try {
        render(<MiniPlayerView onExit={onExit} />)
        const cover = screen.getByLabelText('双击专辑封面返回正常模式')

        fireEvent.click(cover, { button: 0, clientX: 100, clientY: 100 })
        now = 1580
        fireEvent.click(cover, { button: 0, clientX: 108, clientY: 105 })

        expect(onExit).toHaveBeenCalledTimes(1)
      } finally {
        nowSpy.mockRestore()
      }
    })

    it('两次点击间隔超过 600ms 或位移超过 12px 不触发退出', () => {
      const onExit = vi.fn()
      const nowSpy = vi.spyOn(Date, 'now')
      let now = 1000
      nowSpy.mockImplementation(() => now)
      try {
        render(<MiniPlayerView onExit={onExit} />)
        const cover = screen.getByLabelText('双击专辑封面返回正常模式')

        fireEvent.click(cover, { button: 0, clientX: 100, clientY: 100 })
        now = 1700
        fireEvent.click(cover, { button: 0, clientX: 100, clientY: 100 })
        now = 1750
        fireEvent.click(cover, { button: 0, clientX: 130, clientY: 100 })

        expect(onExit).not.toHaveBeenCalled()
      } finally {
        nowSpy.mockRestore()
      }
    })

    it('命中扩展不重叠：控制行按钮统一 2px，避免相邻按钮透明热区互相拦截', () => {
      render(<MiniPlayerView onExit={vi.fn()} />)
      const controls = ['mode', 'prev', 'pause', 'next', 'like']
      for (const name of controls) {
        const button = document.querySelector(`[data-mini-control="${name}"]`)
        expect(button).not.toBeNull()
        expect(button?.className).toContain('hit-expand [--hit-expand:2px]')
      }
    })

    it('右上角展开按钮先留出 260ms 按压回弹时间，再退出', () => {
      vi.useFakeTimers()
      try {
        const onExit = vi.fn()
        render(<MiniPlayerView onExit={onExit} />)
        const returnBtn = screen.getByRole('button', { name: '返回正常模式' })

        fireEvent.click(returnBtn)
        expect(onExit).not.toHaveBeenCalled()

        act(() => {
          vi.advanceTimersByTime(MINI_EXIT_FEEDBACK_MS - 1)
        })
        expect(onExit).not.toHaveBeenCalled()
        act(() => {
          vi.advanceTimersByTime(1)
        })
        expect(onExit).toHaveBeenCalledTimes(1)
      } finally {
        vi.useRealTimers()
      }
    })

    it('返回键反馈期间重复点击只退出一次', () => {
      vi.useFakeTimers()
      try {
        const onExit = vi.fn()
        render(<MiniPlayerView onExit={onExit} />)
        const returnBtn = screen.getByRole('button', { name: '返回正常模式' })

        fireEvent.click(returnBtn)
        fireEvent.click(returnBtn)
        act(() => {
          vi.advanceTimersByTime(MINI_EXIT_FEEDBACK_MS)
        })
        expect(onExit).toHaveBeenCalledTimes(1)
      } finally {
        vi.useRealTimers()
      }
    })

    it('不传 onExit 时没有展开按钮', () => {
      render(<MiniPlayerView />)

      expect(screen.queryByRole('button', { name: '返回正常模式' })).not.toBeInTheDocument()
    })

    it('专辑框带内描边高光，已喜欢心形改用 oklab 提亮主题色与玻璃圆', () => {
      useLibraryStore.setState({ likedPaths: new Set([SONG.path]) })
      render(<MiniPlayerView />)

      const frame = document.querySelector('[data-mini-album-frame]') as HTMLElement
      const outline = frame.querySelector('[data-mini-album-outline]') as HTMLElement
      expect(outline).not.toBeNull()
      expect(outline.className).toContain('ring-white/[0.08]')
      expect(outline.className).toContain('pointer-events-none')
      const windowEdge = frame.querySelector('[data-mini-window-edge]') as HTMLElement
      expect(windowEdge).not.toBeNull()
      expect(windowEdge.className).toContain('pointer-events-none')
      expect(windowEdge.className).toContain('rounded-[18px]')

      const likeBtn = screen.getByRole('button', { name: '取消喜欢' })
      expect(likeBtn).toHaveClass('mini-glass-btn')
      expect(likeBtn.style.color).toContain('in oklab')
      expect(likeBtn.style.color).toContain('64%')
      expect(frame.querySelector('[data-mini-hover-glass]')).toBeNull()
    })

    it('对齐歌词 6 / Mac 原生 Mini：双实心圆角三角、加粗空心喜欢、上一首/下一首均为裸双三角、模式/喜欢/播放/退出玻璃圆', () => {
      const { container } = render(<MiniPlayerView onExit={() => {}} />)

      const prevBtn = screen.getByRole('button', { name: '上一首' })
      const nextBtn = screen.getByRole('button', { name: '下一首' })
      for (const [btn, direction] of [
        [prevBtn, 'prev'],
        [nextBtn, 'next'],
      ] as const) {
        const icon = btn.querySelector(`[data-mini-skip-icon="${direction}"]`) as SVGElement
        expect(icon).not.toBeNull()
        if (!icon) throw new Error('切歌图标未渲染')
        expect(icon).toHaveAttribute('width', '22')
        expect(icon).toHaveAttribute('height', '22')
        expect(icon).toHaveAttribute('viewBox', '0 0 24 24')
        expect(icon).toHaveAttribute('fill', 'currentColor')
        expect(icon).toHaveAttribute('stroke', 'currentColor')
        expect(icon).toHaveAttribute('stroke-width', '2.5')
        expect(icon).toHaveAttribute('stroke-linejoin', 'round')
        expect(icon.querySelectorAll('path')).toHaveLength(2)
        // 点击滚动需要旧/新两层同图标
        expect(btn.querySelectorAll(`[data-mini-skip-icon="${direction}"]`)).toHaveLength(2)
      }
      expect(prevBtn).toHaveClass('mini-skip-btn', 'mini-bare-btn', 'h-[38px]', 'w-[38px]')
      expect(prevBtn).not.toHaveClass('mini-glass-btn')
      expect(nextBtn).toHaveClass('mini-skip-btn', 'mini-bare-btn', 'h-[38px]', 'w-[38px]')
      expect(nextBtn).not.toHaveClass('mini-glass-btn')

      const likeButton = screen.getByRole('button', { name: '添加到喜欢' })
      const emptyHeart = likeButton.querySelector('.mini-like-heart-outline')
      expect(emptyHeart).not.toBeNull()
      expect(emptyHeart).toHaveAttribute('width', '21')
      expect(emptyHeart).toHaveAttribute('height', '21')
      expect(emptyHeart).toHaveAttribute('stroke-width', '2.3')
      expect(emptyHeart).toHaveAttribute('fill', 'none')
      expect(emptyHeart).toHaveClass('mini-control-icon')
      expect(likeButton.querySelector('.mini-like-heart-fill')).toHaveAttribute(
        'fill',
        'currentColor'
      )
      expect(likeButton.querySelector('[data-mini-heart]')).toHaveAttribute('data-liked', 'false')

      const frame = container.querySelector('[data-mini-album-frame]') as HTMLElement
      expect(frame.querySelector('[data-mini-album-surface]')).toHaveClass('rounded-[18px]')
      const hoverLayer = container.querySelector('[data-mini-hover-layer]') as HTMLElement
      expect(hoverLayer).toHaveClass('z-20')
      // 仅贴边托底：顶部 / 底部两条局部渐变，中段不铺整窗遮罩
      expect(hoverLayer.className).not.toContain('from-black/[0.58]')
      const topScrim = container.querySelector('[data-mini-hover-scrim="top"]') as HTMLElement
      const bottomScrim = container.querySelector('[data-mini-hover-scrim="bottom"]') as HTMLElement
      expect(topScrim).not.toBeNull()
      expect(bottomScrim).not.toBeNull()
      expect(topScrim.getAttribute('class')).toContain('top-0')
      expect(topScrim.getAttribute('class')).not.toContain('inset-0')
      expect(bottomScrim.getAttribute('class')).toContain('bottom-0')
      expect(bottomScrim.getAttribute('class')).not.toContain('inset-0')

      const topStyle = topScrim.getAttribute('style') ?? ''
      expect(topStyle).toContain('height: clamp(46px, 20%, 60px)')
      expect(topStyle).toContain('linear-gradient(180deg')
      expect(topStyle).toContain('rgba(0, 0, 0, 0.5) 0%')
      expect(topStyle).toContain('rgba(0, 0, 0, 0.157) 62%')
      expect(topStyle).not.toContain('0.43')

      const bottomStyle = bottomScrim.getAttribute('style') ?? ''
      expect(bottomStyle).toContain('height: clamp(36px, 19%, 56px)')
      expect(bottomStyle).toContain('linear-gradient(0deg')
      expect(bottomStyle).toContain('rgba(0, 0, 0, 0.55) 0%')
      expect(bottomStyle).toContain('rgba(0, 0, 0, 0.184) 62%')
      expect(bottomStyle).not.toContain('0.46')

      expect(hoverLayer.querySelectorAll('[data-mini-hover-scrim]')).toHaveLength(2)
      expect(
        hoverLayer.querySelector('[data-mini-hover-scrim="top"]')?.getAttribute('class')
      ).not.toContain('blur')

      const playBtn = screen.getByRole('button', { name: '暂停' })
      expect(playBtn).toHaveClass(
        'mini-glass-btn',
        'mini-play-btn',
        'dock-hover-scale',
        'h-[46px]',
        'w-[46px]'
      )
      expect(playBtn).toHaveClass('[--dock-hover-scale:1.05]', '[--dock-press-scale:0.92]')
      expect(playBtn.className).not.toContain('m3-state')
      expect(playBtn.querySelector('[data-mini-play-glyph]')).not.toBeNull()

      for (const name of ['上一首', '下一首']) {
        const btn = screen.getByRole('button', { name })
        expect(btn).toHaveClass(
          'dock-hover-scale',
          '[--dock-hover-scale:1.05]',
          '[--dock-press-scale:0.93]'
        )
        expect(btn).not.toHaveClass('mini-control-motion')
        expect(btn.className).not.toContain('m3-state')
      }

      for (const name of ['顺序播放', '添加到喜欢']) {
        const btn = screen.getByRole('button', { name })
        expect(btn).toHaveClass(
          'dock-hover-scale',
          '[--dock-hover-scale:1.08]',
          '[--dock-press-scale:0.9]'
        )
        expect(btn).not.toHaveClass('mini-control-motion')
        expect(btn.className).not.toContain('m3-state')
      }
    })

    it('已喜欢保留实心强调色大爱心，不沿用空心细描边', () => {
      useLibraryStore.setState({ likedPaths: new Set([SONG.path]) })
      render(<MiniPlayerView />)

      const filledHeart = screen
        .getByRole('button', { name: '取消喜欢' })
        .querySelector('.mini-like-heart-fill')
      expect(filledHeart).not.toBeNull()
      expect(filledHeart).toHaveAttribute('width', '22')
      expect(filledHeart).toHaveAttribute('height', '22')
      expect(filledHeart).toHaveAttribute('fill', 'currentColor')
      expect(filledHeart).toHaveAttribute('stroke-width', '2.4')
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
      const prevBtn = screen.getByRole('button', { name: '上一首' })
      const nextBtn = screen.getByRole('button', { name: '下一首' })
      const modeBtn = screen.getByRole('button', { name: '顺序播放' })
      const likeBtn = screen.getByRole('button', { name: '添加到喜欢' })

      fireEvent.mouseMove(frame, { clientX: 120, clientY: 198 })
      fireEvent.mouseMove(frame, { clientX: 290, clientY: 30 })

      expect(document.querySelector('[data-mini-control-blur]')).toBeNull()
      expect(document.querySelector('[data-mini-glass-highlights]')).toBeNull()
      expect(frame.querySelectorAll('[data-mini-hover-glass]')).toHaveLength(0)
      // 材质改为直接挂在按钮 / 图标上的歌词 6 配方：模式 / 播放 / 退出 / 喜欢玻璃圆，上一首与下一首裸图标
      expect(pauseBtn).toHaveClass('mini-glass-btn')
      expect(returnBtn).toHaveClass('mini-glass-btn')
      expect(prevBtn).not.toHaveClass('mini-glass-btn')
      expect(nextBtn).not.toHaveClass('mini-glass-btn')
      expect(modeBtn).toHaveClass('mini-glass-btn')
      expect(likeBtn).toHaveClass('mini-glass-btn')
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

    it('非 Windows 回退同样使用歌词 6 控键材质：无旧玻璃叠层，模式/播放/退出/喜欢玻璃圆，上一首/下一首裸图标', () => {
      platformMock.isWindows = false
      platformMock.isMacOS = true
      render(<MiniPlayerView onExit={() => {}} />)
      const pauseBtn = screen.getByRole('button', { name: '暂停' })
      const returnBtn = screen.getByRole('button', { name: '返回正常模式' })
      const prevBtn = screen.getByRole('button', { name: '上一首' })
      const nextBtn = screen.getByRole('button', { name: '下一首' })
      const modeBtn = screen.getByRole('button', { name: '顺序播放' })
      const likeBtn = screen.getByRole('button', { name: '添加到喜欢' })

      expect(pauseBtn).toHaveClass('mini-glass-btn', 'mini-play-btn')
      expect(prevBtn).not.toHaveClass('mini-glass-btn')
      expect(returnBtn).toHaveClass('mini-glass-btn')
      expect(nextBtn).not.toHaveClass('mini-glass-btn')
      expect(modeBtn).toHaveClass('mini-glass-btn')
      expect(likeBtn).toHaveClass('mini-glass-btn')
      for (const btn of [pauseBtn, returnBtn, prevBtn, nextBtn, modeBtn, likeBtn]) {
        expect(btn.querySelector('[data-mini-glass-highlights]')).toBeNull()
        expect(btn.querySelector('[data-mini-hover-glass]')).toBeNull()
      }
    })

    it('非 Windows 回退的右上角扩大键使用 36px 玻璃圆与 B9 加粗展开双箭头，点击只让图标弹动，预模糊仍只在靠近时淡入', () => {
      platformMock.isWindows = false
      platformMock.isMacOS = true
      coverMock.value = 'AAAA'
      const onExit = vi.fn()
      render(<MiniPlayerView onExit={onExit} />)
      const frame = document.querySelector('[data-mini-album-frame]') as HTMLElement
      const returnBtn = screen.getByRole('button', { name: '返回正常模式' })
      vi.spyOn(returnBtn, 'getBoundingClientRect').mockReturnValue(mockRect(272, 12, 36, 36))
      const returnBlur = document.querySelector('[data-mini-control-blur="return"]') as HTMLElement

      expect(returnBtn).toHaveAttribute('data-mini-return-glass', 'visible')
      expect(returnBtn).toHaveClass('mini-glass-btn', 'mini-exit-btn', 'h-9', 'w-9')
      expect(returnBtn).not.toHaveClass('bg-black/[0.06]')
      expect(returnBtn).not.toHaveClass('mini-control-motion')
      expect(returnBtn.className).not.toContain('m3-state')
      expect(returnBtn.className).not.toContain('dock-hover-scale')
      expect(returnBtn.querySelector('[data-mini-glass-highlights]')).toBeNull()

      const returnIcon = returnBtn.querySelector('[data-mini-return-icon]') as SVGElement
      expect(returnIcon).not.toBeNull()
      expect(returnIcon).toHaveAttribute('width', '21')
      expect(returnIcon).toHaveAttribute('height', '21')
      expect(returnIcon).toHaveAttribute('viewBox', '0 0 24 24')
      expect(returnIcon).toHaveAttribute('stroke-width', '2.45')
      expect(returnIcon).toHaveClass('mini-exit-icon')
      const arrowPaths = Array.from(returnIcon.querySelectorAll('path')).map((path) =>
        path.getAttribute('d')
      )
      expect(arrowPaths).toEqual(['M15 3h6v6', 'M9 21H3v-6', 'M21 3l-7 7', 'M3 21l7-7'])

      // 先留出 260ms 按压回弹时间，再退出
      vi.useFakeTimers()
      try {
        fireEvent.click(returnBtn)
        expect(onExit).not.toHaveBeenCalled()
        expect(returnBtn.querySelector('[data-mini-return-icon]')).toHaveClass('mini-exit-icon')
        act(() => {
          vi.advanceTimersByTime(MINI_EXIT_FEEDBACK_MS)
        })
        expect(onExit).toHaveBeenCalledTimes(1)
      } finally {
        vi.useRealTimers()
      }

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

    it('上一首 / 下一首使用与歌词 6 一致的双实心圆角三角，均为裸图标无玻璃圆底', () => {
      render(<MiniPlayerView onExit={() => {}} />)
      const prevBtn = screen.getByRole('button', { name: '上一首' })
      const nextBtn = screen.getByRole('button', { name: '下一首' })
      const prev = prevBtn.querySelector('[data-mini-skip-icon="prev"]') as SVGElement
      const next = nextBtn.querySelector('[data-mini-skip-icon="next"]') as SVGElement
      for (const icon of [prev, next]) {
        expect(icon).not.toBeNull()
        expect(icon.getAttribute('fill')).toBe('currentColor')
        expect(icon.getAttribute('stroke')).toBe('currentColor')
        expect(icon.getAttribute('stroke-width')).toBe('2.5')
        expect(icon.getAttribute('stroke-linejoin')).toBe('round')
        expect(icon.getAttribute('viewBox')).toBe('0 0 24 24')
        expect(icon.getAttribute('width')).toBe('22')
        expect(icon.getAttribute('height')).toBe('22')
        expect(icon.querySelector('rect')).toBeNull()
        expect(icon.querySelectorAll('path')).toHaveLength(2)
      }
      expect(prev.querySelectorAll('path')[0].getAttribute('d')).toBe('M22 6.8L13 12L22 17.2Z')
      expect(prev.querySelectorAll('path')[1].getAttribute('d')).toBe('M10.8 6.8L1.8 12L10.8 17.2Z')
      expect(next.querySelectorAll('path')[0].getAttribute('d')).toBe('M2 6.8L11 12L2 17.2Z')
      expect(next.querySelectorAll('path')[1].getAttribute('d')).toBe(
        'M13.2 6.8L22.2 12L13.2 17.2Z'
      )
      expect(prevBtn).not.toHaveClass('mini-glass-btn')
      expect(nextBtn).not.toHaveClass('mini-glass-btn')
      expect(prevBtn.querySelector('.mini-skip-glyph')).toHaveClass('mini-control-icon')
      expect(nextBtn.querySelector('.mini-skip-glyph')).toHaveClass('mini-control-icon')
      expect(prevBtn.querySelector('.mini-skip-glyph')).not.toHaveClass('mini-control-icon-glass')
    })
  })
})
