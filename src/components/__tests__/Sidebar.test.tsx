import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import Sidebar from '../Sidebar'
import type { ViewType } from '../../types'
import { APP_CONFIG } from '../../config'
import { getPrimaryColor } from '../../stores/themeStore'
import { getOnPrimary } from '../../config/themes'

describe('Sidebar', () => {
  const defaultProps = {
    currentView: 'local' as ViewType,
    onViewChange: vi.fn(),
    onToggleSettings: vi.fn(),
  }

  it('应该正确渲染 Logo', () => {
    render(<Sidebar {...defaultProps} />)
    expect(screen.getByText('JLocal')).toBeInTheDocument()
    expect(screen.getByText(APP_CONFIG.version)).toBeInTheDocument()
  })

  it('应该渲染所有导航按钮', () => {
    render(<Sidebar {...defaultProps} />)
    // Sidebar 通过 aria-label 识别按钮（无障碍语义优先）
    expect(screen.getByRole('button', { name: '我喜欢' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '播放历史' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '本地音乐' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '专辑' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '歌单' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '已隐藏' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '设置' })).toBeInTheDocument()
  })

  it('点击专辑应该调用 onViewChange', () => {
    render(<Sidebar {...defaultProps} />)
    fireEvent.click(screen.getByRole('button', { name: '专辑' }))
    expect(defaultProps.onViewChange).toHaveBeenCalledWith('albums')
  })

  it('点击歌单应该调用 onViewChange', () => {
    render(<Sidebar {...defaultProps} />)
    fireEvent.click(screen.getByRole('button', { name: '歌单' }))
    expect(defaultProps.onViewChange).toHaveBeenCalledWith('playlists')
  })

  it('点击我喜欢应该调用 onViewChange', () => {
    render(<Sidebar {...defaultProps} />)
    fireEvent.click(screen.getByRole('button', { name: '我喜欢' }))
    expect(defaultProps.onViewChange).toHaveBeenCalledWith('liked')
  })

  it('点击本地音乐应该调用 onViewChange', () => {
    render(<Sidebar {...defaultProps} />)
    fireEvent.click(screen.getByRole('button', { name: '本地音乐' }))
    expect(defaultProps.onViewChange).toHaveBeenCalledWith('local')
  })

  it('点击设置应该调用 onToggleSettings', () => {
    render(<Sidebar {...defaultProps} />)
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    expect(defaultProps.onToggleSettings).toHaveBeenCalled()
  })

  it('当前选中的导航项应该有激活样式', () => {
    // 使用当前主题色构建期望，避免硬编码
    const primaryColor = getPrimaryColor()
    render(<Sidebar {...defaultProps} currentView="liked" />)
    const likedButton = screen.getByRole('button', { name: '我喜欢' })
    // 激活态：aria-current 标记当前页 + 实心主题色块 + 按亮度选择的前景色
    expect(likedButton).toHaveAttribute('aria-current', 'page')
    expect(likedButton).toHaveStyle({
      backgroundColor: primaryColor,
      color: getOnPrimary(primaryColor),
    })
  })

  describe('Logo 与 mini 模式', () => {
    it('点击 Logo 触发 onLogoClick', () => {
      const onLogoClick = vi.fn()
      render(<Sidebar {...defaultProps} onLogoClick={onLogoClick} />)

      fireEvent.click(screen.getByRole('button', { name: '进入 mini 模式' }))
      expect(onLogoClick).toHaveBeenCalledTimes(1)
    })

    it('mini 模式下 Logo 的无障碍名称变为「退出 mini 模式」', () => {
      render(<Sidebar {...defaultProps} onLogoClick={vi.fn()} miniMode />)
      expect(screen.getByRole('button', { name: '退出 mini 模式' })).toBeInTheDocument()
    })

    it('未传 onLogoClick 时 Logo 保持为普通文本（仍是拖动区域）', () => {
      render(<Sidebar {...defaultProps} />)
      expect(screen.getByText('JLocal')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: '进入 mini 模式' })).toBeNull()
    })
  })

  describe('空白处点击', () => {
    it('点击没有按钮的空白处触发 onBlankClick', () => {
      const onBlankClick = vi.fn()
      const { container } = render(<Sidebar {...defaultProps} onBlankClick={onBlankClick} />)

      fireEvent.click(container.firstElementChild as HTMLElement)
      expect(onBlankClick).toHaveBeenCalledTimes(1)
    })

    it('点击导航按钮不触发 onBlankClick（按钮自己会切视图）', () => {
      const onBlankClick = vi.fn()
      render(<Sidebar {...defaultProps} onBlankClick={onBlankClick} />)

      fireEvent.click(screen.getByRole('button', { name: '专辑' }))
      expect(onBlankClick).not.toHaveBeenCalled()
    })

    it('点击 Logo 按钮不触发 onBlankClick', () => {
      const onBlankClick = vi.fn()
      const onLogoClick = vi.fn()
      render(<Sidebar {...defaultProps} onBlankClick={onBlankClick} onLogoClick={onLogoClick} />)

      fireEvent.click(screen.getByRole('button', { name: '进入 mini 模式' }))
      expect(onLogoClick).toHaveBeenCalledTimes(1)
      expect(onBlankClick).not.toHaveBeenCalled()
    })

    it('未传 onBlankClick 时点击空白处不报错', () => {
      const { container } = render(<Sidebar {...defaultProps} />)
      expect(() => fireEvent.click(container.firstElementChild as HTMLElement)).not.toThrow()
    })
  })
})
