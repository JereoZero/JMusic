import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '../../test/utils'
import GlobalCommandPalette from '../GlobalCommandPalette'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlaylistStore } from '../../stores/playlistStore'
import { usePlayerStore } from '../../stores/playerStore'
import { useEntityNavStore } from '../../stores/entityNavStore'
import { hasBlockingOverlay } from '../../stores/overlayStore'
import type { Song } from '../../types'

// 拼音词典异步加载完成会触发外部 store 更新；本文件用例不验证拼音引擎加载时序，
// 避免词典 Promise 在用例结束后落地造成 act 警告。
vi.mock('../../utils/pinyinMatch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/pinyinMatch')>()
  return { ...actual, loadPinyinEngine: vi.fn().mockResolvedValue(undefined) }
})

const SONGS: Song[] = [
  {
    id: '1',
    title: '七里香',
    artist: '周杰伦',
    album: '七里香',
    duration: 299,
    path: '/music/qilixiang.mp3',
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: '2',
    title: '隐藏歌曲',
    artist: '周杰伦',
    album: '七里香',
    duration: 200,
    path: '/music/hidden.mp3',
    created_at: '2026-01-01T00:00:00Z',
  },
]

describe('GlobalCommandPalette', () => {
  beforeEach(() => {
    useLibraryStore.setState({ songs: SONGS, hiddenPaths: new Set(['/music/hidden.mp3']) })
    usePlaylistStore.setState({
      playlists: [{ id: 'p1', name: '通勤歌单', song_count: 3, cover_path: null }],
      hasLoaded: true,
      fetchPlaylists: vi.fn().mockResolvedValue(undefined),
    })
    useEntityNavStore.setState({ request: null })
    window.localStorage.clear()
  })

  it('搜索歌曲并回车播放，队列排除隐藏歌曲', () => {
    const playSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue()
    const onClose = vi.fn()
    render(<GlobalCommandPalette open onClose={onClose} />)
    const input = screen.getByRole('textbox', { name: '全局搜索' })
    fireEvent.change(input, { target: { value: '七里香' } })
    expect(screen.getAllByText('七里香').length).toBeGreaterThan(0)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(playSpy).toHaveBeenCalledWith(SONGS[0], [SONGS[0]], 'local')
    expect(onClose).toHaveBeenCalled()
    expect(window.localStorage.getItem('jlocal:recent-searches')).toBeNull()
  })

  it('隐藏歌曲不出现在结果中', () => {
    render(<GlobalCommandPalette open onClose={vi.fn()} />)
    fireEvent.change(screen.getByRole('textbox', { name: '全局搜索' }), {
      target: { value: '隐藏歌曲' },
    })
    expect(screen.getByText('未找到匹配结果')).toBeInTheDocument()
  })

  it('选择歌单触发跨视图跳转请求', () => {
    const onClose = vi.fn()
    render(<GlobalCommandPalette open onClose={onClose} />)
    fireEvent.change(screen.getByRole('textbox', { name: '全局搜索' }), {
      target: { value: '通勤' },
    })
    fireEvent.click(screen.getByRole('option', { name: /通勤歌单/ }))
    expect(useEntityNavStore.getState().request).toEqual({ type: 'playlist', id: 'p1' })
    expect(onClose).toHaveBeenCalled()
  })

  it('IME 组合输入期间 Enter/方向键不执行结果或关闭面板', () => {
    const playSpy = vi.spyOn(usePlayerStore.getState(), 'playSong').mockResolvedValue()
    const onClose = vi.fn()
    render(<GlobalCommandPalette open onClose={onClose} />)
    const input = screen.getByRole('textbox', { name: '全局搜索' })
    fireEvent.change(input, { target: { value: '七里香' } })

    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })
    fireEvent.keyDown(input, { key: 'ArrowDown', isComposing: true })
    expect(playSpy).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.keyDown(input, { key: 'Enter' })
    expect(playSpy).toHaveBeenCalledWith(SONGS[0], [SONGS[0]], 'local')
    expect(onClose).toHaveBeenCalled()
  })

  it('空输入不展示搜索历史，搜索后也不落盘', () => {
    window.localStorage.setItem('jlocal:recent-searches', JSON.stringify(['梁博']))
    render(<GlobalCommandPalette open onClose={vi.fn()} />)
    expect(screen.queryByText('最近搜索')).not.toBeInTheDocument()
    expect(screen.getByText('全局搜索')).toBeInTheDocument()
    const input = screen.getByRole('textbox', { name: '全局搜索' })
    fireEvent.change(input, { target: { value: '通勤' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(window.localStorage.getItem('jlocal:recent-searches')).toBe(JSON.stringify(['梁博']))
  })

  it('关闭时先标记 closing 淡出再卸载，遮罩与面板使用统一入场类', async () => {
    const { rerender } = render(<GlobalCommandPalette open onClose={vi.fn()} />)
    const dialog = screen.getByRole('dialog', { name: '全局搜索' })
    expect(dialog).toHaveClass('overlay-dialog-in')
    expect(dialog.parentElement).toHaveClass('overlay-dialog-scrim-in')
    expect(dialog.parentElement).toHaveAttribute('data-state', 'open')

    rerender(<GlobalCommandPalette open={false} onClose={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: '全局搜索' })).toHaveClass('overlay-dialog-in')
    expect(screen.getByRole('dialog', { name: '全局搜索' }).parentElement).toHaveAttribute(
      'data-state',
      'closing'
    )
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '全局搜索' })).toBeNull()
    })
  })
})

