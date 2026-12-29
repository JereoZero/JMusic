import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '../../../test/utils'
import type { PlaylistSummary, Song } from '../../../types'
import type { MiniPopupPayload } from '../../../utils/miniPopupProtocol'
import { MiniPopupMenuPanel } from '../MiniPopupMenuPanel'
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

  it('Aura 菜单使用小窗歌词文案，只保留小窗歌词 / 播放列表 / 加入歌单 / 最小化，分隔线在最小化之前', () => {
    const onAction = vi.fn()
    const onOpenPlaylist = vi.fn()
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
        onOpenPlaylist={onOpenPlaylist}
      />
    )

    const items = screen.getAllByRole('menuitem').map((el) => el.textContent)
    expect(items).toEqual(['显示小窗歌词', '显示播放列表', '加入歌单…', '最小化'])
    expect(screen.getByText(AURA_VERSION_LABEL)).toBeInTheDocument()
    expect(screen.getAllByRole('separator')).toHaveLength(3)
    fireEvent.click(screen.getByRole('menuitem', { name: '显示小窗歌词' }))
    expect(onAction).toHaveBeenCalledWith({ type: 'toggle-lyrics' })
  })

  it('Aura 菜单打开小窗歌词时文案切为隐藏小窗歌词，Windows 无歌曲时仍保留最小化', () => {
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
      '最小化',
    ])
    expect(screen.getByText(AURA_VERSION_LABEL)).toBeInTheDocument()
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
