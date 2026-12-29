import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '../../../../test/utils'
import LyricsDockControls from '../LyricsDockControls'

const baseProps = {
  coverSrc: null,
  isPlaying: true,
  duration: 180,
  playBg: '#34b1ce',
  onExit: vi.fn(),
  onPrev: vi.fn(),
  onNext: vi.fn(),
  onTogglePlay: vi.fn(),
  onSeek: vi.fn(),
}

describe('LyricsDockControls', () => {
  it('经典变体渲染退出 / 上一首 / 播放暂停 / 下一首 / 进度条', () => {
    render(<LyricsDockControls variant="classic" {...baseProps} />)
    expect(screen.getByRole('button', { name: '退出全屏歌词，返回普通歌词页' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '上一首' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '暂停播放' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '下一首' })).toBeInTheDocument()
    expect(document.querySelector('.lyrics-dock-progress')).toBeInTheDocument()
  })

  it('触发切歌 / 播放暂停 / 返回回调', () => {
    render(<LyricsDockControls variant="classic" {...baseProps} />)
    fireEvent.click(screen.getByRole('button', { name: '上一首' }))
    expect(baseProps.onPrev).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '下一首' }))
    expect(baseProps.onNext).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '暂停播放' }))
    expect(baseProps.onTogglePlay).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '退出全屏歌词，返回普通歌词页' }))
    expect(baseProps.onExit).toHaveBeenCalledTimes(1)
  })

  it('样式1 播放键为薄玻璃圆钮 + 实心图标，进度条使用中性白而不是高饱和主题色', () => {
    render(<LyricsDockControls variant="classic" {...baseProps} isPlaying={false} />)
    const play = screen.getByRole('button', { name: '继续播放' })
    expect(play.className).toContain('lyrics-classic-play')
    expect(play.className).toContain('lg-glass')
    expect(play.style.backgroundColor).toBe('')
    expect(play.querySelector('svg')?.getAttribute('fill')).toBe('currentColor')
    const fill = document.querySelector('.lyrics-progress-fill') as HTMLElement
    expect(fill.style.backgroundColor).toBe('rgba(255, 255, 255, 0.92)')
  })

  it('样式1 上一首/下一首复用歌词6 的双三角图标与点击方向滚动反馈', () => {
    render(<LyricsDockControls variant="classic" {...baseProps} />)
    const prev = screen.getByRole('button', { name: '上一首' })
    const next = screen.getByRole('button', { name: '下一首' })

    for (const button of [prev, next]) {
      expect(button.className).toContain('lyrics-classic-skip')
      expect(button.className).toContain('[--dock-hover-scale:1.08]')
      expect(button.className).toContain('[--dock-press-scale:0.9]')
      expect(button.querySelectorAll('.lyrics-apple-skip-layer')).toHaveLength(2)
      expect(button.querySelectorAll('[data-apple-skip-icon]')).toHaveLength(2)
      expect(button.querySelectorAll('path')).toHaveLength(4)
    }

    fireEvent.click(prev)
    expect(prev).toHaveAttribute('data-skip-flash', 'a')
    expect(prev).toHaveAttribute('data-skip-direction', 'prev')
    expect(next).not.toHaveAttribute('data-skip-flash')

    fireEvent.click(next)
    expect(next).toHaveAttribute('data-skip-flash', 'b')
    expect(next).toHaveAttribute('data-skip-direction', 'next')
    expect(prev).not.toHaveAttribute('data-skip-flash')
  })

  it('暂停态播放按钮文案切换为继续播放', () => {
    render(<LyricsDockControls variant="windows" {...baseProps} isPlaying={false} />)
    expect(screen.getByRole('button', { name: '继续播放' })).toBeInTheDocument()
  })

  it('样式4 播放按钮为透明底（只保留图标与投影）', () => {
    render(<LyricsDockControls variant="wild" {...baseProps} />)
    const play = document.querySelector('.lyrics-wild-play') as HTMLElement
    expect(play).toBeInTheDocument()
    expect(play.style.backgroundColor).toBe('')
    expect(play.getAttribute('data-playing')).toBe('true')
  })

  it('左下角封面圆角按歌词样式区分：样式1/2大圆角，样式3小圆角，样式4保持直角', () => {
    const exitRadius = (variant: 'classic' | 'windows' | 'flat' | 'wild') => {
      const { unmount } = render(<LyricsDockControls variant={variant} {...baseProps} />)
      const button = screen.getByRole('button', { name: '退出全屏歌词，返回普通歌词页' })
      const className = button.className
      unmount()
      return className
    }

    expect(exitRadius('classic')).toContain('rounded-[16px]')
    expect(exitRadius('windows')).toContain('rounded-[16px]')
    expect(exitRadius('flat')).toContain('rounded-[8px]')
    expect(exitRadius('wild')).not.toMatch(/rounded-\[/)
  })

  it('进度条接收 tone / 滑块光晕参数', () => {
    render(<LyricsDockControls variant="windows" {...baseProps} thumbGlow />)
    expect(document.querySelector('.lyrics-dock-progress')).toBeInTheDocument()
  })
})
