import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, createEvent } from '../../test/utils'
import MiniPlayerView from '../MiniPlayerView'
import { useMiniQueueStore } from '../../stores/miniQueueStore'
import { usePlayerStore } from '../../stores/playerStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerSettingsStore, usePlayQueueStore } from '../../stores/playQueueStore'
import { useMiniLyricsStore } from '../../stores/miniLyricsStore'
import { useSongMenuStore } from '../../stores/songMenuStore'
import type { Song } from '../../types'

const windowMocks = vi.hoisted(() => ({ minimize: vi.fn() }))
const menuMocks = vi.hoisted(() => ({ showMiniSongMenu: vi.fn() }))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => windowMocks,
}))

vi.mock('../../utils/miniContextMenu', () => ({
  showMiniSongMenu: menuMocks.showMiniSongMenu,
}))

// 模拟 Windows：mini 右键菜单才带「最小化」
vi.mock('../../utils/platform', () => ({
  isWindows: true,
  isMacOS: false,
}))

// 封面走 Tauri IPC，与 mini 模式交互无关：桩掉避免异步噪音
vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false, isSettled: true }),
  useRetainedSongCover: () => ({ cover: null, isLoading: false, isSettled: true }),
  prefetchCovers: vi.fn(),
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
  })

  it('只展示当前歌曲：标题与歌手，没有队列', () => {
    render(<MiniPlayerView />)

    expect(screen.getByText('晴天')).toBeInTheDocument()
    expect(screen.getByText('周杰伦')).toBeInTheDocument()
    // mini 模式只留专辑图，不再有播放队列
    expect(screen.queryByText('播放队列')).not.toBeInTheDocument()
  })

  it('未在播放时显示占位标题', () => {
    usePlayerStore.setState({ currentSong: null })
    render(<MiniPlayerView />)

    expect(screen.getByText('未在播放')).toBeInTheDocument()
  })

  describe('播放控制', () => {
    it('播放中显示暂停按钮，点击调用 togglePlay', () => {
      const togglePlay = vi.spyOn(usePlayerStore.getState(), 'togglePlay').mockResolvedValue()
      render(<MiniPlayerView />)

      fireEvent.click(screen.getByRole('button', { name: '暂停' }))
      expect(togglePlay).toHaveBeenCalled()
    })

    it('暂停中显示播放按钮', () => {
      usePlayerStore.setState({ isPlaying: false })
      render(<MiniPlayerView />)

      expect(screen.getByRole('button', { name: '播放' })).toBeInTheDocument()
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

    it('随机播放 / 单曲循环开启时按钮显示对应模式并带激活底色', () => {
      usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'shuffle' } })
      const { unmount } = render(<MiniPlayerView />)
      const shuffleBtn = screen.getByRole('button', { name: '随机播放' })
      expect(shuffleBtn.style.color).not.toBe('')
      expect(shuffleBtn.style.backgroundColor).not.toBe('')

      unmount()
      usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'loop' } })
      render(<MiniPlayerView />)
      expect(screen.getByRole('button', { name: '单曲循环' })).toBeInTheDocument()
    })

    it('点击喜欢按钮对当前歌曲调用 toggleLike(path, true)', () => {
      const toggleLike = vi.spyOn(useLibraryStore.getState(), 'toggleLike').mockResolvedValue()
      render(<MiniPlayerView />)

      const btn = screen.getByRole('button', { name: '添加到喜欢' })
      expect(btn).toHaveAttribute('aria-pressed', 'false')
      fireEvent.click(btn)
      expect(toggleLike).toHaveBeenCalledWith('/music/1.mp3', true)
    })

    it('已喜欢的歌曲显示「取消喜欢」且为按下态', () => {
      useLibraryStore.setState({ likedPaths: new Set(['/music/1.mp3']) })
      render(<MiniPlayerView />)

      expect(screen.getByRole('button', { name: '取消喜欢' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
    })
  })

  describe('歌词', () => {
    it('默认不显示；点击歌词键显示上下三行歌词，当前句高亮且可换行，再点隐藏', () => {
      lyric.lines = ['上一句歌词', '故事的小黄花，从出生那年就飘着', '下一句歌词']
      lyric.activeIndex = 1
      lyric.hasLyrics = true
      render(<MiniPlayerView />)

      expect(screen.queryByText('故事的小黄花，从出生那年就飘着')).not.toBeInTheDocument()
      const btn = screen.getByRole('button', { name: '歌词' })
      expect(btn).toHaveAttribute('aria-pressed', 'false')

      fireEvent.click(btn)
      expect(btn).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByText('上一句歌词')).toBeInTheDocument()
      expect(screen.getByText('下一句歌词')).toBeInTheDocument()

      const current = screen.getByText('故事的小黄花，从出生那年就飘着')
      // 当前句高亮，且不再使用 truncate / nowrap，长歌词可以换行显示
      expect(current).toHaveClass('text-white')
      expect(current).toHaveClass('font-semibold')
      expect(current).toHaveClass('whitespace-normal')
      expect(current).not.toHaveClass('truncate')
      expect(current).not.toHaveClass('whitespace-nowrap')

      fireEvent.click(btn)
      expect(btn).toHaveAttribute('aria-pressed', 'false')
      expect(screen.queryByText('故事的小黄花，从出生那年就飘着')).not.toBeInTheDocument()
    })

    it('歌词开关由共享 store 驱动：Agent 打开后直接显示，点击按钮可关闭并同步 store', () => {
      lyric.lines = ['上一句', '当前句', '下一句']
      lyric.activeIndex = 1
      lyric.hasLyrics = true
      useMiniLyricsStore.getState().setOpen(true)
      render(<MiniPlayerView />)

      expect(screen.getByText('当前句')).toBeInTheDocument()
      const btn = screen.getByRole('button', { name: '歌词' })
      expect(btn).toHaveAttribute('aria-pressed', 'true')

      fireEvent.click(btn)
      expect(useMiniLyricsStore.getState().open).toBe(false)
      expect(screen.queryByText('当前句')).not.toBeInTheDocument()
    })

    it('开启歌词但没有歌词内容时显示占位', () => {
      render(<MiniPlayerView />)
      fireEvent.click(screen.getByRole('button', { name: '歌词' }))
      expect(screen.getByText('暂无歌词')).toBeInTheDocument()
    })

    it('不传 onExit 时歌词键仍然存在', () => {
      render(<MiniPlayerView />)
      expect(screen.getByRole('button', { name: '歌词' })).toBeInTheDocument()
    })
  })

  describe('正方形等比缩放热区', () => {
    it('四周提供 8 个热区，且都标记为不参与窗口拖动', () => {
      const { container } = render(<MiniPlayerView />)
      const handles = container.querySelectorAll('[data-mini-resize-handle]')
      expect(handles).toHaveLength(8)
      handles.forEach((handle) => {
        expect(handle).toHaveAttribute('data-no-drag')
      })
    })
  })

  describe('右键菜单', () => {
    it('右键调用系统原生菜单并带上歌曲与 Windows 最小化动作，同时阻止 WebView 原生菜单', () => {
      render(<MiniPlayerView onExit={vi.fn()} />)

      const cover = screen.getByLabelText('双击专辑封面返回正常模式')
      const event = createEvent.contextMenu(cover, { clientX: 120, clientY: 80 })
      fireEvent(cover, event)

      expect(event.defaultPrevented).toBe(true)
      expect(menuMocks.showMiniSongMenu).toHaveBeenCalledTimes(1)
      const [song, options] = menuMocks.showMiniSongMenu.mock.calls[0]
      expect(song).toMatchObject({ path: '/music/1.mp3' })
      expect(options).toMatchObject({ x: 120, y: 80 })
      expect(typeof options.onMinimize).toBe('function')

      options.onMinimize()
      expect(windowMocks.minimize).toHaveBeenCalledTimes(1)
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

      expect(screen.getByText('正在播放')).toBeInTheDocument()
      expect(screen.getByText('2 首')).toBeInTheDocument()
      const list = screen.getByRole('list', { name: '正在播放列表' })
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

    it('打开正在播放列表会收起歌词，点击歌词会收起列表（互斥）', () => {
      lyric.lines = ['上一句', '当前句', '下一句']
      lyric.activeIndex = 1
      lyric.hasLyrics = true
      useMiniQueueStore.setState({ open: true })
      render(<MiniPlayerView />)

      expect(screen.getByRole('list', { name: '正在播放列表' })).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: '歌词' }))
      expect(useMiniLyricsStore.getState().open).toBe(true)
      expect(useMiniQueueStore.getState().open).toBe(false)
      expect(screen.getByText('当前句')).toBeInTheDocument()
      expect(screen.queryByRole('list', { name: '正在播放列表' })).not.toBeInTheDocument()
    })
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
  })
})
