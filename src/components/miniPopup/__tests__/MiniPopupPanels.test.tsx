import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '../../../test/utils'
import type { PlaylistSummary, Song } from '../../../types'
import type { MiniPopupPayload } from '../../../utils/miniPopupProtocol'
import { MiniPopupMenuPanel } from '../MiniPopupMenuPanel'
import { MiniPopupAuraSubmenuPanel } from '../MiniPopupAuraSubmenuPanel'
import { MiniPopupPlaylistPanel } from '../MiniPopupPlaylistPanel'
import { AURA_VERSION_LABEL } from '../../../editions/aura/devVersion'

vi.mock('../../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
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

const PLAYLISTS: PlaylistSummary[] = [
  { id: 'pl-1', name: '歌单 1', song_count: 3, cover_path: null },
  { id: 'pl-2', name: '歌单 2', song_count: 1, cover_path: null },
]

const t = (zh: string) => zh

describe('MiniPopupMenuPanel', () => {
  it('按现状顺序渲染菜单项，分隔线存在，动作回调与进入歌单模式回调分别触发', () => {
    const onAction = vi.fn()
    const onOpenPlaylist = vi.fn()
    render(
      <MiniPopupMenuPanel
        payload={PAYLOAD}
        song={SONG}
        t={t}
        onAction={onAction}
        onOpenPlaylist={onOpenPlaylist}
      />
    )

    const menu = screen.getByRole('menu', { name: 'mini 播放器操作' })
    expect(menu).toBeInTheDocument()
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      '显示歌词',
      '显示播放列表',
      '加入歌单…',
      '最小化',
      '返回主界面',
    ])
    expect(screen.queryByText(AURA_VERSION_LABEL)).toBeNull()
    expect(screen.getAllByRole('separator').length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('menuitem', { name: '返回主界面' }))
    expect(onAction).toHaveBeenCalledWith({ type: 'back-to-main' })

    fireEvent.click(screen.getByRole('menuitem', { name: '加入歌单…' }))
    expect(onOpenPlaylist).toHaveBeenCalledTimes(1)
  })

  it('Aura 菜单为两级结构：小窗歌词 / 播放列表 → 切换歌单 / 加入歌单 → 设置，不再显示最小化与版本信息', () => {
    const onAction = vi.fn()
    const onSubmenuIntent = vi.fn()
    const onSubmenuDismiss = vi.fn()
    const auraPayload: MiniPopupPayload = {
      ...PAYLOAD,
      variant: 'compact',
      versionLabel: AURA_VERSION_LABEL,
      canMinimize: true,
      canBackToMain: false,
    }
    render(
      <MiniPopupMenuPanel
        payload={auraPayload}
        song={SONG}
        t={t}
        onAction={onAction}
        onOpenPlaylist={vi.fn()}
        onSubmenuIntent={onSubmenuIntent}
        onSubmenuDismiss={onSubmenuDismiss}
      />
    )

    const items = screen.getAllByRole('menuitem').map((el) => el.textContent)
    expect(items).toEqual(['显示小窗歌词', '显示播放列表', '切换歌单', '加入歌单', '设置'])
    expect(screen.queryByText(AURA_VERSION_LABEL)).toBeNull()
    expect(screen.queryByText('最小化')).toBeNull()
    expect(screen.getAllByRole('separator')).toHaveLength(2)
    fireEvent.click(screen.getByRole('menuitem', { name: '显示小窗歌词' }))
    expect(onAction).toHaveBeenCalledWith({ type: 'toggle-lyrics' })

    const switchRow = screen.getByRole('menuitem', { name: '切换歌单' })
    fireEvent.mouseEnter(switchRow)
    expect(onSubmenuIntent).toHaveBeenCalledWith('switch-playlist', switchRow)
    expect(switchRow).toHaveAttribute('aria-haspopup', 'menu')
    fireEvent.click(screen.getByRole('menuitem', { name: '加入歌单' }))
    expect(onSubmenuIntent).toHaveBeenCalledWith('add-to-playlist', expect.any(HTMLElement))
  })

  it('Aura 无歌曲时保留切换歌单与设置，隐藏加入歌单，仍无最小化与版本信息', () => {
    const auraPayload: MiniPopupPayload = {
      ...PAYLOAD,
      variant: 'compact',
      versionLabel: AURA_VERSION_LABEL,
      song: null,
      lyricsOpen: true,
      queueOpen: true,
      canMinimize: true,
      canBackToMain: false,
    }
    render(
      <MiniPopupMenuPanel
        payload={auraPayload}
        song={null}
        t={t}
        onAction={vi.fn()}
        onOpenPlaylist={vi.fn()}
      />
    )

    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      '隐藏小窗歌词',
      '隐藏播放列表',
      '切换歌单',
      '设置',
    ])
    expect(screen.queryByText(AURA_VERSION_LABEL)).toBeNull()
  })
})

