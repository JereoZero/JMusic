import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '../../test/utils'
import MiniPopupView from '../MiniPopupView'
import { MINI_POPUP_STORAGE_KEY, type MiniPopupPayload } from '../../utils/miniPopupProtocol'
import type { PlaylistSummary } from '../../types'

// setup.ts 里的 ResizeObserver 是 vi.fn()，afterEach 的 restoreAllMocks 会清掉其实现；
// 弹窗依赖布局观察，这里固定一个可用的桩
class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver

const tauriMocks = vi.hoisted(() => {
  const win = {
    setSize: vi.fn().mockResolvedValue(undefined),
    setPosition: vi.fn().mockResolvedValue(undefined),
    show: vi.fn().mockResolvedValue(undefined),
    setFocus: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
  }
  return {
    win,
    emitTo: vi.fn().mockResolvedValue(undefined),
    getPlaylists: vi.fn(),
    getLikedPaths: vi.fn(),
  }
})

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => tauriMocks.win,
  currentMonitor: vi.fn().mockResolvedValue({
    scaleFactor: 1,
    workArea: { position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } },
  }),
  LogicalPosition: class {
    constructor(
      public x: number,
      public y: number
    ) {}
  },
  LogicalSize: class {
    constructor(
      public width: number,
      public height: number
    ) {}
  },
}))

vi.mock('@tauri-apps/api/event', () => ({
  emitTo: tauriMocks.emitTo,
}))

vi.mock('../../api', () => ({
  default: {
    getPlaylists: (...args: unknown[]) => tauriMocks.getPlaylists(...args),
    getLikedPaths: (...args: unknown[]) => tauriMocks.getLikedPaths(...args),
  },
}))

vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
}))

const SONG = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 200,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

const PLAYLISTS: PlaylistSummary[] = Array.from({ length: 12 }, (_, i) => ({
  id: `pl-${i}`,
  name: `歌单 ${i + 1}`,
  song_count: i + 1,
  cover_path: null,
}))

const PAYLOAD: MiniPopupPayload = {
  song: SONG,
  canMinimize: true,
  canBackToMain: true,
  lyricsOpen: false,
  queueOpen: false,
  primaryColor: '#4c8dff',
  surfaceColor: '#17171b',
  surfaceRaised: '#1e1e23',
  hairlineColor: 'rgba(255, 255, 255, 0.08)',
  anchorX: 400,
  anchorY: 300,
}

describe('MiniPopupView（Windows mini 右键弹窗）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    localStorage.setItem(MINI_POPUP_STORAGE_KEY, JSON.stringify(PAYLOAD))
    tauriMocks.win.setSize.mockResolvedValue(undefined)
    tauriMocks.win.setPosition.mockResolvedValue(undefined)
    tauriMocks.win.show.mockResolvedValue(undefined)
    tauriMocks.win.setFocus.mockResolvedValue(undefined)
    tauriMocks.win.close.mockResolvedValue(undefined)
    tauriMocks.emitTo.mockResolvedValue(undefined)
    tauriMocks.getPlaylists.mockResolvedValue(PLAYLISTS)
    tauriMocks.getLikedPaths.mockResolvedValue(['/music/1.mp3'])
  })

  it('菜单使用主界面右键样式，返回主界面左侧是放大符号而不是左箭头', async () => {
    render(<MiniPopupView />)
    expect(await screen.findByRole('menu', { name: 'mini 播放器操作' })).toBeInTheDocument()

    const items = screen.getAllByRole('menuitem')
    expect(items.map((el) => el.textContent)).toEqual([
      '显示歌词',
      '显示播放列表',
      '加入歌单…',
      '在资源管理器中显示',
      '最小化',
      '返回主界面',
    ])
    expect(screen.getAllByRole('separator').length).toBeGreaterThan(0)

    const backItem = screen.getByRole('menuitem', { name: '返回主界面' })
    // Maximize2 的两组直角折线（15 3 21 3 21 9 / 9 21 3 21 3 15），而不是 ArrowLeft 的箭头折线
    const iconHtml = backItem.querySelector('svg')?.innerHTML ?? ''
    expect(iconHtml).toContain('15 3 21 3 21 9')
    expect(iconHtml).not.toContain('12 19 5 12')

    await waitFor(() => {
      expect(tauriMocks.win.show).toHaveBeenCalled()
    })
  })

  it('加入歌单面板复用主界面样式，去掉列表固定高度滚动条并一次性渲染全部歌单', async () => {
    render(<MiniPopupView />)
    fireEvent.click(await screen.findByRole('menuitem', { name: '加入歌单…' }))

    const dialog = await screen.findByRole('dialog', { name: '添加到歌单' })
    expect(dialog.textContent).toContain('选择歌单 · 已选 1 首')
    expect(dialog.querySelector('.max-h-\\[340px\\]')).toBeNull()
    expect(dialog.querySelector('.overflow-y-auto')).toBeNull()

    // 12 个歌单全部渲染，不依赖内部滚动条
    for (const playlist of PLAYLISTS) {
      expect(await screen.findByText(playlist.name)).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: '新建歌单' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '关闭' })).toBeInTheDocument()

    fireEvent.click(screen.getByText('歌单 3'))
    await waitFor(() => {
      expect(tauriMocks.emitTo).toHaveBeenCalledWith(
        'main',
        'mini-popup-action',
        expect.objectContaining({
          type: 'add-to-playlist',
          path: SONG.path,
          playlistId: 'pl-2',
          playlistName: '歌单 3',
        })
      )
    })
  })

  it('新建歌单表单在面板内展开，不出现内部滚动区域', async () => {
    render(<MiniPopupView />)
    fireEvent.click(await screen.findByRole('menuitem', { name: '加入歌单…' }))
    fireEvent.click(await screen.findByRole('button', { name: '新建歌单' }))

    const dialog = screen.getByRole('dialog', { name: '添加到歌单' })
    expect(dialog.textContent).toContain('新建歌单并把这 1 首加进去')
    expect(screen.getByRole('button', { name: '返回' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '新建并添加' })).toBeInTheDocument()
    expect(dialog.querySelector('.overflow-y-auto')).toBeNull()
  })
})