describe('GlobalCommandPalette 焦点约束与热键阻塞（S1-04 / S1-05）', () => {
  beforeEach(() => {
    useLibraryStore.setState({ songs: [], hiddenPaths: new Set() })
    usePlaylistStore.setState({
      playlists: [],
      hasLoaded: true,
      fetchPlaylists: vi.fn().mockResolvedValue(undefined),
    })
    useEntityNavStore.setState({ request: null })
  })

  it('打开后聚焦搜索框、Tab 在内部循环、外部焦点拉回，关闭后恢复到触发元素并注销阻塞', async () => {
    const trigger = document.createElement('button')
    trigger.textContent = '触发命令面板'
    document.body.appendChild(trigger)
    trigger.focus()

    const { rerender, unmount } = render(<GlobalCommandPalette open onClose={vi.fn()} />)
    const input = screen.getByRole('textbox', { name: '全局搜索' })
    await waitFor(() => expect(input).toHaveFocus())
    expect(hasBlockingOverlay()).toBe(true)

    // 输入内容后出现「清空」按钮，作为最后一个可聚焦元素验证 Tab 首尾循环
    fireEvent.change(input, { target: { value: '七里香' } })
    const clearButton = screen.getByRole('button', { name: '清空全局搜索' })
    clearButton.focus()
    fireEvent.keyDown(window, { key: 'Tab', code: 'Tab' })
    expect(input).toHaveFocus()

    input.focus()
    fireEvent.keyDown(window, { key: 'Tab', code: 'Tab', shiftKey: true })
    expect(clearButton).toHaveFocus()

    const outside = document.createElement('button')
    document.body.appendChild(outside)
    outside.focus()
    expect(input).toHaveFocus()
    outside.remove()

    rerender(<GlobalCommandPalette open={false} onClose={vi.fn()} />)
    await waitFor(() => expect(trigger).toHaveFocus())
    expect(hasBlockingOverlay()).toBe(false)

    unmount()
    trigger.remove()
  })
})

describe('GlobalCommandPalette 歌单加载门控（S1-15）', () => {
  const fetchPlaylists = vi.fn()

  beforeEach(() => {
    fetchPlaylists.mockReset()
    fetchPlaylists.mockResolvedValue(undefined)
    useLibraryStore.setState({ songs: SONGS, hiddenPaths: new Set() })
    usePlaylistStore.setState({
      playlists: [{ id: 'p1', name: '通勤歌单', song_count: 3, cover_path: null }],
      hasLoaded: false,
      fetchPlaylists,
    })
    useEntityNavStore.setState({ request: null })
  })

  it('hasLoaded 为 true 时打开、关闭再打开都不调用 fetchPlaylists', () => {
    usePlaylistStore.setState({ hasLoaded: true })
    const { rerender } = render(<GlobalCommandPalette open onClose={vi.fn()} />)
    expect(fetchPlaylists).not.toHaveBeenCalled()
    rerender(<GlobalCommandPalette open={false} onClose={vi.fn()} />)
    rerender(<GlobalCommandPalette open onClose={vi.fn()} />)
    expect(fetchPlaylists).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox', { name: '全局搜索' })).toBeInTheDocument()
  })

  it('首次打开未加载会拉取；失败保持未加载时重开重试；成功后重开不再请求', async () => {
    const { rerender } = render(<GlobalCommandPalette open onClose={vi.fn()} />)
    expect(fetchPlaylists).toHaveBeenCalledTimes(1)
    expect(usePlaylistStore.getState().hasLoaded).toBe(false)
    rerender(<GlobalCommandPalette open={false} onClose={vi.fn()} />)

    fetchPlaylists.mockImplementationOnce(() => {
      usePlaylistStore.setState({ hasLoaded: true })
      return Promise.resolve()
    })
    rerender(<GlobalCommandPalette open onClose={vi.fn()} />)
    expect(fetchPlaylists).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(usePlaylistStore.getState().hasLoaded).toBe(true))
    rerender(<GlobalCommandPalette open={false} onClose={vi.fn()} />)
    rerender(<GlobalCommandPalette open onClose={vi.fn()} />)
    expect(fetchPlaylists).toHaveBeenCalledTimes(2)
  })

  it('缓存清理（hasLoaded 置回 false）后当前面板自动重新拉取歌单', async () => {
    usePlaylistStore.setState({ hasLoaded: true })
    render(<GlobalCommandPalette open onClose={vi.fn()} />)
    expect(fetchPlaylists).not.toHaveBeenCalled()

    act(() => {
      usePlaylistStore.setState({ hasLoaded: false })
    })
    expect(fetchPlaylists).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(screen.getByText('歌单加载失败，搜索结果可能缺少歌单')).toBeInTheDocument()
    })
  })

  it('首次加载歌单失败显示提示和重试，重试成功后消失（S1-16）', async () => {
    fetchPlaylists.mockImplementationOnce(() => Promise.resolve())
    render(<GlobalCommandPalette open onClose={vi.fn()} />)
    expect(await screen.findByText('歌单加载失败，搜索结果可能缺少歌单')).toBeInTheDocument()
    expect(fetchPlaylists).toHaveBeenCalledTimes(1)

    fetchPlaylists.mockImplementationOnce(() => {
      usePlaylistStore.setState({ hasLoaded: true })
      return Promise.resolve()
    })
    fireEvent.click(screen.getByRole('button', { name: '重试加载歌单' }))
    await waitFor(() => expect(fetchPlaylists).toHaveBeenCalledTimes(2))
    await waitFor(() =>
      expect(screen.queryByText('歌单加载失败，搜索结果可能缺少歌单')).not.toBeInTheDocument()
    )
  })
})