describe('MiniPopupAuraSubmenuPanel', () => {
  const baseProps = {
    payload: { ...PAYLOAD, variant: 'compact' as const, canMinimize: false, canBackToMain: false },
    song: SONG,
    playlists: PLAYLISTS,
    loading: false,
    loadError: false,
    t,
    onAction: vi.fn(),
  }

  it('切换歌单二级：我喜欢 / 本地 / 分割线 / 自建歌单，点击发送对应切换动作', () => {
    const onAction = vi.fn()
    render(<MiniPopupAuraSubmenuPanel {...baseProps} kind="switch-playlist" onAction={onAction} />)

    const menu = screen.getByRole('menu', { name: '切换歌单' })
    expect(menu).toBeInTheDocument()
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      '我喜欢',
      '本地',
      '歌单 1',
      '歌单 2',
    ])
    fireEvent.click(screen.getByRole('menuitem', { name: '我喜欢' }))
    expect(onAction).toHaveBeenCalledWith({ type: 'switch-playlist', kind: 'liked' })
    fireEvent.click(screen.getByRole('menuitem', { name: '本地' }))
    expect(onAction).toHaveBeenCalledWith({ type: 'switch-playlist', kind: 'local' })
    fireEvent.click(screen.getByRole('menuitem', { name: '歌单 2' }))
    expect(onAction).toHaveBeenCalledWith({
      type: 'switch-playlist',
      kind: 'playlist',
      playlistId: 'pl-2',
      playlistName: '歌单 2',
    })
  })

  it('切换歌单二级：没有自建歌单时在分割线后显示禁用提示', () => {
    render(<MiniPopupAuraSubmenuPanel {...baseProps} kind="switch-playlist" playlists={[]} />)
    const empty = screen.getByRole('menuitem', { name: '还没有歌单' })
    expect(empty).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getAllByRole('separator')).toHaveLength(1)
  })

  it('加入歌单二级：我喜欢可添加，已收藏时勾选禁用；歌单与新建歌单动作带歌曲路径', () => {
    const onAction = vi.fn()
    const { rerender } = render(
      <MiniPopupAuraSubmenuPanel {...baseProps} kind="add-to-playlist" onAction={onAction} />
    )

    expect(screen.getByRole('menu', { name: '加入歌单' })).toBeInTheDocument()
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      '我喜欢',
      '歌单 1',
      '歌单 2',
      '新建歌单…',
    ])
    fireEvent.click(screen.getByRole('menuitem', { name: '我喜欢' }))
    expect(onAction).toHaveBeenCalledWith({ type: 'add-liked', path: SONG.path })
    fireEvent.click(screen.getByRole('menuitem', { name: '歌单 1' }))
    expect(onAction).toHaveBeenCalledWith({
      type: 'add-to-playlist',
      path: SONG.path,
      playlistId: 'pl-1',
      playlistName: '歌单 1',
    })
    fireEvent.click(screen.getByRole('menuitem', { name: '新建歌单…' }))
    expect(onAction).toHaveBeenCalledWith({ type: 'new-playlist', path: SONG.path })

    rerender(
      <MiniPopupAuraSubmenuPanel
        {...baseProps}
        payload={{ ...baseProps.payload, liked: true }}
        kind="add-to-playlist"
        onAction={onAction}
      />
    )
    expect(screen.getByRole('menuitem', { name: '我喜欢' })).toBeDisabled()
  })

  it('设置二级只有选择文件夹一项', () => {
    const onAction = vi.fn()
    render(<MiniPopupAuraSubmenuPanel {...baseProps} kind="settings" onAction={onAction} />)
    expect(screen.getByRole('menu', { name: '设置' })).toBeInTheDocument()
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['选择文件夹'])
    fireEvent.click(screen.getByRole('menuitem', { name: '选择文件夹' }))
    expect(onAction).toHaveBeenCalledWith({ type: 'select-folder' })
  })
})

describe('MiniPopupPlaylistPanel', () => {
  const baseProps = {
    payload: PAYLOAD,
    song: SONG,
    playlists: PLAYLISTS,
    likedCount: 5,
    loading: false,
    loadError: false,
    creating: false,
    newName: '',
    busy: false,
    t,
    onClose: vi.fn(),
    onSubmitCreate: vi.fn(),
    onNewNameChange: vi.fn(),
    onBackToCreateList: vi.fn(),
    onEnterCreate: vi.fn(),
    onAddLiked: vi.fn(),
    onAddToPlaylist: vi.fn(),
  }

  it('列表态渲染我喜欢、歌单行与底部新建/取消按钮，点击歌单触发回调', () => {
    render(<MiniPopupPlaylistPanel {...baseProps} />)

    const dialog = screen.getByRole('dialog', { name: '添加到歌单' })
    expect(dialog.textContent).toContain('选择歌单 · 已选 1 首')
    expect(screen.getByText('我喜欢')).toBeInTheDocument()
    for (const playlist of PLAYLISTS) {
      expect(screen.getByText(playlist.name)).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: '新建歌单' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument()

    fireEvent.click(screen.getByText('歌单 2'))
    expect(baseProps.onAddToPlaylist).toHaveBeenCalledWith(PLAYLISTS[1])
  })

  it('创建表单态渲染输入框与返回/新建并添加按钮，提交触发回调', () => {
    render(<MiniPopupPlaylistPanel {...baseProps} creating={true} newName="我的歌单" />)

    const dialog = screen.getByRole('dialog', { name: '添加到歌单' })
    expect(dialog.textContent).toContain('新建歌单并把这 1 首加进去')
    expect(screen.getByRole('button', { name: '返回' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '新建并添加' })).toBeInTheDocument()

    fireEvent.submit(screen.getByRole('textbox', { name: '歌单名称' }).closest('form')!)
    expect(baseProps.onSubmitCreate).toHaveBeenCalledTimes(1)
  })

  it('Aura 歌单面板把「我喜欢」作为第一歌单，已收藏时显示勾选并禁用', () => {
    const { rerender } = render(<MiniPopupPlaylistPanel {...baseProps} />)
    expect(screen.getByRole('button', { name: /我喜欢/ })).toBeEnabled()

    rerender(
      <MiniPopupPlaylistPanel
        {...baseProps}
        payload={{ ...PAYLOAD, variant: 'compact', liked: true }}
      />
    )
    const likedRow = screen.getByRole('button', { name: '我喜欢 · 已收藏' })
    expect(likedRow).toBeDisabled()
  })
})
