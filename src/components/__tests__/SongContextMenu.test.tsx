import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import SongList from '../SongList'
import SongContextMenu from '../SongContextMenu'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import { useSongMenuStore } from '../../stores/songMenuStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { useCoverStore } from '../../stores/coverStore'
import type { Song } from '../../types'

// 封面请求走 Tauri IPC，与菜单逻辑无关：桩掉以隔离异步噪音
vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
  prefetchCovers: vi.fn(),
}))

const SONGS: Song[] = Array.from({ length: 5 }, (_, i) => ({
  id: `id-${i}`,
  title: `歌曲 ${i}`,
  artist: '歌手',
  album: '专辑',
  duration: 180,
  path: `/music/song-${i}.mp3`,
  created_at: '2026-01-01T00:00:00Z',
}))

function renderList() {
  // jsdom 不做布局，offsetHeight 恒为 0；虚拟列表需要非零视口才渲染行
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(900)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)

  return render(
    <>
      <SongList
        songs={SONGS}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onPlay={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
      />
      <SongContextMenu />
    </>
  )
}

function rowOf(title: string): HTMLElement {
  const row = screen.getByText(title).closest('.song-item')
  if (!row) throw new Error(`未找到「${title}」所在行`)
  return row as HTMLElement
}

describe('歌曲加入歌单入口', () => {
  beforeEach(() => {
    // setup.ts 的 ResizeObserver 是 vi.fn 实现，会被 afterEach 的 restoreAllMocks 清掉；
    // 虚拟列表需要稳定的类实现
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    useSongMenuStore.setState({ menu: null })
    usePlaylistDialogStore.setState({ dialog: null })
    useCoverStore.setState({
      path: null,
      cover: null,
      colors: { lyrics: null, playerBar: null, main: null, sidebar: null, accent: null },
      colorsPath: null,
      isLoading: false,
    })
  })

  it('行内按钮：只把这一首加入歌单', () => {
    renderList()

    fireEvent.click(screen.getByRole('button', { name: '把「歌曲 1」加入歌单' }))

    expect(usePlaylistDialogStore.getState().dialog).toMatchObject({
      kind: 'add',
      paths: ['/music/song-1.mp3'],
    })
    // 行内按钮必须带上锚点，浮层才能贴着按钮弹出
    expect(usePlaylistDialogStore.getState().dialog).toHaveProperty('anchor')
  })

  it('右键单行：菜单里的「加入歌单」作用于被右键的那一首', () => {
    renderList()

    fireEvent.contextMenu(rowOf('歌曲 2'), { clientX: 120, clientY: 140 })
    expect(screen.getByRole('menu', { name: '歌曲操作' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('menuitem', { name: '加入歌单…' }))

    expect(usePlaylistDialogStore.getState().dialog).toMatchObject({
      kind: 'add',
      paths: ['/music/song-2.mp3'],
    })
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('多选后右键：菜单操作作用于整个选区', () => {
    renderList()

    fireEvent.click(rowOf('歌曲 0'), { metaKey: true })
    fireEvent.click(rowOf('歌曲 3'), { metaKey: true })
    fireEvent.contextMenu(rowOf('歌曲 3'), { clientX: 100, clientY: 100 })

    const item = screen.getByRole('menuitem', { name: '加入歌单…（2 首）' })
    fireEvent.click(item)

    expect(usePlaylistDialogStore.getState().dialog).toMatchObject({
      kind: 'add',
      paths: ['/music/song-0.mp3', '/music/song-3.mp3'],
    })
  })

  it('多选右键同时提供 喜欢/取消喜欢、隐藏/恢复 等完整操作', () => {
    const batchLike = vi.fn().mockResolvedValue(undefined)
    const batchHide = vi.fn().mockResolvedValue(undefined)
    const prevLike = useLibraryStore.getState().batchToggleLike
    const prevHide = useLibraryStore.getState().batchToggleHidden
    useLibraryStore.setState({ batchToggleLike: batchLike, batchToggleHidden: batchHide })
    renderList()

    fireEvent.click(rowOf('歌曲 0'), { metaKey: true })
    fireEvent.click(rowOf('歌曲 1'), { metaKey: true })
    fireEvent.contextMenu(rowOf('歌曲 0'), { clientX: 100, clientY: 100 })

    expect(screen.getByRole('menuitem', { name: '喜欢（2 首）' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '取消喜欢（2 首）' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '隐藏（2 首）' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '恢复（2 首）' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('menuitem', { name: '取消喜欢（2 首）' }))
    expect(batchLike).toHaveBeenCalledWith(['/music/song-0.mp3', '/music/song-1.mp3'], false)
    useLibraryStore.setState({ batchToggleLike: prevLike, batchToggleHidden: prevHide })
  })

  it('菜单表面变量与底边栏同源（跟随当前专辑色）', () => {
    useCoverStore.setState({
      path: '/music/song-0.mp3',
      colorsPath: '/music/song-0.mp3',
      colors: {
        lyrics: null,
        playerBar: '#231712',
        main: '#2d1d17',
        sidebar: '#281914',
        accent: null,
      },
    })
    renderList()

    fireEvent.contextMenu(rowOf('歌曲 1'), { clientX: 80, clientY: 90 })
    const menu = screen.getByRole('menu', { name: '歌曲操作' })
    expect(menu.style.getPropertyValue('--surface-2')).toBe('#231712')
    expect(menu.style.getPropertyValue('--surface-3')).not.toBe('')
  })

  it('Esc 关闭菜单且不误触发播放', () => {
    const onPlay = vi.fn()
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    render(
      <>
        <SongList
          songs={SONGS}
          currentSongPath={null}
          likedPaths={new Set()}
          hiddenPaths={new Set()}
          onPlay={onPlay}
          onToggleLike={vi.fn()}
          onToggleHidden={vi.fn()}
        />
        <SongContextMenu />
      </>
    )

    fireEvent.contextMenu(rowOf('歌曲 0'), { clientX: 10, clientY: 10 })
    expect(screen.getByRole('menu')).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })

    expect(screen.queryByRole('menu')).toBeNull()
    expect(onPlay).not.toHaveBeenCalled()
    expect(usePlaylistDialogStore.getState().dialog).toBeNull()
  })

  it('右键菜单不再包含复制歌名-歌手与复制文件路径', () => {
    renderList()
    fireEvent.contextMenu(rowOf('歌曲 1'), { clientX: 80, clientY: 90 })
    expect(screen.getByRole('menu', { name: '歌曲操作' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /复制歌名/ })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: /复制文件路径/ })).toBeNull()
  })
})
