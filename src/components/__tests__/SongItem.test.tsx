import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import SongItem from '../SongItem'
import { useEntityNavStore } from '../../stores/entityNavStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { DEFAULT_SUPPORTED_EXTENSIONS } from '../../utils/audioFormats'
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
    useLibraryStore.setState({ supportedFormats: DEFAULT_SUPPORTED_EXTENSIONS })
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

  it('「正在播放」定位目标行使用主色底呼吸高亮，不再叠加常驻描边外框', () => {
    const { container } = render(
      <SongItem
        song={makeSong()}
        index={0}
        isCurrent
        isLiked={false}
        isHidden={false}
        isLocateTarget
        columnConfig={{ showLike: false, showHide: false, showAddToPlaylist: false }}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
        onItemClick={vi.fn()}
      />
    )
    const row = container.querySelector('[data-song-item]') as HTMLElement
    expect(row).toHaveClass('song-locate-pulse')
    expect(row.className).not.toContain('ring-1 ring-inset ring-white/15')
  })
})

describe('SongItem 格式支持状态', () => {
  beforeEach(() => {
    useEntityNavStore.setState({ request: null })
    useLibraryStore.setState({ supportedFormats: DEFAULT_SUPPORTED_EXTENSIONS })
  })

  it('不支持的格式在歌名后显示「（格式不支持）」且不可点击播放', () => {
    const onItemClick = vi.fn()
    const { container } = renderItem(
      makeSong({ title: '老歌', path: '/music/old.wma' }),
      onItemClick
    )

    expect(screen.getByText('（格式不支持）')).toBeInTheDocument()
    expect(screen.queryByText('不支持')).toBeNull()
    const row = container.querySelector('[data-song-item]') as HTMLElement
    fireEvent.click(row)
    expect(onItemClick).not.toHaveBeenCalled()
  })

  it('Pro 能力同步后 WMA/APE/TAK/MPC/WV/TTA 视为可播放，不再追加「（格式不支持）」', () => {
    useLibraryStore.setState({
      supportedFormats: new Set([
        ...DEFAULT_SUPPORTED_EXTENSIONS,
        'wma',
        'ape',
        'tak',
        'mpc',
        'wv',
        'tta',
      ]),
    })
    const onItemClick = vi.fn()
    const { container } = renderItem(
      makeSong({ title: '无损', path: '/music/track.mpc' }),
      onItemClick
    )

    expect(screen.queryByText('（格式不支持）')).toBeNull()
    fireEvent.click(container.querySelector('[data-song-item]') as HTMLElement)
    expect(onItemClick).toHaveBeenCalledTimes(1)
  })

  it('OGA 属于默认支持格式，不显示「（格式不支持）」', () => {
    renderItem(makeSong({ title: 'Ogg Audio', path: '/music/tone.oga' }))

    expect(screen.queryByText('（格式不支持）')).toBeNull()
  })

  it('加密占位记录即使扩展名在可播集合内也标注「（格式不支持）」', () => {
    const onItemClick = vi.fn()
    const { container } = renderItem(
      makeSong({
        title: '加密歌曲 [QQ音乐加密格式]',
        artist: '无法播放',
        album: '不支持的格式',
        path: '/music/encrypted.qmc0',
      }),
      onItemClick
    )

    expect(screen.getByText('（格式不支持）')).toBeInTheDocument()
    fireEvent.click(container.querySelector('[data-song-item]') as HTMLElement)
    expect(onItemClick).not.toHaveBeenCalled()
  })
})
