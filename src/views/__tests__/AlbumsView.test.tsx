import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, waitFor, within } from '../../test/utils'
import AlbumsView from '../AlbumsView'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerStore } from '../../stores/playerStore'
import { useEntityNavStore } from '../../stores/entityNavStore'
import { useArtistCoverDialogStore } from '../../stores/artistCoverDialogStore'
import { albumKeyOfSong } from '../../utils/albums'
import { artistKeyOfName } from '../../utils/artists'
import { requestBrowseResetRoot, VIEW_HISTORY_BACK_EVENT } from '../../utils/navigationEvents'
import type { Song } from '../../types'
import { toast } from 'sonner'

const sonnerMock = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
}))

vi.mock('sonner', () => ({ toast: sonnerMock.toast }))

// 非封面测试：保留真实 API 其余方法，只把封面 IPC 桩成默认空结果，避免预取日志噪音
vi.mock('../../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api')>()
  const { withMockCoverApi } = await import('../../test/coverMocks')
  return withMockCoverApi(actual)
})

// 封面走 Tauri IPC，与专辑聚合/导航逻辑无关：桩掉避免异步噪音
// 通过可变桩控制返回值，用来验证歌手头像优先、缺图回退专辑封面的显示优先级
const mockCover = vi.hoisted(() => ({
  value: null as string | null,
  byPath: {} as Record<string, string | null>,
}))

const mockAvatar = vi.hoisted(() => ({ value: null as string | null }))

vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: (path?: string) => ({
    cover: path && path in mockCover.byPath ? mockCover.byPath[path] : mockCover.value,
    isLoading: false,
  }),
  prefetchCovers: vi.fn(),
}))

