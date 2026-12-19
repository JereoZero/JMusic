import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '../../test/utils'
import AlbumsView from '../AlbumsView'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerStore } from '../../stores/playerStore'
import { useEntityNavStore } from '../../stores/entityNavStore'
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

  const switchToAlbums = () => fireEvent.click(screen.getByRole('button', { name: '专辑' }))

  it('默认打开显示歌手浏览（歌手优先于专辑），并按歌曲数排序', () => {
    render(<AlbumsView />)

    expect(screen.getByRole('heading', { name: '歌手' })).toBeInTheDocument()
    const browseGroup = screen.getByRole('group', { name: '浏览方式' })
    expect(Array.from(browseGroup.querySelectorAll('button')).map((b) => b.textContent)).toEqual([
      '歌手',
      '专辑',
    ])
    // 周杰伦 3 首 > 邓紫棋 1 首
    const cards = screen.getAllByRole('button', { name: /^查看歌手 / })
    expect(cards[0]).toHaveAccessibleName('查看歌手 周杰伦 的全部歌曲')
  })

  it('每次重新打开专辑页都默认落在歌手浏览', () => {
    const first = render(<AlbumsView />)
    fireEvent.click(screen.getByRole('button', { name: '专辑' }))
    expect(screen.getByRole('heading', { name: '专辑' })).toBeInTheDocument()
    first.unmount()

    render(<AlbumsView />)
    expect(screen.getByRole('heading', { name: '歌手' })).toBeInTheDocument()
  })

  it('按专辑+歌手分组展示封面网格与专辑数量', () => {
    render(<AlbumsView />)
    switchToAlbums()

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

  it('专辑默认按歌曲数从多到少排序', () => {
    render(<AlbumsView />)
    switchToAlbums()
    const cards = screen.getAllByRole('button', { name: /^查看专辑 / })
    // 叶惠美 2 首，其余各 1 首：歌曲数多的排最前
    expect(cards[0]).toHaveAccessibleName('查看专辑 叶惠美（周杰伦）')
  })

  it('隐藏歌曲不参与专辑展示', () => {
    useLibraryStore.setState({ hiddenPaths: new Set(['/music/2.mp3']) })
    render(<AlbumsView />)
    switchToAlbums()

    expect(screen.getByText('2 张')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '查看专辑 魔杰座（周杰伦）' })).toBeNull()
  })

  it('搜索按专辑名/歌手过滤（300ms 防抖）', async () => {
    render(<AlbumsView />)
    switchToAlbums()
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
    switchToAlbums()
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
    switchToAlbums()
    fireEvent.click(screen.getByRole('button', { name: '查看专辑 魔杰座（周杰伦）' }))
    expect(screen.getByRole('heading', { name: '魔杰座' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '返回专辑列表' }))
    expect(screen.getByRole('heading', { name: '专辑' })).toBeInTheDocument()
  })

  it('无歌曲时显示空状态', () => {
    useLibraryStore.setState({ songs: [] })
    render(<AlbumsView />)
    switchToAlbums()
    expect(screen.getByText('暂无专辑')).toBeInTheDocument()
  })

  it('网格卡片不再有圆形播放按钮（播放整张专辑走详情页「播放全部」）', () => {
    render(<AlbumsView />)
    switchToAlbums()
    // 网格里只有「查看专辑 X」这一个可点区域，没有「播放专辑 X」
    expect(screen.getByRole('button', { name: '查看专辑 倒数（邓紫棋）' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '播放专辑 倒数' })).toBeNull()
  })
})

