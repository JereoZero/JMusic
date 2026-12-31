import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '../../../test/utils'
import AuraMiniPopupView from '../AuraMiniPopupView'
import type { MiniPopupPayload } from '../../../utils/miniPopupProtocol'
import type { PlaylistSummary } from '../../../types'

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

vi.mock('../../../api', () => ({
  default: {
    getPlaylists: (...args: unknown[]) => tauriMocks.getPlaylists(...args),
  },
}))

vi.mock('../../../hooks/useSongCover', () => ({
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
  liked: false,
  canMinimize: false,
  canBackToMain: false,
  lyricsOpen: false,
  queueOpen: false,
  capabilities: { exitTarget: 'lyrics', showSettings: true },
  primaryColor: '#4c8dff',
  surfaceColor: '#17171b',
  surfaceRaised: '#1e1e23',
  hairlineColor: 'rgba(255, 255, 255, 0.08)',
  anchorX: 400,
  anchorY: 300,
  workArea: { x: 0, y: 0, width: 1920, height: 1080 },
}

async function renderAndOpen(payload: MiniPopupPayload = PAYLOAD) {
  const view = render(<AuraMiniPopupView />)
  await waitFor(() => {
    expect(tauriMocks.emitTo).toHaveBeenCalledWith('main', 'mini-popup-ready')
  })
  await act(async () => {
    tauriMocks.emitUpdate(payload)
    // 打开弹窗后会异步刷新歌单并串行执行窗口 fit，等这些 Promise 在 act 内落定
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  return view
}

describe('AuraMiniPopupView（Aura Windows mini 右键弹窗）', () => {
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
  })

  it('Aura 主菜单为两级结构，切换歌单 / 设置二级菜单贴边渲染并回传动作', async () => {
    await renderAndOpen()

    expect(await screen.findByRole('menu', { name: 'mini 播放器操作' })).toBeInTheDocument()
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      '显示小窗歌词',
      '显示播放列表',
      '切换歌单',
      '加入歌单',
      '设置',
    ])
    expect(screen.queryByText('最小化')).toBeNull()
    expect(screen.queryByText('返回主界面')).toBeNull()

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

    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: '我喜欢' }))
      // 动作发出后会隐藏弹窗并重置二级菜单，等这条跨 Promise 链在 act 内落定
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(tauriMocks.emitTo).toHaveBeenCalledWith('main', 'mini-popup-action', {
      type: 'switch-playlist',
      kind: 'liked',
    })
    expect(tauriMocks.win.hide).toHaveBeenCalled()
    expect(tauriMocks.win.show).toHaveBeenCalledTimes(1)
    expect(tauriMocks.win.setSize).toHaveBeenCalled()
    expect(tauriMocks.win.setPosition).toHaveBeenCalled()
  })

  it('Aura 设置二级仅选择文件夹，点击后回传 select-folder 动作', async () => {
    await renderAndOpen()
    fireEvent.click(await screen.findByRole('menuitem', { name: '设置' }))
    expect(await screen.findByRole('menu', { name: '设置' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '选择文件夹' })).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: '选择文件夹' }))
      // 动作发出后会隐藏弹窗并重置二级菜单，等这条跨 Promise 链在 act 内落定
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(tauriMocks.emitTo).toHaveBeenCalledWith('main', 'mini-popup-action', {
      type: 'select-folder',
    })
  })
})