vi.mock('../../hooks/useArtistAvatar', () => ({
  useArtistAvatar: () => ({ avatar: mockAvatar.value, isLoading: false }),
  clearArtistAvatarCache: vi.fn(),
  prefetchArtistAvatars: vi.fn(),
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
    mockCover.value = null
    mockCover.byPath = {}
    mockAvatar.value = null
    useArtistCoverDialogStore.getState().close()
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
      artistCovers: {},
      isLoading: false,
      error: null,
    })
    usePlayerStore.setState({
      currentSong: null,
      isPlaying: false,
    })
    useEntityNavStore.setState({
      request: null,
      browseDetailOrigin: { albums: null, artists: null },
    })
  })

  it('歌手视图按歌曲数排序，不再有顶部浏览方式分段切换', () => {
    render(<AlbumsView mode="artists" />)

    expect(screen.getByRole('heading', { name: '歌手' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: '浏览方式' })).toBeNull()
    expect(screen.queryByLabelText('搜索专辑或歌手')).toBeNull()
    // 周杰伦 3 首 > 邓紫棋 1 首
    const cards = screen.getAllByRole('button', { name: /^查看歌手 / })
    expect(cards[0]).toHaveAccessibleName('查看歌手 周杰伦 的全部歌曲')
  })

  it('歌手卡优先显示在线歌手头像，不被专辑封面覆盖', () => {
    mockAvatar.value = 'artist-avatar-b64'
    mockCover.value = 'album-cover-b64'
    const { container } = render(<AlbumsView mode="artists" />)

    const sources = Array.from(container.querySelectorAll('img')).map((img) => img.src)
    expect(sources.some((src) => src.includes('artist-avatar-b64'))).toBe(true)
    expect(sources.some((src) => src.includes('album-cover-b64'))).toBe(false)
  })

  it('歌手没有在线头像时回退显示之前的专辑封面', () => {
    mockAvatar.value = null
    mockCover.value = 'album-cover-b64'
    const { container } = render(<AlbumsView mode="artists" />)

    const sources = Array.from(container.querySelectorAll('img')).map((img) => img.src)
    expect(sources.some((src) => src.includes('album-cover-b64'))).toBe(true)
  })

  it('设置自定义歌手头像封面后，歌手卡用所选专辑封面替换在线头像', () => {
    mockAvatar.value = 'artist-avatar-b64'
    mockCover.value = 'fallback-cover-b64'
    mockCover.byPath = { '/music/2.mp3': 'custom-cover-b64' }
    useLibraryStore.setState({
      artistCovers: { [artistKeyOfName('周杰伦')]: '/music/2.mp3' },
    })
    render(<AlbumsView mode="artists" />)

    const jayCard = screen
      .getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' })
      .closest('[data-entity-key]') as HTMLElement
    const sources = Array.from(jayCard.querySelectorAll('img')).map((img) => img.src)
    expect(sources.some((src) => src.includes('custom-cover-b64'))).toBe(true)
    expect(sources.some((src) => src.includes('artist-avatar-b64'))).toBe(false)
  })

  it('自定义歌手封面映射到已删除的歌曲时自动回退在线头像', () => {
    mockAvatar.value = 'artist-avatar-b64'
    useLibraryStore.setState({
      artistCovers: { [artistKeyOfName('周杰伦')]: '/music/deleted.mp3' },
    })
    render(<AlbumsView mode="artists" />)

    const jayCard = screen
      .getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' })
      .closest('[data-entity-key]') as HTMLElement
    const sources = Array.from(jayCard.querySelectorAll('img')).map((img) => img.src)
    expect(sources.some((src) => src.includes('artist-avatar-b64'))).toBe(true)
  })

  it('右键歌手卡弹出右键菜单，选择更换头像封面会打开歌手封面选择弹窗', async () => {
    render(<AlbumsView mode="artists" />)
    const jayCard = screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' })
    fireEvent.contextMenu(jayCard, { clientX: 120, clientY: 80 })

    const menu = screen.getByRole('menu', { name: '歌手操作' })
    expect(menu).toBeInTheDocument()
    const item = screen.getByRole('menuitem', { name: /更换歌手头像封面/ })
    fireEvent.click(item)

    expect(useArtistCoverDialogStore.getState().artist?.name).toBe('周杰伦')
    // 菜单退场期间保留旧内容淡出，随后卸载
    expect(screen.getByRole('menu', { name: '歌手操作' })).toHaveAttribute('data-state', 'closing')
    await waitFor(() => {
      expect(screen.queryByRole('menu', { name: '歌手操作' })).toBeNull()
    })
  })

  it('歌手详情头像也支持右键更换封面，并按自定义封面显示', () => {
    mockCover.value = 'fallback-cover-b64'
    mockCover.byPath = { '/music/2.mp3': 'custom-cover-b64' }
    useLibraryStore.setState({
      artistCovers: { [artistKeyOfName('周杰伦')]: '/music/2.mp3' },
    })
    render(<AlbumsView mode="artists" />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' }))

    const avatarButton = screen.getByRole('button', { name: '播放歌手 周杰伦（封面）' })
    const detailSources = Array.from(avatarButton.querySelectorAll('img')).map((img) => img.src)
    expect(detailSources.some((src) => src.includes('custom-cover-b64'))).toBe(true)

    fireEvent.contextMenu(avatarButton, { clientX: 200, clientY: 150 })
    expect(screen.getByRole('menu', { name: '歌手操作' })).toBeInTheDocument()
  })

  it('专辑视图固定展示专辑网格，不含顶部浏览方式分段切换', () => {
    render(<AlbumsView mode="albums" />)
    expect(screen.getByRole('heading', { name: '专辑' })).toBeInTheDocument()
    expect(screen.getByText('3 张')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: '浏览方式' })).toBeNull()
    expect(screen.getByLabelText('搜索专辑或歌手')).toBeInTheDocument()
  })

  it('按专辑+歌手分组展示封面网格与专辑数量', () => {
    render(<AlbumsView mode="albums" />)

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
    render(<AlbumsView mode="albums" />)
    const cards = screen.getAllByRole('button', { name: /^查看专辑 / })
    // 叶惠美 2 首，其余各 1 首：歌曲数多的排最前
    expect(cards[0]).toHaveAccessibleName('查看专辑 叶惠美（周杰伦）')
  })

  it('隐藏歌曲不参与专辑展示', () => {
    useLibraryStore.setState({ hiddenPaths: new Set(['/music/2.mp3']) })
    render(<AlbumsView mode="albums" />)

    expect(screen.getByText('2 张')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '查看专辑 魔杰座（周杰伦）' })).toBeNull()
  })

  it('搜索按专辑名/歌手过滤（300ms 防抖）', async () => {
    render(<AlbumsView mode="albums" />)
    const input = screen.getByLabelText('搜索专辑或歌手')
    fireEvent.change(input, { target: { value: '邓紫棋' } })

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350))
    })

    expect(screen.getByText('1 张')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '查看专辑 倒数（邓紫棋）' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '查看专辑 叶惠美（周杰伦）' })).toBeNull()
  })

  it('专辑详情页内可搜索曲目，显示匹配数并区分无匹配空状态', async () => {
    render(<AlbumsView mode="albums" />)
    fireEvent.click(screen.getByRole('button', { name: '查看专辑 叶惠美（周杰伦）' }))
    const input = screen.getByLabelText('在专辑内搜索歌曲')
    fireEvent.change(input, { target: { value: '以父' } })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350))
    })
    expect(screen.getByRole('button', { name: '把「以父之名」加入歌单' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '把「晴天」加入歌单' })).toBeNull()
    expect(screen.getByText('匹配 1 首')).toBeInTheDocument()

    fireEvent.change(input, { target: { value: '不存在的歌' } })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350))
    })
    expect(screen.getByText('没有匹配的歌曲')).toBeInTheDocument()
    expect(screen.getByText('换个关键词试试')).toBeInTheDocument()
  })

  it('点击专辑进入详情，展示曲目并可播放整张专辑 / 返回列表', async () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.9)

    render(<AlbumsView mode="albums" />)
    fireEvent.click(screen.getByRole('button', { name: '查看专辑 叶惠美（周杰伦）' }))

    // 详情页：标题、元信息、曲目与新队列来源
    expect(screen.getByRole('heading', { name: '叶惠美' })).toBeInTheDocument()
    expect(screen.getAllByText('周杰伦').length).toBeGreaterThan(0)
    expect(screen.getByText('2 首')).toBeInTheDocument()
    expect(screen.getByText('共 10:11')).toBeInTheDocument() // 269 + 342 = 611s
    expect(screen.getByText('已喜欢 1 首')).toBeInTheDocument()
    expect(screen.getByText('晴天')).toBeInTheDocument()
    expect(screen.getByText('以父之名')).toBeInTheDocument()

    // 播放全部：随机挑一首作为起点（Math.random=0.9 → 选第二首），队列仍为整张专辑，source 为 album
    fireEvent.click(screen.getByRole('button', { name: '播放专辑 叶惠美' }))
    expect(playSongSpy).toHaveBeenCalledWith(
      SONGS[2],
      [SONGS[0], SONGS[2]],
      'album',
      albumKeyOfSong(SONGS[0])
    )
    expect(toast).toHaveBeenCalledWith('正在播放专辑《叶惠美》（顺序播放，共 2 首）')

    // Esc 返回专辑网格
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('heading', { name: '专辑' })).toBeInTheDocument()
    expect(screen.getByText('3 张')).toBeInTheDocument()
    randomSpy.mockRestore()
  })

  it('专辑详情顶栏「正在播放」使用与其他界面一致的大号按钮，并位于搜索框左侧', () => {
    render(<AlbumsView mode="albums" />)
    fireEvent.click(screen.getByRole('button', { name: '查看专辑 叶惠美（周杰伦）' }))

    const nowPlaying = screen.getByRole('button', { name: '正在播放' })
    const input = screen.getByLabelText('在专辑内搜索歌曲')
    expect(nowPlaying).toHaveTextContent('正在播放')
    expect(nowPlaying).toHaveClass('h-10')
    expect(nowPlaying).not.toHaveClass('w-9')
    expect(
      nowPlaying.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it('点击专辑详情左侧封面也会随机起点播放整张专辑', () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.9)

    render(<AlbumsView mode="albums" />)
    fireEvent.click(screen.getByRole('button', { name: '查看专辑 叶惠美（周杰伦）' }))

    fireEvent.click(screen.getByRole('button', { name: '播放专辑 叶惠美（封面）' }))
    expect(playSongSpy).toHaveBeenCalledWith(
      SONGS[2],
      [SONGS[0], SONGS[2]],
      'album',
      albumKeyOfSong(SONGS[0])
    )
    randomSpy.mockRestore()
  })

  it('专辑详情中的歌手名点击后发起歌手详情跨视图请求，由歌手视图打开详情', () => {
    render(<AlbumsView mode="albums" />)
    fireEvent.click(screen.getByRole('button', { name: '查看专辑 叶惠美（周杰伦）' }))
    expect(screen.getByRole('heading', { name: '叶惠美' })).toBeInTheDocument()

    const artistLink = screen.getByRole('button', { name: '查看歌手 周杰伦' })
    expect(artistLink).toHaveTextContent('周杰伦')
    fireEvent.click(artistLink)

    expect(useEntityNavStore.getState().request).toEqual({
      type: 'artist',
      key: artistKeyOfName('周杰伦'),
    })
    // 当前仍是专辑详情；切到独立歌手视图后再消费请求打开详情
    expect(screen.getByRole('heading', { name: '叶惠美' })).toBeInTheDocument()
  })

  it('专辑详情封面与信息头支持右键弹出专辑菜单并执行整张专辑操作', () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    render(<AlbumsView mode="albums" />)
    fireEvent.click(screen.getByRole('button', { name: '查看专辑 叶惠美（周杰伦）' }))

    const cover = screen.getByRole('button', { name: '播放专辑 叶惠美（封面）' })
    fireEvent.contextMenu(cover, { clientX: 200, clientY: 150 })
    expect(screen.getByRole('menu', { name: '专辑操作' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '播放整个专辑' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '添加到播放列表' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '加入歌单…' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '隐藏该专辑的全部歌曲' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('menuitem', { name: '播放整个专辑' }))
    expect(playSongSpy).toHaveBeenCalledWith(
      SONGS[0],
      [SONGS[0], SONGS[2]],
      'album',
      albumKeyOfSong(SONGS[0])
    )

    fireEvent.contextMenu(screen.getByRole('heading', { name: '叶惠美' }), {
      clientX: 260,
      clientY: 120,
    })
    expect(screen.getByRole('menu', { name: '专辑操作' })).toBeInTheDocument()
  })

  it('专辑详情左侧二级菜单条目支持右键打开该专辑的菜单', () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    render(<AlbumsView mode="albums" />)
    fireEvent.click(screen.getByRole('button', { name: '查看专辑 叶惠美（周杰伦）' }))

    fireEvent.contextMenu(screen.getByRole('button', { name: '切换到专辑 魔杰座' }))
    expect(screen.getByRole('menu', { name: '专辑操作' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: '播放整个专辑' }))
    expect(playSongSpy).toHaveBeenCalledWith(
      SONGS[1],
      [SONGS[1]],
      'album',
      albumKeyOfSong(SONGS[1])
    )
  })

  it('歌手详情标题区与左侧二级菜单也支持右键弹出歌手菜单', () => {
    render(<AlbumsView mode="artists" />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' }))

    fireEvent.contextMenu(screen.getByRole('heading', { name: '周杰伦' }))
    expect(screen.getByRole('menu', { name: '歌手操作' })).toBeInTheDocument()

    fireEvent.contextMenu(screen.getByRole('button', { name: '切换到歌手 邓紫棋' }))
    expect(screen.getAllByRole('menu', { name: '歌手操作' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('menuitem', { name: /更换歌手头像封面/ }))
    expect(useArtistCoverDialogStore.getState().artist?.name).toBe('邓紫棋')
  })

  it('点击返回按钮回到专辑列表', () => {
    render(<AlbumsView mode="albums" />)
    fireEvent.click(screen.getByRole('button', { name: '查看专辑 魔杰座（周杰伦）' }))
    expect(screen.getByRole('heading', { name: '魔杰座' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '返回专辑列表' }))
    expect(screen.getByRole('heading', { name: '专辑' })).toBeInTheDocument()
  })

  it('无歌曲时显示空状态', () => {
    useLibraryStore.setState({ songs: [] })
    render(<AlbumsView mode="albums" />)
    expect(screen.getByText('暂无专辑')).toBeInTheDocument()
  })

  it('网格卡片不再有圆形播放按钮（播放整张专辑走详情页「播放全部」）', () => {
    render(<AlbumsView mode="albums" />)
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
    useEntityNavStore.setState({
      request: null,
      browseDetailOrigin: { albums: null, artists: null },
    })
  })

  it('歌手视图按歌手聚合，合唱歌曲同时归属两位歌手', () => {
    render(<AlbumsView mode="artists" />)

    expect(screen.getByRole('heading', { name: '歌手' })).toBeInTheDocument()
    expect(screen.getByText('2 位')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '查看歌手 费玉清 的全部歌曲' })).toBeInTheDocument()

    // 周杰伦：晴天 + 千里之外（合唱）；费玉清：千里之外 + 独唱 + 又一首
    expect(screen.getByText('2 首 · 2 张专辑')).toBeInTheDocument()
    expect(screen.getByText('3 首 · 2 张专辑')).toBeInTheDocument()
  })

  it('歌手默认按歌曲数从多到少排序', () => {
    render(<AlbumsView mode="artists" />)
    const cards = screen.getAllByRole('button', { name: /^查看歌手 / })
    // 费玉清 3 首，周杰伦 2 首：歌曲数多的排最前
    expect(cards[0]).toHaveAccessibleName('查看歌手 费玉清 的全部歌曲')
  })

  it('歌手详情展示该歌手的全部歌曲，合唱曲目也在其中', () => {
    render(<AlbumsView mode="artists" />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' }))

    expect(screen.getByRole('heading', { name: '周杰伦' })).toBeInTheDocument()
    expect(screen.getByText('晴天')).toBeInTheDocument()
    expect(screen.getByText('千里之外')).toBeInTheDocument()
    expect(screen.getByText('共 8:47')).toBeInTheDocument() // 269 + 258 = 527s
  })

  it('歌手详情「N 张专辑」发起切到专辑并筛选该歌手的请求，当前歌手详情保留供返回', () => {
    render(<AlbumsView mode="artists" />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' }))

    const albumStat = screen.getByRole('button', { name: '查看歌手 周杰伦 的 2 张专辑' })
    expect(albumStat).toHaveTextContent('2 张专辑')
    fireEvent.click(albumStat)

    expect(useEntityNavStore.getState().request).toEqual({
      type: 'browse',
      mode: 'albums',
      artistKey: artistKeyOfName('周杰伦'),
    })
    expect(screen.getByRole('heading', { name: '周杰伦' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '专辑' })).toBeNull()
  })

  it('专辑视图消费带歌手的筛选请求：包含合唱专辑，清除筛选后恢复全部专辑', () => {
    render(<AlbumsView mode="albums" />)
    act(() => {
      useEntityNavStore.getState().navigate({
        type: 'browse',
        mode: 'albums',
        artistKey: artistKeyOfName('周杰伦'),
      })
    })

    expect(screen.getByRole('heading', { name: '专辑' })).toBeInTheDocument()
    expect(useEntityNavStore.getState().request).toBeNull()
    expect(screen.getByText('歌手：周杰伦')).toBeInTheDocument()
    expect(screen.getByTestId('view-header-count')).toHaveTextContent('2 张')
    expect(screen.getByRole('button', { name: '查看专辑 叶惠美（周杰伦）' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: '查看专辑 依然范特西（周杰伦、费玉清）' })
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '查看专辑 个人专辑（费玉清）' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '清除歌手筛选' }))
    expect(screen.queryByText('歌手：周杰伦')).toBeNull()
    expect(screen.getByTestId('view-header-count')).toHaveTextContent('3 张')
    expect(screen.getByRole('button', { name: '查看专辑 个人专辑（费玉清）' })).toBeInTheDocument()
  })

  it('从歌手专辑筛选结果进入专辑详情，返回后保持筛选；再次点击当前专辑项回到根列表并清除筛选', () => {
    render(<AlbumsView mode="albums" />)
    act(() => {
      useEntityNavStore.getState().navigate({
        type: 'browse',
        mode: 'albums',
        artistKey: artistKeyOfName('周杰伦'),
      })
    })

    fireEvent.click(screen.getByRole('button', { name: '查看专辑 叶惠美（周杰伦）' }))
    expect(screen.getByRole('heading', { name: '叶惠美' })).toBeInTheDocument()

    // Esc 返回后仍保持歌手筛选
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('heading', { name: '专辑' })).toBeInTheDocument()
    expect(screen.getByText('歌手：周杰伦')).toBeInTheDocument()
    expect(screen.getByTestId('view-header-count')).toHaveTextContent('2 张')

    // 再次点击当前高亮的「专辑」：回到完整专辑根列表（含关闭当前详情）
    fireEvent.click(screen.getByRole('button', { name: '查看专辑 叶惠美（周杰伦）' }))
    expect(screen.getByRole('heading', { name: '叶惠美' })).toBeInTheDocument()
    act(() => requestBrowseResetRoot('albums'))
    expect(screen.queryByRole('heading', { name: '叶惠美' })).toBeNull()
    expect(screen.getByRole('heading', { name: '专辑' })).toBeInTheDocument()
    expect(screen.queryByText('歌手：周杰伦')).toBeNull()
    expect(screen.getByTestId('view-header-count')).toHaveTextContent('3 张')
  })

  it('进入歌手专辑筛选时清空之前残留的专辑搜索词', async () => {
    sessionStorage.setItem('search:albums', '费玉清')
    render(<AlbumsView mode="albums" />)
    act(() => {
      useEntityNavStore.getState().navigate({
        type: 'browse',
        mode: 'albums',
        artistKey: artistKeyOfName('周杰伦'),
      })
    })

    expect(screen.getByLabelText('搜索专辑或歌手')).toHaveValue('')
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350))
    })
    expect(screen.getByTestId('view-header-count')).toHaveTextContent('2 张')
  })

  it('搜合唱里的任一歌手都能找到这首歌', async () => {
    render(<AlbumsView mode="artists" />)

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

  it('歌手详情播放全部随机起点并使用 artist 队列来源', () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.9)

    render(<AlbumsView mode="artists" />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' }))
    fireEvent.click(screen.getByRole('button', { name: '播放歌手 周杰伦' }))

    expect(playSongSpy).toHaveBeenCalledWith(
      DUET_SONGS[1],
      [DUET_SONGS[0], DUET_SONGS[1]],
      'artist',
      artistKeyOfName('周杰伦')
    )
    expect(toast).toHaveBeenCalledWith('正在播放周杰伦的曲子（顺序播放，共 2 首）')
    randomSpy.mockRestore()
  })

  it('点击歌手详情左侧封面随机起点播放歌手全部歌曲', () => {
    const playSongSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue(undefined)
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.9)

    render(<AlbumsView mode="artists" />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' }))
    fireEvent.click(screen.getByRole('button', { name: '播放歌手 周杰伦（封面）' }))

    expect(playSongSpy).toHaveBeenCalledWith(
      DUET_SONGS[1],
      [DUET_SONGS[0], DUET_SONGS[1]],
      'artist',
      artistKeyOfName('周杰伦')
    )
    randomSpy.mockRestore()
  })

  it('隐藏歌曲不参与歌手展示', () => {
    useLibraryStore.setState({ hiddenPaths: new Set(['/music/3.mp3', '/music/4.mp3']) })
    render(<AlbumsView mode="artists" />)

    expect(screen.getByText('2 位')).toBeInTheDocument()
    expect(screen.getByText('2 首 · 2 张专辑')).toBeInTheDocument() // 费玉清只剩合唱
  })

  it('Esc 从歌手详情回到歌手网格', () => {
    render(<AlbumsView mode="artists" />)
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
    useEntityNavStore.setState({
      request: null,
      browseDetailOrigin: { albums: null, artists: null },
    })
  })

  it('专辑视图收到专辑跳转请求 → 直接打开专辑详情并消费请求', () => {
    useEntityNavStore.getState().navigate({ type: 'album', key: '叶惠美\u0000周杰伦' })
    render(<AlbumsView mode="albums" />)

    expect(screen.getByRole('heading', { name: '叶惠美' })).toBeInTheDocument()
    expect(useEntityNavStore.getState().request).toBeNull()
  })

  it('歌手视图收到歌手跳转请求 → 打开歌手详情并消费请求', () => {
    useEntityNavStore.getState().navigate({ type: 'artist', key: '邓紫棋' })
    render(<AlbumsView mode="artists" />)

    expect(screen.getByRole('heading', { name: '邓紫棋' })).toBeInTheDocument()
    expect(useEntityNavStore.getState().request).toBeNull()

    // 返回时落在歌手网格，而不是专辑网格
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('heading', { name: '歌手' })).toBeInTheDocument()
  })

  it('不匹配的视图不消费也不打开详情（歌手请求留给独立歌手视图）', () => {
    useEntityNavStore.getState().navigate({ type: 'artist', key: '邓紫棋' })
    render(<AlbumsView mode="albums" />)

    expect(screen.getByRole('heading', { name: '专辑' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '邓紫棋' })).toBeNull()
    expect(useEntityNavStore.getState().request).toEqual({ type: 'artist', key: '邓紫棋' })
  })

  it('browse 请求关闭当前详情并消费请求（供 Agent / 侧栏清状态入口）', () => {
    useEntityNavStore.getState().navigate({ type: 'album', key: '叶惠美\u0000周杰伦' })
    render(<AlbumsView mode="albums" />)
    expect(screen.getByRole('heading', { name: '叶惠美' })).toBeInTheDocument()

    act(() => {
      useEntityNavStore.getState().navigate({ type: 'browse', mode: 'albums' })
    })
    expect(screen.queryByRole('heading', { name: '叶惠美' })).toBeNull()
    expect(screen.getByRole('heading', { name: '专辑' })).toBeInTheDocument()
    expect(useEntityNavStore.getState().request).toBeNull()
  })

  it('目标不存在（歌曲已隐藏）→ 停在网格而不是空白详情', () => {
    useLibraryStore.setState({ hiddenPaths: new Set(['/music/1.mp3', '/music/3.mp3']) })
    useEntityNavStore.getState().navigate({ type: 'album', key: '叶惠美\u0000周杰伦' })
    render(<AlbumsView mode="albums" />)

    expect(screen.getByRole('heading', { name: '专辑' })).toBeInTheDocument()
  })

  it('专辑与歌手视图同时挂载时各自独立保留搜索、详情与操作状态', () => {
    const { getByTestId } = render(
      <div>
        <div data-testid="albums-pane">
          <AlbumsView mode="albums" />
        </div>
        <div data-testid="artists-pane">
          <AlbumsView mode="artists" />
        </div>
      </div>
    )
    const albumsPane = getByTestId('albums-pane')
    const artistsPane = getByTestId('artists-pane')

    // 歌手视图打开歌手详情，不影响专辑视图留在专辑网格
    fireEvent.click(within(artistsPane).getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' }))
    expect(within(artistsPane).getByRole('heading', { name: '周杰伦' })).toBeInTheDocument()
    expect(within(albumsPane).getByRole('heading', { name: '专辑' })).toBeInTheDocument()

    // 专辑视图打开专辑详情；回到专辑根列表后输入搜索词，不影响歌手视图的详情与搜索框
    fireEvent.click(within(albumsPane).getByRole('button', { name: '查看专辑 叶惠美（周杰伦）' }))
    expect(within(albumsPane).getByRole('heading', { name: '叶惠美' })).toBeInTheDocument()
    act(() => requestBrowseResetRoot('albums'))
    fireEvent.change(within(albumsPane).getByLabelText('搜索专辑或歌手'), {
      target: { value: '叶惠美' },
    })
    expect(within(albumsPane).getByLabelText('搜索专辑或歌手')).toHaveValue('叶惠美')
    expect(within(artistsPane).getByLabelText('搜索歌手')).toHaveValue('')
    expect(within(artistsPane).getByRole('heading', { name: '周杰伦' })).toBeInTheDocument()
  })

  it('从另一实体详情关联进入时，详情返回请求沿视图历史回退而不是直接关详情', () => {
    useEntityNavStore.setState({
      request: null,
      browseDetailOrigin: { albums: 'artists', artists: null },
    })
    useEntityNavStore.getState().navigate({ type: 'album', key: '叶惠美\u0000周杰伦' })
    render(<AlbumsView mode="albums" />)
    expect(screen.getByRole('heading', { name: '叶惠美' })).toBeInTheDocument()

    const onHistoryBack = vi.fn((e: Event) => e.preventDefault())
    window.addEventListener(VIEW_HISTORY_BACK_EVENT, onHistoryBack)
    try {
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(onHistoryBack).toHaveBeenCalledTimes(1)
      expect(screen.getByRole('heading', { name: '叶惠美' })).toBeInTheDocument()
    } finally {
      window.removeEventListener(VIEW_HISTORY_BACK_EVENT, onHistoryBack)
    }
  })
})