describe('AlbumsView · 歌手选项', () => {
  // 千里之外是周杰伦与费玉清的合唱：应同时出现在两位歌手名下
  const DUET_SONGS: Song[] = [
    makeSong('1', '晴天', '周杰伦', '叶惠美', '/music/1.mp3', 269),
    makeSong('2', '千里之外', '周杰伦、费玉清', '依然范特西', '/music/2.mp3', 258),
    makeSong('3', '独唱', '费玉清', '个人专辑', '/music/3.mp3', 200),
    makeSong('4', '又一首', '费玉清', '个人专辑', '/music/4.mp3', 100),
  ]

  beforeEach(() => {
    sessionStorage.clear()
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)

    useLibraryStore.setState({
      songs: DUET_SONGS,
      likedPaths: new Set(),
      hiddenPaths: new Set(),
      isLoading: false,
      error: null,
    })
    usePlayerStore.setState({ currentSong: null, isPlaying: false })
  })

  const switchToArtists = () => fireEvent.click(screen.getByRole('button', { name: '歌手' }))

  it('切到歌手选项后按歌手聚合，合唱歌曲同时归属两位歌手', () => {
    render(<AlbumsView />)
    switchToArtists()

    expect(screen.getByRole('heading', { name: '歌手' })).toBeInTheDocument()
    expect(screen.getByText('2 位')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '查看歌手 费玉清 的全部歌曲' })).toBeInTheDocument()

    // 周杰伦：晴天 + 千里之外（合唱）；费玉清：千里之外 + 独唱 + 又一首
    expect(screen.getByText('2 首 · 2 张专辑')).toBeInTheDocument()
    expect(screen.getByText('3 首 · 2 张专辑')).toBeInTheDocument()
  })

  it('歌手默认按歌曲数从多到少排序', () => {
    render(<AlbumsView />)
    switchToArtists()
    const cards = screen.getAllByRole('button', { name: /^查看歌手 / })
    // 费玉清 3 首，周杰伦 2 首：歌曲数多的排最前
    expect(cards[0]).toHaveAccessibleName('查看歌手 费玉清 的全部歌曲')
  })

  it('歌手详情展示该歌手的全部歌曲，合唱曲目也在其中', () => {
    render(<AlbumsView />)
    switchToArtists()
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' }))

    expect(screen.getByRole('heading', { name: '周杰伦' })).toBeInTheDocument()
    expect(screen.getByText('晴天')).toBeInTheDocument()
    expect(screen.getByText('千里之外')).toBeInTheDocument()
    expect(screen.getByText('共 8:47')).toBeInTheDocument() // 269 + 258 = 527s
  })

  it('搜合唱里的任一歌手都能找到这首歌', async () => {
    render(<AlbumsView />)
    switchToArtists()

    const input = screen.getByLabelText('搜索歌手')
    fireEvent.change(input, { target: { value: '费玉清' } })

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350))
    })

    expect(screen.getByText('1 位')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 费玉清 的全部歌曲' }))

    // 合唱曲目在 B 的名下同样可见
    expect(screen.getByText('千里之外')).toBeInTheDocument()
    expect(screen.getByText('独唱')).toBeInTheDocument()
  })

  it('歌手详情播放全部使用 artist 队列来源', () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)

    render(<AlbumsView />)
    switchToArtists()
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' }))
    fireEvent.click(screen.getByRole('button', { name: '播放歌手 周杰伦' }))

    expect(playSongSpy).toHaveBeenCalledWith(
      DUET_SONGS[0],
      [DUET_SONGS[0], DUET_SONGS[1]],
      'artist'
    )
  })

  it('隐藏歌曲不参与歌手展示', () => {
    useLibraryStore.setState({ hiddenPaths: new Set(['/music/3.mp3', '/music/4.mp3']) })
    render(<AlbumsView />)
    switchToArtists()

    expect(screen.getByText('2 位')).toBeInTheDocument()
    expect(screen.getByText('2 首 · 2 张专辑')).toBeInTheDocument() // 费玉清只剩合唱
  })

  it('Esc 从歌手详情回到歌手网格', () => {
    render(<AlbumsView />)
    switchToArtists()
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 费玉清 的全部歌曲' }))
    expect(screen.getByRole('heading', { name: '费玉清' })).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('heading', { name: '歌手' })).toBeInTheDocument()
    expect(screen.getByText('2 位')).toBeInTheDocument()
  })
})

describe('AlbumsView · 跨视图跳转', () => {
  beforeEach(() => {
    sessionStorage.clear()
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)

    useLibraryStore.setState({
      songs: SONGS,
      likedPaths: new Set(),
      hiddenPaths: new Set(),
      isLoading: false,
      error: null,
    })
    usePlayerStore.setState({ currentSong: null, isPlaying: false })
    useEntityNavStore.setState({ request: null })
  })

  it('收到专辑跳转请求 → 直接打开专辑详情并消费请求', () => {
    useEntityNavStore.getState().navigate({ type: 'album', key: '叶惠美\u0000周杰伦' })
    render(<AlbumsView />)

    expect(screen.getByRole('heading', { name: '叶惠美' })).toBeInTheDocument()
    expect(useEntityNavStore.getState().request).toBeNull()
  })

  it('收到歌手跳转请求 → 打开歌手详情并把浏览方式切到歌手', () => {
    useEntityNavStore.getState().navigate({ type: 'artist', key: '邓紫棋' })
    render(<AlbumsView />)

    expect(screen.getByRole('heading', { name: '邓紫棋' })).toBeInTheDocument()
    expect(useEntityNavStore.getState().request).toBeNull()

    // 返回时落在歌手网格，而不是专辑网格
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('heading', { name: '歌手' })).toBeInTheDocument()
  })

  it('目标不存在（歌曲已隐藏）→ 停在网格而不是空白详情', () => {
    useLibraryStore.setState({ hiddenPaths: new Set(['/music/1.mp3', '/music/3.mp3']) })
    useEntityNavStore.getState().navigate({ type: 'album', key: '叶惠美\u0000周杰伦' })
    render(<AlbumsView />)

    expect(screen.getByRole('heading', { name: '专辑' })).toBeInTheDocument()
  })
})
