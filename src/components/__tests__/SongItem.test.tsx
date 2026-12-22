import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import SongItem from '../SongItem'
import { useEntityNavStore } from '../../stores/entityNavStore'
import type { Song } from '../../types'

// 封面走 Tauri IPC，与行内跳转逻辑无关：桩掉避免异步噪音
vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
  prefetchCovers: vi.fn(),
}))

function makeSong(overrides: Partial<Song> = {}): Song {
  return {
    id: '1',
    title: '晴天',
    artist: '周杰伦',
    album: '叶惠美',
    duration: 269,
    path: '/music/1.mp3',
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

function renderItem(song: Song, onItemClick = vi.fn()) {
  const result = render(
    <SongItem
      song={song}
      index={0}
      isCurrent={false}
      isLiked={false}
      isHidden={false}
      columnConfig={{ showLike: false, showHide: false, showAddToPlaylist: false }}
      onToggleLike={vi.fn()}
      onToggleHidden={vi.fn()}
      onItemClick={onItemClick}
    />
  )
  return { ...result, onItemClick }
}

describe('SongItem 行内跳转', () => {
  beforeEach(() => {
    useEntityNavStore.setState({ request: null })
  })

  it('点击专辑名 → 请求跳到对应专辑', () => {
    renderItem(makeSong())

    fireEvent.click(screen.getByRole('button', { name: '查看专辑 叶惠美' }))

    expect(useEntityNavStore.getState().request).toEqual({
      type: 'album',
      key: '叶惠美\u0000周杰伦',
    })
  })

  it('点击歌手名 → 请求跳到对应歌手', () => {
    renderItem(makeSong())

    fireEvent.click(screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' }))

    expect(useEntityNavStore.getState().request).toEqual({
      type: 'artist',
      key: '周杰伦',
    })
  })

  it('合唱歌曲：每位歌手各自可点', () => {
    renderItem(makeSong({ artist: '周杰伦 feat. 温岚' }))

    fireEvent.click(screen.getByRole('button', { name: '查看歌手 温岚 的全部歌曲' }))

    expect(useEntityNavStore.getState().request).toEqual({
      type: 'artist',
      key: '温岚',
    })
  })

  it('斜杠分隔的合唱：每位歌手各自可点', () => {
    renderItem(makeSong({ artist: 'Taylor Swift/Bon Iver' }))

    expect(
      screen.getByRole('button', { name: '查看歌手 Taylor Swift 的全部歌曲' })
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 Bon Iver 的全部歌曲' }))

    expect(useEntityNavStore.getState().request).toEqual({
      type: 'artist',
      key: 'bon iver',
    })
  })

  it('点专辑名 / 歌手名不会触发播放', () => {
    const onItemClick = vi.fn()
    renderItem(makeSong(), onItemClick)

    fireEvent.click(screen.getByRole('button', { name: '查看专辑 叶惠美' }))
    fireEvent.click(screen.getByRole('button', { name: '查看歌手 周杰伦 的全部歌曲' }))

    expect(onItemClick).not.toHaveBeenCalled()
  })

  it('专辑名为空时不可点击', () => {
    renderItem(makeSong({ album: '' }))

    expect(screen.queryByRole('button', { name: /查看专辑/ })).toBeNull()
  })

  it('歌曲行不可拖动（界面歌曲拖动已取消）', () => {
    const { container } = renderItem(makeSong())
    const row = container.querySelector('[data-song-item]') as HTMLElement
    expect(row).toBeInTheDocument()
    expect(row).not.toHaveAttribute('draggable')
  })

  it('歌手为空时归一为「未知歌手」且仍可点', () => {
    renderItem(makeSong({ artist: '' }))

    fireEvent.click(screen.getByRole('button', { name: '查看歌手 未知歌手 的全部歌曲' }))

    expect(useEntityNavStore.getState().request).toEqual({
      type: 'artist',
      key: '未知歌手',
    })
  })
})
