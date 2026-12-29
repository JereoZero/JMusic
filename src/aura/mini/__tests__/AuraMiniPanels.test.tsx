import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '../../../test/utils'
import type { PlaylistSummary, Song } from '../../../types'
import type { AuraMiniPopupPayload } from '../popupProtocol'
import { AuraMiniMenuPanel } from '../AuraMiniMenuPanel'
import { AuraMiniSubmenuPanel } from '../AuraMiniSubmenuPanel'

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

const PAYLOAD: AuraMiniPopupPayload = {
  song: SONG,
  liked: false,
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

describe('AuraMiniMenuPanel', () => {
  it('两级结构：小窗歌词 / 播放列表 → 切换歌单 / 加入歌单 → 设置，无最小化与版本信息', () => {
    const onAction = vi.fn()
    const onSubmenuIntent = vi.fn()
    const onSubmenuDismiss = vi.fn()
    render(
      <AuraMiniMenuPanel
        payload={PAYLOAD}
        song={SONG}
        t={t}
        onAction={onAction}
        activeSubmenu={null}
        onSubmenuIntent={onSubmenuIntent}
        onSubmenuDismiss={onSubmenuDismiss}
      />
    )

    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      '显示小窗歌词',
      '显示播放列表',
      '切换歌单',
      '加入歌单',
      '设置',
    ])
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

  it('无歌曲时保留切换歌单与设置，隐藏加入歌单，仍无最小化', () => {
    render(
      <AuraMiniMenuPanel
        payload={{ ...PAYLOAD, song: null, lyricsOpen: true, queueOpen: true }}
        song={null}
        t={t}
        onAction={vi.fn()}
        activeSubmenu={null}
        onSubmenuIntent={vi.fn()}
        onSubmenuDismiss={vi.fn()}
      />
    )

    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      '隐藏小窗歌词',
      '隐藏播放列表',
      '切换歌单',
      '设置',
    ])
  })
})

describe('AuraMiniSubmenuPanel', () => {
  const baseProps = {
    payload: PAYLOAD,
    song: SONG,
    playlists: PLAYLISTS,
    loading: false,
    loadError: false,
    t,
    onAction: vi.fn(),
  }

  it('切换歌单二级：我喜欢 / 本地 / 分割线 / 自建歌单，点击发送对应切换动作', () => {
    const onAction = vi.fn()
    render(<AuraMiniSubmenuPanel {...baseProps} kind="switch-playlist" onAction={onAction} />)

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
    render(<AuraMiniSubmenuPanel {...baseProps} kind="switch-playlist" playlists={[]} />)
    const empty = screen.getByRole('menuitem', { name: '还没有歌单' })
    expect(empty).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getAllByRole('separator')).toHaveLength(1)
  })

  it('加入歌单二级：我喜欢可添加，已收藏时勾选禁用；歌单与新建歌单动作带歌曲路径', () => {
    const onAction = vi.fn()
    const { rerender } = render(
      <AuraMiniSubmenuPanel {...baseProps} kind="add-to-playlist" onAction={onAction} />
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
      <AuraMiniSubmenuPanel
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
    render(<AuraMiniSubmenuPanel {...baseProps} kind="settings" onAction={onAction} />)
    expect(screen.getByRole('menu', { name: '设置' })).toBeInTheDocument()
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['选择文件夹'])
    fireEvent.click(screen.getByRole('menuitem', { name: '选择文件夹' }))
    expect(onAction).toHaveBeenCalledWith({ type: 'select-folder' })
  })
})
