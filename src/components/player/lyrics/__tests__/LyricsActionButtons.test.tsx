import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '../../../../test/utils'
import LyricsActionButtons from '../LyricsActionButtons'

vi.mock('../../../../utils/songActions', () => ({
  toggleSongLike: vi.fn(),
  toggleSongHidden: vi.fn(),
  openAddSongsDialog: vi.fn(),
}))

import { toggleSongLike, toggleSongHidden, openAddSongsDialog } from '../../../../utils/songActions'

describe('LyricsActionButtons', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('渲染喜欢 / 隐藏 / 加入歌单三个按钮', () => {
    render(
      <LyricsActionButtons songPath="/song.mp3" isLiked={false} isHidden={false} accent="#57c7ff" />
    )
    expect(screen.getByRole('button', { name: '添加到喜欢' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '隐藏歌曲' })).toBeInTheDocument()
    const addBtn = screen.getByRole('button', { name: '把当前歌曲加入歌单' })
    expect(addBtn).toBeInTheDocument()
    // ListPlus 横线在左、加号在右，视觉重心略偏左；图标在圆内微右移校正
    expect(addBtn.querySelector('svg')).toHaveClass('translate-x-[0.5px]')
  })

  it('点击喜欢按钮调用 toggleSongLike 并带上歌曲路径', () => {
    render(
      <LyricsActionButtons songPath="/song.mp3" isLiked={false} isHidden={false} accent="#57c7ff" />
    )
    fireEvent.click(screen.getByRole('button', { name: '添加到喜欢' }))
    expect(toggleSongLike).toHaveBeenCalledWith('/song.mp3')
  })

  it('已喜欢时按钮文案 / 按下态反映状态', () => {
    render(<LyricsActionButtons songPath="/song.mp3" isLiked isHidden={false} accent="#57c7ff" />)
    const likeBtn = screen.getByRole('button', { name: '取消喜欢' })
    expect(likeBtn).toHaveAttribute('aria-pressed', 'true')
  })

  it('点击隐藏按钮调用 toggleSongHidden', () => {
    render(<LyricsActionButtons songPath="/song.mp3" isLiked={false} isHidden accent="#57c7ff" />)
    fireEvent.click(screen.getByRole('button', { name: '取消隐藏' }))
    expect(toggleSongHidden).toHaveBeenCalledWith('/song.mp3')
  })

  it('点击加入歌单打开加入歌单对话框', () => {
    render(
      <LyricsActionButtons songPath="/song.mp3" isLiked={false} isHidden={false} accent="#57c7ff" />
    )
    fireEvent.click(screen.getByRole('button', { name: '把当前歌曲加入歌单' }))
    expect(openAddSongsDialog).toHaveBeenCalledWith(['/song.mp3'], expect.anything())
  })

  it('紧凑 / 平面变体不破坏结构', () => {
    render(
      <LyricsActionButtons songPath="/song.mp3" isLiked isHidden accent="#57c7ff" compact flat />
    )
    expect(screen.getByRole('button', { name: '取消喜欢' })).toBeInTheDocument()
  })

  it('showLike=false 时不渲染喜欢按钮（Apple 6/7 喜欢按钮在右侧播控区）', () => {
    render(
      <LyricsActionButtons
        songPath="/song.mp3"
        isLiked={false}
        isHidden={false}
        accent="#57c7ff"
        compact
        flat
        showLike={false}
      />
    )
    expect(screen.queryByRole('button', { name: '添加到喜欢' })).toBeNull()
    expect(screen.getByRole('button', { name: '隐藏歌曲' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '把当前歌曲加入歌单' })).toBeInTheDocument()
  })
})
