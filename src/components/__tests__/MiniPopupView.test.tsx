import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '../../test/utils'
import MiniPopupView from '../MiniPopupView'
import type { MiniPopupPayload } from '../../utils/miniPopupProtocol'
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
    hide: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
  }
  const listeners = new Map<string, (event: { payload: unknown }) => void>()
  return {
    win,
    listeners,
    emitTo: vi.fn().mockResolvedValue(undefined),
    listen: vi.fn(async (event: string, cb: (event: { payload: unknown }) => void) => {
      listeners.set(event, cb)
      return vi.fn()
    }),
    getPlaylists: vi.fn(),
    getLikedPaths: vi.fn(),
    emitUpdate: (payload: MiniPopupPayload) => {
      const handler = listeners.get('mini-popup-update')
      if (!handler) throw new Error('mini-popup-update listener not registered')
      handler({ payload })
    },
  }
})

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => tauriMocks.win,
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
  listen: tauriMocks.listen,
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
  variant: 'standard',
  liked: false,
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
  workArea: { x: 0, y: 0, width: 1920, height: 1080 },
}

async function renderAndOpen(payload: MiniPopupPayload = PAYLOAD) {
  const view = render(<MiniPopupView />)
  await waitFor(() => {
    expect(tauriMocks.emitTo).toHaveBeenCalledWith('main', 'mini-popup-ready')
  })
  act(() => {
    tauriMocks.emitUpdate(payload)
  })
  return view
}

