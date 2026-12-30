import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, createEvent } from '../../test/utils'
import PlayerBar from '../PlayerBar'
import { usePlayerStore } from '../../stores/playerStore'
import { usePlayQueueStore, usePlayerSettingsStore } from '../../stores/playQueueStore'
import { IS_PRO_EDITION } from '../../config/edition'
import { useUiStore } from '../../stores/uiStore'
import { useSongMenuStore } from '../../stores/songMenuStore'
import { useLibraryStore } from '../../stores/libraryStore'
import type { Song } from '../../types'

const { mockLyricState } = vi.hoisted(() => ({ mockLyricState: { line: '' } }))

vi.mock('../../hooks/useCurrentLyricLine', () => ({
  useCurrentLyricLine: () => mockLyricState.line,
}))

const SONG: Song = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 200,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

describe('PlayerBar · 左下角封面互动与歌曲信息点击区域', () => {
  beforeEach(() => {
    mockLyricState.line = ''
    usePlayerStore.setState({ currentSong: SONG, isPlaying: true, duration: 200 })
    usePlayQueueStore.setState({ queue: [SONG], currentIndex: 0 })
    useUiStore.setState({ sidebarCollapsed: false, queuePanelOpen: false })
    useSongMenuStore.setState({ menu: null })
    useLibraryStore.setState({ likedPaths: new Set() })
    usePlayerSettingsStore.setState({
      settings: { ...usePlayerSettingsStore.getState().settings, playMode: 'list' },
    })
  })

  it('未喜欢时底栏爱心使用更亮的浅灰而非暗灰', () => {
    render(<PlayerBar onToggleLyrics={vi.fn()} />)
    const likeBtn = screen.getByRole('button', { name: '添加到喜欢' })
    const heart = likeBtn.querySelector('svg')
    expect(heart).toHaveStyle({ color: '#a1a1aa' })
  })

  it('点击播放队列按钮切换共享的 uiStore 状态（Agent queue 命令同源）', () => {
    render(<PlayerBar onToggleLyrics={vi.fn()} />)
    const queueBtn = screen.getByRole('button', { name: '播放队列' })
    expect(queueBtn).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(queueBtn)
    expect(useUiStore.getState().queuePanelOpen).toBe(true)
    expect(queueBtn).toHaveAttribute('aria-expanded', 'true')
  })

  it('封面与右侧歌曲信息是两个独立按钮，封面保留 pb-btn 缩放与脉冲互动', () => {
    const onToggleLyrics = vi.fn()
    render(<PlayerBar onToggleLyrics={onToggleLyrics} />)

    const coverBtn = screen.getByRole('button', { name: '打开歌词' })
    const infoBtn = screen.getByRole('button', { name: '打开歌词：晴天' })

    expect(coverBtn).toHaveAttribute('data-no-drag')
    expect(coverBtn).toHaveClass('pb-btn', 'pb-btn-cover')
    expect(coverBtn.parentElement).toHaveClass('pb-cover-frame')
    expect(coverBtn).not.toHaveTextContent('晴天')
    expect(infoBtn).toHaveTextContent('晴天')
    expect(infoBtn).toHaveTextContent('周杰伦')
    expect(coverBtn.contains(infoBtn)).toBe(false)

    fireEvent.click(coverBtn)
    expect(onToggleLyrics).toHaveBeenCalledTimes(1)
    // 点击瞬间给封面加脉冲环动画类，图片自身有按压回弹
    expect(coverBtn.className).toMatch(/is-flash-[ab]/)
  })

  it('底栏左侧封面与侧栏对齐：展开时对齐内容左缘 20px，收起时在 68px 图标栏内居中', () => {
    const { container } = render(<PlayerBar onToggleLyrics={vi.fn()} />)
    const bar = container.querySelector('[data-player-bar]') as HTMLElement
    expect(bar).not.toBeNull()
    // 底栏恢复紧凑高度 76px，封面恢复 48px
    expect(bar).toHaveClass('h-[76px]')
    expect(bar).not.toHaveClass('h-[88px]')
    // 展开侧栏：pl-5 = 20px，与 Logo / 导航项左缘对齐
    expect(bar).toHaveClass('pl-5')
    expect(bar).not.toHaveClass('pl-2.5')

    act(() => {
      useUiStore.setState({ sidebarCollapsed: true })
    })
    // 封面恢复 48px 后，收起态左内边距恢复 10px（48/2 + 10 = 34px，与 68px 图标栏中心对齐）
    expect(bar).toHaveClass('pl-2.5')
    expect(bar).not.toHaveClass('pl-1.5')
    expect(bar).toHaveClass('pr-4')
    const coverBtn = screen.getByRole('button', { name: '打开歌词' })
    expect(coverBtn).toHaveClass('w-12', 'h-12')
  })

  it('封面保留文字提示但不叠麦克风遮罩，右侧歌曲信息区也不渲染麦克风图标', () => {
    render(<PlayerBar onToggleLyrics={vi.fn()} />)

    const tooltips = screen.getAllByRole('tooltip')
    expect(tooltips.filter((t) => t.textContent === '打开歌词').length).toBe(2)

    const coverBtn = screen.getByRole('button', { name: '打开歌词' })
    expect(coverBtn.querySelector('span[aria-hidden]')).toBeNull()
    expect(coverBtn.querySelector('.lucide-mic-vocal')).toBeNull()

    const infoBtn = screen.getByRole('button', { name: '打开歌词：晴天' })
    expect(infoBtn.querySelector('.lucide-mic-vocal')).toBeNull()
    expect(infoBtn).toHaveClass('pb-song-info')
    const infoBg = infoBtn.querySelector('.pb-song-info-bg')
    expect(infoBg).not.toBeNull()
    expect(infoBg).toHaveClass('bg-white/[0.08]')
    expect(infoBtn).not.toHaveClass('active:scale-[0.985]')
    expect(infoBtn.className).not.toContain('transition-[background-color,transform]')
  })

  it('点击右侧标题、歌手或当前歌词任意位置都会进入歌词页', () => {
    mockLyricState.line = '故事的小黄花，从出生那年就飘着'
    const onToggleLyrics = vi.fn()
    render(<PlayerBar onToggleLyrics={onToggleLyrics} />)

    const infoBtn = screen.getByRole('button', { name: '打开歌词：晴天' })
    expect(infoBtn).toHaveTextContent('晴天')
    expect(infoBtn).toHaveTextContent('周杰伦')
    expect(infoBtn).toHaveTextContent('故事的小黄花，从出生那年就飘着')

    fireEvent.click(screen.getByText('晴天'))
    fireEvent.click(screen.getByText('周杰伦'))
    fireEvent.click(screen.getByText('故事的小黄花，从出生那年就飘着'))
    expect(onToggleLyrics).toHaveBeenCalledTimes(3)
  })

  it('侧栏收起时底栏左侧内边距走平滑过渡，封面与信息区都有明显的歌词入口反馈', () => {
    const { container } = render(<PlayerBar onToggleLyrics={vi.fn()} />)
    const bar = container.querySelector('[data-player-bar]') as HTMLElement
    expect(bar).toHaveClass('transition-[padding-left,background-color]')
    expect(bar).toHaveClass('duration-300')

    const coverBtn = screen.getByRole('button', { name: '打开歌词' })
    const infoBtn = screen.getByRole('button', { name: '打开歌词：晴天' })
    // 封面与右侧歌曲信息区都不再显示麦克风图标
    expect(coverBtn.querySelector('.lucide-mic-vocal')).toBeNull()
    expect(infoBtn.querySelector('.lucide-mic-vocal')).toBeNull()
    // 文字保持固定，悬停/按压只让独立背景层缩放
    expect(infoBtn.querySelector('.pb-song-info-bg')).toHaveClass('bg-white/[0.08]')
    expect(infoBtn).not.toHaveClass('active:scale-[0.985]')
  })

  it('切歌和歌词换行使用过渡容器重新挂载，不直接硬切文字', () => {
    mockLyricState.line = '故事的小黄花'
    const { rerender } = render(<PlayerBar onToggleLyrics={vi.fn()} />)

    const infoBtn = screen.getByRole('button', { name: '打开歌词：晴天' })
    const trackBefore = infoBtn.querySelector('.pb-track-info-swap') as HTMLElement
    const lyricBefore = infoBtn.querySelector('.pb-lyric-line-swap') as HTMLElement
    expect(trackBefore).toHaveTextContent('晴天')
    expect(lyricBefore).toHaveTextContent('故事的小黄花')

    act(() => {
      usePlayerStore.setState({
        currentSong: { ...SONG, id: '2', title: '稻香', artist: '周杰伦', path: '/music/2.mp3' },
      })
    })
    const nextInfoBtn = screen.getByRole('button', { name: '打开歌词：稻香' })
    const trackAfter = nextInfoBtn.querySelector('.pb-track-info-swap') as HTMLElement
    expect(trackAfter).toHaveTextContent('稻香')
    expect(trackAfter).not.toBe(trackBefore)

    mockLyricState.line = '还记得你说家是唯一的城堡'
    rerender(<PlayerBar onToggleLyrics={vi.fn()} />)
    const lyricAfter = nextInfoBtn.querySelector('.pb-lyric-line-swap') as HTMLElement
    expect(lyricAfter).toHaveTextContent('还记得你说家是唯一的城堡')
    expect(lyricAfter).not.toBe(lyricBefore)
  })

  it('Pro 版右键播放模式按钮打开播放模式菜单并可直接切换模式，标准版不弹出该菜单', () => {
    render(<PlayerBar onToggleLyrics={vi.fn()} />)
    const modeBtn = screen.getByRole('button', { name: '顺序播放' })
    const event = createEvent.contextMenu(modeBtn, { clientX: 360, clientY: 690 })
    fireEvent(modeBtn, event)

    if (!IS_PRO_EDITION) {
      expect(event.defaultPrevented).toBe(false)
      expect(screen.queryByRole('menu', { name: '播放模式' })).toBeNull()
      return
    }

    expect(event.defaultPrevented).toBe(true)
    const menu = screen.getByRole('menu', { name: '播放模式' })
    expect(menu).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitemradio', { name: '单曲循环' }))
    expect(usePlayerSettingsStore.getState().settings.playMode).toBe('loop')
    expect(screen.queryByRole('menu', { name: '播放模式' })).toBeNull()
  })

  it('底栏左下角右键阻止 WebView 原生菜单，并打开当前歌曲的全局右键菜单', () => {
    render(<PlayerBar onToggleLyrics={vi.fn()} />)
    const coverBtn = screen.getByRole('button', { name: '打开歌词' })

    const event = createEvent.contextMenu(coverBtn, { clientX: 42, clientY: 88 })
    fireEvent(coverBtn, event)

    expect(event.defaultPrevented).toBe(true)
    expect(useSongMenuStore.getState().menu).toMatchObject({
      songs: [SONG],
      x: 42,
      y: 88,
    })
  })

  it('底栏左下角右键在未播放歌曲时也只阻止原生菜单，不弹出空菜单', () => {
    usePlayerStore.setState({ currentSong: null })
    render(<PlayerBar onToggleLyrics={vi.fn()} />)
    const infoBtn = screen.getByRole('button', { name: '打开歌词：未在播放' })

    const event = createEvent.contextMenu(infoBtn, { clientX: 12, clientY: 34 })
    fireEvent(infoBtn, event)

    expect(event.defaultPrevented).toBe(true)
    expect(useSongMenuStore.getState().menu).toBeNull()
  })
})
