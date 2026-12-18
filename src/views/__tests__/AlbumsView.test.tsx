import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '../../test/utils'
import AlbumsView from '../AlbumsView'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerStore } from '../../stores/playerStore'
import type { Song } from '../../types'

// 封面走 Tauri IPC，与专辑聚合/导航逻辑无关：桩掉避免异步噪音
vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
  prefetchCovers: vi.fn(),
}))

function makeSong(
  id: string,
  title: string,
  artist: string,
  album: string,
  path: string,
  duration = 180
): Song {
  return {
    id,
    title,
    artist,
    album,
    duration,
    path,
    created_at: '2026-01-01T00:00:00Z',
  }
}

const SONGS: Song[] = [
  makeSong('1', '晴天', '周杰伦', '叶惠美', '/music/1.mp3', 269),
  makeSong('2', '稻香', '周杰伦', '魔杰座', '/music/2.mp3', 223),
  makeSong('3', '以父之名', '周杰伦', '叶惠美', '/music/3.mp3', 342),
  makeSong('4', '倒数', '邓紫棋', '倒数', '/music/4.mp3', 210),
]

describe('AlbumsView', () => {
  beforeEach(() => {
    // 搜索词与排序持久化在 sessionStorage：清掉避免用例间串状态
    sessionStorage.clear()
    // setup.ts 里的 ResizeObserver 是 vi.fn 实现，会被 afterEach 的
    // vi.restoreAllMocks() 清掉；此处换成稳定的类实现，供详情页虚拟列表观测尺寸
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    // 虚拟列表需要非零视口尺寸才会渲染行
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)

    useLibraryStore.setState({
      songs: SONGS,
      likedPaths: new Set(['/music/1.mp3']),
      hiddenPaths: new Set(),
      isLoading: false,
      error: null,
    })
    usePlayerStore.setState({
      currentSong: null,
      isPlaying: false,
    })
  })

  it('按专辑+歌手分组展示封面网格与专辑数量', () => {
    render(<AlbumsView />)

    expect(screen.getByRole('heading', { name: '专辑' })).toBeInTheDocument()
    expect(screen.getByText('3 张')).toBeInTheDocument()

    // 三张专辑（叶惠美同名两条曲目合并为一张）
    expect(screen.getByRole('button', { name: '查看专辑 叶惠美（周杰伦）' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '查看专辑 魔杰座（周杰伦）' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '查看专辑 倒数（邓紫棋）' })).toBeInTheDocument()
    expect(screen.getAllByText('周杰伦 · 2 首')).toHaveLength(1)
    expect(screen.getByText('周杰伦 · 1 首')).toBeInTheDocument()
    expect(screen.getByText('邓紫棋 · 1 首')).toBeInTheDocument()
  })

  it('隐藏歌曲不参与专辑展示', () => {
    useLibraryStore.setState({ hiddenPaths: new Set(['/music/2.mp3']) })
    render(<AlbumsView />)

    expect(screen.getByText('2 张')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '查看专辑 魔杰座（周杰伦）' })).toBeNull()
  })

  it('搜索按专辑名/歌手过滤（300ms 防抖）', async () => {
    render(<AlbumsView />)
    const input = screen.getByLabelText('搜索专辑或歌手')
    fireEvent.change(input, { target: { value: '邓紫棋' } })

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350))
    })

    expect(screen.getByText('1 张')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '查看专辑 倒数（邓紫棋）' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '查看专辑 叶惠美（周杰伦）' })).toBeNull()
  })

  it('点击专辑进入详情，展示曲目并可播放整张专辑 / 返回列表', async () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)

    render(<AlbumsView />)
    fireEvent.click(screen.getByRole('button', { name: '查看专辑 叶惠美（周杰伦）' }))

    // 详情页：标题、元信息、曲目与新队列来源
    expect(screen.getByRole('heading', { name: '叶惠美' })).toBeInTheDocument()
    expect(screen.getAllByText('周杰伦').length).toBeGreaterThan(0)
    expect(screen.getByText('2 首')).toBeInTheDocument()
    expect(screen.getByText('共 10:11')).toBeInTheDocument() // 269 + 342 = 611s
    expect(screen.getByText('已喜欢 1 首')).toBeInTheDocument()
    expect(screen.getByText('晴天')).toBeInTheDocument()
    expect(screen.getByText('以父之名')).toBeInTheDocument()

    // 播放全部：第一首 + 整张专辑队列，source 为 album
    fireEvent.click(screen.getByRole('button', { name: '播放专辑 叶惠美' }))
    expect(playSongSpy).toHaveBeenCalledWith(SONGS[0], [SONGS[0], SONGS[2]], 'album')

    // Esc 返回专辑网格
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('heading', { name: '专辑' })).toBeInTheDocument()
    expect(screen.getByText('3 张')).toBeInTheDocument()
  })

  it('点击返回按钮回到专辑列表', () => {
    render(<AlbumsView />)
    fireEvent.click(screen.getByRole('button', { name: '查看专辑 魔杰座（周杰伦）' }))
    expect(screen.getByRole('heading', { name: '魔杰座' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '返回专辑列表' }))
    expect(screen.getByRole('heading', { name: '专辑' })).toBeInTheDocument()
  })

  it('网格卡片播放按钮直接播放整张专辑', () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)

    render(<AlbumsView />)
    fireEvent.click(screen.getByRole('button', { name: '播放专辑 倒数' }))

    expect(playSongSpy).toHaveBeenCalledWith(SONGS[3], [SONGS[3]], 'album')
  })

  it('无歌曲时显示空状态', () => {
    useLibraryStore.setState({ songs: [] })
    render(<AlbumsView />)
    expect(screen.getByText('暂无专辑')).toBeInTheDocument()
  })
})