describe('MiniPopupView（Windows mini 右键弹窗）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    tauriMocks.listeners.clear()
    tauriMocks.win.setSize.mockResolvedValue(undefined)
    tauriMocks.win.setPosition.mockResolvedValue(undefined)
    tauriMocks.win.show.mockResolvedValue(undefined)
    tauriMocks.win.setFocus.mockResolvedValue(undefined)
    tauriMocks.win.hide.mockResolvedValue(undefined)
    tauriMocks.win.close.mockResolvedValue(undefined)
    tauriMocks.emitTo.mockResolvedValue(undefined)
    tauriMocks.getPlaylists.mockResolvedValue(PLAYLISTS)
    tauriMocks.getLikedPaths.mockResolvedValue(['/music/1.mp3'])
  })

  it('预创建时常驻隐藏，只有收到右键更新事件后才显示', async () => {
    render(<MiniPopupView />)
    await waitFor(() => {
      expect(tauriMocks.emitTo).toHaveBeenCalledWith('main', 'mini-popup-ready')
    })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(tauriMocks.win.show).not.toHaveBeenCalled()

    act(() => {
      tauriMocks.emitUpdate(PAYLOAD)
    })
    expect(await screen.findByRole('menu', { name: 'mini 播放器操作' })).toBeInTheDocument()
    await waitFor(() => {
      expect(tauriMocks.win.show).toHaveBeenCalledTimes(1)
      expect(tauriMocks.win.setFocus).toHaveBeenCalledTimes(1)
    })
    expect(document.querySelector('.mini-popup-frame')).toBeInTheDocument()
    expect(document.querySelector('.mini-popup-panel')).toBeInTheDocument()
  })

  it('菜单使用主界面右键样式，返回主界面左侧是放大符号而不是左箭头', async () => {
    await renderAndOpen()
    expect(await screen.findByRole('menu', { name: 'mini 播放器操作' })).toBeInTheDocument()

    const items = screen.getAllByRole('menuitem')
    expect(items.map((el) => el.textContent)).toEqual([
      '显示歌词',
      '显示播放列表',
      '加入歌单…',
      '最小化',
      '返回主界面',
    ])
    expect(screen.getAllByRole('separator').length).toBeGreaterThan(0)

    const backItem = screen.getByRole('menuitem', { name: '返回主界面' })
    // 使用 Maximize2 的放大图标，而不是 ArrowLeft 的左箭头
    const iconClass = backItem.querySelector('svg')?.getAttribute('class') ?? ''
    expect(iconClass).toContain('lucide-maximize-2')
    expect(iconClass).not.toContain('lucide-arrow-left')

    await waitFor(() => {
      expect(tauriMocks.win.show).toHaveBeenCalled()
    })
  })

  it('加入歌单面板复用主界面样式，去掉列表固定高度滚动条并一次性渲染全部歌单', async () => {
    await renderAndOpen()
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
      // 操作用完只隐藏常驻窗口，不销毁，下一次右键可立即复用
      expect(tauriMocks.win.hide).toHaveBeenCalled()
      expect(tauriMocks.win.close).not.toHaveBeenCalled()
    })
  })

  it('新建歌单表单在面板内展开，不出现内部滚动区域', async () => {
    await renderAndOpen()
    fireEvent.click(await screen.findByRole('menuitem', { name: '加入歌单…' }))
    fireEvent.click(await screen.findByRole('button', { name: '新建歌单' }))

    const dialog = screen.getByRole('dialog', { name: '添加到歌单' })
    expect(dialog.textContent).toContain('新建歌单并把这 1 首加进去')
    expect(screen.getByRole('button', { name: '返回' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '新建并添加' })).toBeInTheDocument()
    expect(dialog.querySelector('.overflow-y-auto')).toBeNull()
  })

  it('二次右键复用同一窗口：尺寸未变时跳过 setSize，重新定位并再次显示', async () => {
    await renderAndOpen()
    await waitFor(() => {
      expect(tauriMocks.win.setSize).toHaveBeenCalledTimes(1)
      expect(tauriMocks.win.setPosition).toHaveBeenCalledTimes(1)
      expect(tauriMocks.win.show).toHaveBeenCalledTimes(1)
    })

    act(() => {
      tauriMocks.emitUpdate({ ...PAYLOAD, anchorX: 640, anchorY: 420 })
    })

    await waitFor(() => {
      expect(tauriMocks.win.setSize).toHaveBeenCalledTimes(1)
      expect(tauriMocks.win.setPosition).toHaveBeenCalledTimes(2)
      expect(tauriMocks.win.show).toHaveBeenCalledTimes(2)
    })
  })

  it('Aura compact 主菜单为两级结构，切换歌单 / 设置二级菜单贴边渲染并回传动作', async () => {
    const compactPayload: MiniPopupPayload = {
      ...PAYLOAD,
      variant: 'compact',
      versionLabel: 'Aura (Beta) 1.14.5 · Dev A018',
      canMinimize: false,
      canBackToMain: false,
    }
    await renderAndOpen(compactPayload)

    expect(await screen.findByRole('menu', { name: 'mini 播放器操作' })).toBeInTheDocument()
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      '显示小窗歌词',
      '显示播放列表',
      '切换歌单',
      '加入歌单',
      '设置',
    ])
    expect(screen.queryByText('Aura (Beta) 1.14.5 · Dev A018')).toBeNull()
    expect(screen.queryByText('最小化')).toBeNull()

    fireEvent.click(screen.getByRole('menuitem', { name: '切换歌单' }))
    const switchMenu = await screen.findByRole('menu', { name: '切换歌单' })
    expect(switchMenu).toBeInTheDocument()
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      '显示小窗歌词',
      '显示播放列表',
      '切换歌单',
      '加入歌单',
      '设置',
      '我喜欢',
      '本地',
      ...[...PLAYLISTS].map((playlist) => playlist.name),
    ])

    fireEvent.click(screen.getByRole('menuitem', { name: '我喜欢' }))
    await waitFor(() => {
      expect(tauriMocks.emitTo).toHaveBeenCalledWith('main', 'mini-popup-action', {
        type: 'switch-playlist',
        kind: 'liked',
      })
      expect(tauriMocks.win.hide).toHaveBeenCalled()
    })
    // 关闭子菜单 / 数据刷新引起的布局重算不得把隐藏窗口重新显示出来
    await act(async () => {
      await Promise.resolve()
    })
    expect(tauriMocks.win.show).toHaveBeenCalledTimes(1)
    expect(tauriMocks.win.setSize).toHaveBeenCalled()
    expect(tauriMocks.win.setPosition).toHaveBeenCalled()
  })

  it('Aura 设置二级仅选择文件夹，点击后回传 select-folder 动作', async () => {
    await renderAndOpen({
      ...PAYLOAD,
      variant: 'compact',
      canMinimize: false,
      canBackToMain: false,
    })
    fireEvent.click(await screen.findByRole('menuitem', { name: '设置' }))
    expect(await screen.findByRole('menu', { name: '设置' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '选择文件夹' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: '选择文件夹' }))
    await waitFor(() => {
      expect(tauriMocks.emitTo).toHaveBeenCalledWith('main', 'mini-popup-action', {
        type: 'select-folder',
      })
    })
  })
})