describe('AlbumsView 正在播放定位', () => {
  beforeEach(() => {
    sessionStorage.clear()
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    Element.prototype.scrollIntoView = vi.fn()
    useLibraryStore.setState({
      songs: SONGS,
      likedPaths: new Set(),
      hiddenPaths: new Set(),
      isLoading: false,
      error: null,
    })
    useEntityNavStore.setState({
      request: null,
      browseDetailOrigin: { albums: null, artists: null },
    })
  })

  it('歌手浏览时点击「正在播放」滚动到当前歌曲所属歌手卡片', () => {
    usePlayerStore.setState({ currentSong: SONGS[0], isPlaying: true })
    render(<AlbumsView mode="artists" />)
    fireEvent.click(screen.getByRole('button', { name: '正在播放' }))
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
    const pulsing = document.querySelector('[data-entity-key].song-locate-pulse')
    expect(pulsing).not.toBeNull()
    expect(pulsing).toHaveTextContent('周杰伦')
    expect(pulsing).toHaveClass('song-locate-pulse-alt')
    fireEvent.click(screen.getByRole('button', { name: '正在播放' }))
    expect(pulsing).toHaveClass('song-locate-pulse')
    expect(pulsing).not.toHaveClass('song-locate-pulse-alt')
  })

  it('专辑视图点击「正在播放」滚动到当前歌曲所属专辑卡片', () => {
    usePlayerStore.setState({ currentSong: SONGS[1], isPlaying: true })
    render(<AlbumsView mode="albums" />)
    fireEvent.click(screen.getByRole('button', { name: '正在播放' }))
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
    const pulsing = document.querySelector('[data-entity-key].song-locate-pulse')
    expect(pulsing).not.toBeNull()
    expect(pulsing).toHaveTextContent('魔杰座')
  })
})

