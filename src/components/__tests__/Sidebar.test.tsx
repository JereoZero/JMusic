import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import Sidebar from '../Sidebar'
import type { ViewType } from '../../types'
import { APP_CONFIG } from '../../config'
import { getPrimaryColor } from '../../stores/themeStore'
import { getOnPrimary } from '../../config/themes'
import { useUpdateStore } from '../../stores/updateStore'
import { useUiStore } from '../../stores/uiStore'

describe('Sidebar', () => {
  const defaultProps = {
    currentView: 'local' as ViewType,
    onViewChange: vi.fn(),
    onToggleSettings: vi.fn(),
  }

  beforeEach(() => {
    useUiStore.setState({ sidebarCollapsed: false })
  })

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
    // 激活项内部不再垫深色圆底，整块按钮保持同一主题色
    const iconWrap = likedButton.querySelector('.sidebar-nav-icon') as HTMLElement
    expect(iconWrap).not.toHaveClass('bg-[var(--surface-0)]')
    expect(iconWrap).toHaveClass('bg-transparent')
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

  describe('右键收起为圆球图标侧栏', () => {
    it('右键侧栏收起为仅 Logo 与图标圆球的窄侧栏，再次右键恢复', () => {
      const { container } = render(<Sidebar {...defaultProps} />)
      const root = container.firstElementChild as HTMLElement
      expect(root).toHaveAttribute('data-sidebar-collapsed', 'false')
      expect(root.className).toContain('w-48')

      fireEvent.contextMenu(root)
      expect(useUiStore.getState().sidebarCollapsed).toBe(true)
      expect(root).toHaveAttribute('data-sidebar-collapsed', 'true')
      expect(root.className).toContain('w-[68px]')
      expect(screen.getByRole('button', { name: '专辑' }).className).toContain('h-11')
      expect(screen.getByRole('button', { name: '专辑' }).className).toContain('w-11')
      // 收起态 Logo 缩到 40px，避免在 68px 窄栏（含内边距后内容宽 47px）里被裁切，
      // 圆角随尺寸缩小到 12px
      const logoIcon = screen.getByAltText('JLocal') as HTMLElement
      expect(logoIcon.className).toContain('h-10')
      expect(logoIcon.className).toContain('w-10')
      expect(logoIcon.className).toContain('rounded-[12px]')
      expect(logoIcon.parentElement?.className).toContain('flex-shrink-0')
      expect(screen.getByText('JLocal').closest('[aria-hidden="true"]')).not.toBeNull()
      expect(
        screen.getByRole('button', { name: '本地音乐' }).querySelector('span[aria-hidden="true"]')
      ).toHaveTextContent('本地音乐')

      fireEvent.contextMenu(root)
      expect(useUiStore.getState().sidebarCollapsed).toBe(false)
      expect(root).toHaveAttribute('data-sidebar-collapsed', 'false')
    })

    it('底部收起 / 快捷键 / 设置与主导航共用同一套收起结构与尺寸', () => {
      const { container } = render(<Sidebar {...defaultProps} onShowShortcuts={vi.fn()} />)
      const root = container.firstElementChild as HTMLElement
      for (const name of ['收起侧栏', '键盘快捷键', '设置', '专辑']) {
        const btn = screen.getByRole('button', { name })
        expect(btn).toHaveClass('sidebar-nav-item')
        expect(btn).toHaveClass('h-11')
      }

      fireEvent.contextMenu(root)
      for (const name of ['展开侧栏', '键盘快捷键', '设置', '专辑']) {
        const btn = screen.getByRole('button', { name })
        expect(btn).toHaveClass('sidebar-nav-item')
        expect(btn).toHaveClass('h-11')
        expect(btn).toHaveClass('w-11')
        // 统一由 Tooltip 的块级 flex 容器包裹，避免 inline-flex 基线造成间距不一致
        expect(btn.parentElement?.className).toContain('!flex')
      }
    })

    it('悬停导航下方空白区提示「右键切换侧栏状态」，右键该区域切换收起状态', () => {
      const { container } = render(<Sidebar {...defaultProps} onBlankClick={vi.fn()} />)
      const root = container.firstElementChild as HTMLElement
      const blank = container.querySelector('[data-sidebar-blank]') as HTMLElement
      expect(blank).not.toBeNull()
      const hoverTarget = blank.querySelector('span[aria-hidden="true"]') as HTMLElement
      expect(hoverTarget).not.toBeNull()
      // 悬停锚点必须用 flex 吃满整个空白区，不能只覆盖 0 高度导致下方空白悬停无提示
      expect(blank.firstElementChild?.className).toContain('flex-1')
      expect(blank.firstElementChild?.className).toContain('self-stretch')
      expect(hoverTarget.className).toContain('flex-1')
      expect(hoverTarget.className).toContain('self-stretch')

      fireEvent.mouseEnter(hoverTarget)
      const tip = screen.getAllByRole('tooltip').find((el) => el.textContent === '右键切换侧栏状态')
      expect(tip).toBeDefined()
      expect(tip?.className).toContain('opacity-100')

      fireEvent.contextMenu(hoverTarget)
      expect(useUiStore.getState().sidebarCollapsed).toBe(true)
      expect(root).toHaveAttribute('data-sidebar-collapsed', 'true')

      // 收起后再悬停同样有提示，右键可恢复
      const collapsedBlank = container.querySelector('[data-sidebar-blank]') as HTMLElement
      const collapsedTarget = collapsedBlank.querySelector(
        'span[aria-hidden="true"]'
      ) as HTMLElement
      fireEvent.mouseEnter(collapsedTarget)
      const collapsedTip = screen
        .getAllByRole('tooltip')
        .find((el) => el.textContent === '右键切换侧栏状态')
      expect(collapsedTip?.className).toContain('opacity-100')
      fireEvent.contextMenu(collapsedTarget)
      expect(useUiStore.getState().sidebarCollapsed).toBe(false)
    })

    it('悬停 / 聚焦导航项会触发对应视图预加载', () => {
      const onPrefetchView = vi.fn()
      render(<Sidebar {...defaultProps} onPrefetchView={onPrefetchView} />)
      const albums = screen.getByRole('button', { name: '专辑' })
      fireEvent.pointerEnter(albums)
      fireEvent.focus(screen.getByRole('button', { name: '设置' }))
      expect(onPrefetchView).toHaveBeenCalledWith('albums')
      expect(onPrefetchView).toHaveBeenCalledWith('settings')
    })
  })
  describe('更新提示', () => {
    it('检测到新版本时在设置按钮显示红点', () => {
      useUpdateStore.setState({
        updateInfo: {
          hasUpdate: true,
          latestVersion: '9.9.9',
          currentVersion: APP_CONFIG.version,
          releaseUrl: 'https://github.com/JereoZero/JMusic/releases',
          releaseNotes: '',
          publishedAt: '',
          source: 'release',
          isPrerelease: false,
        },
      })
      const { container } = render(<Sidebar {...defaultProps} />)
      expect(container.querySelector('[data-update-badge]')).toBeInTheDocument()
      useUpdateStore.setState({ updateInfo: null })
    })
  })
})