describe('AlbumsView 二级菜单', () => {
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
      artistCovers: {},
      isLoading: false,
      error: null,
    })
    usePlayerStore.setState({ currentSong: null, isPlaying: false })
    useEntityNavStore.setState({
      request: null,
      browseDetailOrigin: { albums: null, artists: null },
    })
  })

  it('歌手详情显示左侧封面二级菜单，点击可切换歌手并更新选中态', () => {
    render(<AlbumsView mode="artists" />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' }))

    const rail = screen.getByRole('navigation', { name: '歌手二级菜单' })
    const jay = screen.getByRole('button', { name: '切换到歌手 周杰伦' })
    const gem = screen.getByRole('button', { name: '切换到歌手 邓紫棋' })
    expect(rail).toContainElement(jay)
    expect(rail).toContainElement(gem)
    expect(jay).toHaveAttribute('aria-current', 'true')

    fireEvent.click(gem)
    expect(screen.getByRole('heading', { name: '邓紫棋' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '切换到歌手 邓紫棋' })).toHaveAttribute(
      'aria-current',
      'true'
    )
    expect(screen.getByRole('button', { name: '切换到歌手 周杰伦' })).not.toHaveAttribute(
      'aria-current'
    )
  })

  it('专辑详情显示左侧封面二级菜单，点击可切换专辑', () => {
    render(<AlbumsView mode="albums" />)
    fireEvent.click(screen.getByRole('button', { name: '查看专辑 叶惠美（周杰伦）' }))

    expect(screen.getByRole('navigation', { name: '专辑二级菜单' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '切换到专辑 叶惠美' })).toHaveAttribute(
      'aria-current',
      'true'
    )

    fireEvent.click(screen.getByRole('button', { name: '切换到专辑 魔杰座' }))
    expect(screen.getByRole('heading', { name: '魔杰座' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '切换到专辑 魔杰座' })).toHaveAttribute(
      'aria-current',
      'true'
    )
  })

  it('播放其他歌手的歌曲时二级菜单标记该歌手，点击「正在播放」会切换并框住歌曲', async () => {
    usePlayerStore.setState({ currentSong: SONGS[3], isPlaying: true })
    render(<AlbumsView mode="artists" />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' }))
    expect(screen.getByRole('heading', { name: '周杰伦' })).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '切换到歌手 邓紫棋' })).toHaveAttribute(
        'data-rail-playing',
        'true'
      )
    )

    fireEvent.click(screen.getByRole('button', { name: '正在播放' }))
    expect(screen.getByRole('heading', { name: '邓紫棋' })).toBeInTheDocument()
    await waitFor(() => expect(document.querySelector('.song-locate-pulse')).not.toBeNull())
    expect(screen.getByRole('button', { name: '切换到歌手 邓紫棋' })).toHaveAttribute(
      'aria-current',
      'true'
    )
  })

  it('收到带定位标记的跨视图专辑跳转后，打开详情并框住当前歌曲', async () => {
    usePlayerStore.setState({ currentSong: SONGS[0], isPlaying: true })
    useEntityNavStore
      .getState()
      .navigate({ type: 'album', key: albumKeyOfSong(SONGS[0]), locateCurrent: true })
    render(<AlbumsView mode="albums" />)

    expect(screen.getByRole('heading', { name: '叶惠美' })).toBeInTheDocument()
    await waitFor(() => expect(document.querySelector('.song-locate-pulse')).not.toBeNull())
    expect(useEntityNavStore.getState().request).toBeNull()
  })

  it('详情页搜索词可过滤二级菜单并定位到其他歌手', async () => {
    render(<AlbumsView mode="artists" />)
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' }))

    const search = screen.getByRole('textbox', { name: '在歌手内搜索歌曲' })
    fireEvent.change(search, { target: { value: '邓紫棋' } })

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '切换到歌手 周杰伦' })).not.toBeInTheDocument()
    })
    const gem = screen.getByRole('button', { name: '切换到歌手 邓紫棋' })
    expect(gem).toBeInTheDocument()
    fireEvent.click(gem)
    expect(screen.getByRole('heading', { name: '邓紫棋' })).toBeInTheDocument()
  })
})
