import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import { act } from '@testing-library/react'
import Sidebar from '../Sidebar'
import type { ViewType } from '../../types'
import { APP_CONFIG, APP_DISPLAY_VERSION, getDisplayVersion } from '../../config'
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
    expect(screen.getByText('local').closest('[data-sidebar-brand]')).not.toBeNull()
    expect(screen.getByText(APP_CONFIG.version)).toBeInTheDocument()
    expect(APP_DISPLAY_VERSION).toBe(APP_CONFIG.version)
  })

  it('测试构建版本号在版本后追加测试编号，普通构建保持原版本号', () => {
    expect(getDisplayVersion(APP_CONFIG.version, '9')).toBe(`${APP_CONFIG.version} 测试版9`)
    expect(getDisplayVersion(APP_CONFIG.version, ' 9 ')).toBe(`${APP_CONFIG.version} 测试版9`)
    expect(getDisplayVersion(APP_CONFIG.version)).toBe(APP_CONFIG.version)
    expect(getDisplayVersion(APP_CONFIG.version, '   ')).toBe(APP_CONFIG.version)
  })

  it('应该渲染所有导航按钮', () => {
    render(<Sidebar {...defaultProps} />)
    // Sidebar 通过 aria-label 识别按钮（无障碍语义优先）
    expect(screen.getByRole('button', { name: '喜欢' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '历史' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '本地' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '专辑' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '歌手' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '歌单' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '隐藏' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '设置' })).toBeInTheDocument()
  })

  it('主导航按单层 7 项平铺：喜欢 / 歌单 / 本地 / 专辑 / 歌手 / 历史 / 隐藏，无分组标题或分隔线', () => {
    const { container } = render(<Sidebar {...defaultProps} />)
    const nav = container.querySelector('nav.sidebar-nav-primary') as HTMLElement
    expect(
      Array.from(nav.querySelectorAll('button')).map((btn) => btn.getAttribute('aria-label'))
    ).toEqual(['喜欢', '歌单', '本地', '专辑', '歌手', '历史', '隐藏'])
    expect(nav.querySelector('[role="separator"], hr')).toBeNull()
    expect(nav.querySelector('[data-nav-group], .sidebar-nav-group')).toBeNull()
  })

  it('点击专辑应该调用 onViewChange', () => {
    render(<Sidebar {...defaultProps} />)
    fireEvent.click(screen.getByRole('button', { name: '专辑' }))
    expect(defaultProps.onViewChange).toHaveBeenCalledWith('albums')
  })

  it('点击歌手应该调用 onViewChange', () => {
    render(<Sidebar {...defaultProps} />)
    fireEvent.click(screen.getByRole('button', { name: '歌手' }))
    expect(defaultProps.onViewChange).toHaveBeenCalledWith('artists')
  })

  it('点击歌单应该调用 onViewChange', () => {
    render(<Sidebar {...defaultProps} />)
    fireEvent.click(screen.getByRole('button', { name: '歌单' }))
    expect(defaultProps.onViewChange).toHaveBeenCalledWith('playlists')
  })

  it('点击喜欢应该调用 onViewChange', () => {
    render(<Sidebar {...defaultProps} />)
    fireEvent.click(screen.getByRole('button', { name: '喜欢' }))
    expect(defaultProps.onViewChange).toHaveBeenCalledWith('liked')
  })

  it('点击本地应该调用 onViewChange', () => {
    render(<Sidebar {...defaultProps} />)
    fireEvent.click(screen.getByRole('button', { name: '本地' }))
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
    const likedButton = screen.getByRole('button', { name: '喜欢' })
    // 激活态：aria-current 标记当前页 + 实心主题色块 + 按亮度选择的前景色
    expect(likedButton).toHaveAttribute('aria-current', 'page')
    expect(likedButton.style.backgroundColor).toBe('var(--primary-color)')
    expect(likedButton).toHaveStyle({ color: getOnPrimary(primaryColor) })
    // 激活项内部不再垫深色圆底，整块按钮保持同一主题色
    const iconWrap = likedButton.querySelector('.sidebar-nav-icon') as HTMLElement
    expect(iconWrap).not.toHaveClass('bg-[var(--surface-0)]')
    expect(iconWrap).toHaveClass('bg-transparent')
  })

  describe('Logo 与 mini 模式', () => {
    it('点击 Logo 触发 onLogoClick', () => {
      const onLogoClick = vi.fn()
      render(<Sidebar {...defaultProps} onLogoClick={onLogoClick} />)

      const logoButton = screen.getByRole('button', { name: '进入 mini 模式' })
      expect(logoButton).toHaveClass('sidebar-logo-button', 'w-[108px]', 'group/logo')
      // Logo 悬停使用统一的 Dock 式缓慢放大/回落动效
      const logoIcon = screen.getByAltText('Jlocal')
      expect(logoIcon.parentElement).toHaveClass('dock-hover-group-scale')
      expect(logoIcon.parentElement).toHaveClass('[--dock-hover-scale:1.06]')
      fireEvent.click(logoButton)
      expect(onLogoClick).toHaveBeenCalledTimes(1)
    })

    it('mini 模式下 Logo 的无障碍名称变为「退出 mini 模式」', () => {
      render(<Sidebar {...defaultProps} onLogoClick={vi.fn()} miniMode />)
      expect(screen.getByRole('button', { name: '退出 mini 模式' })).toBeInTheDocument()
    })

    it('未传 onLogoClick 时 Logo 保持为普通文本（仍是拖动区域）', () => {
      render(<Sidebar {...defaultProps} />)
      expect(screen.getByText('local')).toBeInTheDocument()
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

      const logoButton = screen.getByRole('button', { name: '进入 mini 模式' })
      expect(logoButton).toHaveClass('w-[108px]')
      fireEvent.click(logoButton)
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
      expect(root.className).toContain('w-[148px]')
      // 展开态所有导航项（含未选中 / 选中 / 收起 / 设置）统一用户选定的 128px；148px 侧栏内左右留白各 10px
      for (const name of ['喜欢', '历史', '本地', '专辑', '歌手', '歌单', '隐藏', '收起', '设置']) {
        const btn = screen.getByRole('button', { name })
        expect(btn.className).toContain('w-[128px]')
        expect(btn.className).toContain('h-12')
        expect(btn.className).toContain('-ml-0.5')
        expect(btn.className).toContain('pl-[18px]')
        // 图标左对齐 + 只过渡 pl/pr（不再切换 justify-center / gap），避免收起瞬间图标跳位
        expect(btn.className).not.toContain('justify-center')
        expect(btn.className).not.toContain('gap-4')
      }

      fireEvent.contextMenu(root)
      expect(useUiStore.getState().sidebarCollapsed).toBe(true)
      expect(root).toHaveAttribute('data-sidebar-collapsed', 'true')
      expect(root.className).toContain('w-[68px]')
      const collapsedAlbumBtn = screen.getByRole('button', { name: '专辑' })
      // 收起态保持 48px 行高与 48px 圆：只横向收窄，列表不会在收起时纵向挤压
      expect(collapsedAlbumBtn.className).toContain('h-12')
      expect(collapsedAlbumBtn.className).toContain('w-12')
      expect(collapsedAlbumBtn.className).toContain('ml-2')
      expect(collapsedAlbumBtn.className).toContain('pl-2')
      expect(collapsedAlbumBtn.className).toContain('pr-2')
      expect(collapsedAlbumBtn.className).not.toContain('h-11')
      expect(collapsedAlbumBtn.className).not.toContain('w-11')
      // 收起态 Logo 用固定 48px 盒子 + scale 缩到 40px（圆角随 transform 等比缩到约 12px），
      // 避免逐帧改宽高触发排版
      const logoIcon = screen.getByAltText('Jlocal') as HTMLElement
      expect(logoIcon.className).toContain('h-12')
      expect(logoIcon.className).toContain('w-12')
      expect(logoIcon.className).toContain('rounded-[14px]')
      expect(logoIcon.className).toContain('scale-[0.8333]')
      expect(logoIcon.parentElement?.className).toContain('shrink-0')
      expect(screen.getByText('local').closest('[aria-hidden="true"]')).not.toBeNull()
      expect(
        screen.getByRole('button', { name: '本地' }).querySelector('span[aria-hidden="true"]')
      ).toHaveTextContent('本地')

      fireEvent.contextMenu(root)
      expect(useUiStore.getState().sidebarCollapsed).toBe(false)
      expect(root).toHaveAttribute('data-sidebar-collapsed', 'false')
    })

    it('底部收起 / 设置与主导航共用同一套收起结构与尺寸，快捷键已从侧栏移入设置', () => {
      const { container } = render(<Sidebar {...defaultProps} />)
      const root = container.firstElementChild as HTMLElement
      expect(screen.queryByRole('button', { name: '键盘快捷键' })).not.toBeInTheDocument()
      for (const name of ['收起', '设置', '专辑']) {
        const btn = screen.getByRole('button', { name })
        expect(btn).toHaveClass('sidebar-nav-item')
        expect(btn).toHaveClass('h-12')
      }

      fireEvent.contextMenu(root)
      for (const name of ['展开', '设置', '专辑']) {
        const btn = screen.getByRole('button', { name })
        expect(btn).toHaveClass('sidebar-nav-item')
        expect(btn).toHaveClass('h-12')
        expect(btn).toHaveClass('w-12')
        // 统一由 Tooltip 的块级 flex 容器包裹，避免 inline-flex 基线造成间距不一致
        expect(btn.parentElement?.className).toContain('!flex')
      }
    })

    it('收起动画由 sidebar.css 统一驱动：组件不再内联 transition，文字仅做透明度淡出', () => {
      const { container } = render(<Sidebar {...defaultProps} />)
      const root = container.firstElementChild as HTMLElement
      expect(root.className).not.toContain('transition-[width')
      expect(root.style.transition).toBe('')
      const localButton = screen.getByRole('button', { name: '本地' })
      const localText = screen.getByText('本地')
      expect(localText.className).toContain('sidebar-nav-label')
      expect(localText.className).not.toContain('transition-[opacity,transform]')
      expect(localText.className).not.toContain('translate-x')
      expect(localText.className).not.toContain('max-w-0')
      expect(localText.parentElement?.className).toContain('absolute left-[66px]')
      const brand = screen.getByText('local').closest('[data-sidebar-brand]') as HTMLElement
      expect(brand.className).toContain('sidebar-brand-text')
      expect(brand.className).not.toContain('transition-[opacity,transform]')
      expect(brand.className).not.toContain('translate-x')
      expect(brand.className).not.toContain('max-w-0')
      // 首字母 J 保持 15px；右侧小写 local 用 14px 让字母高度与大写 J 顶对齐
      const wordmark = brand.querySelector('span.whitespace-nowrap') as HTMLElement
      expect(wordmark.className).toContain('text-[15px]')
      expect(wordmark.querySelector('span')?.className).toContain('text-[14px]')

      fireEvent.contextMenu(root)
      // 按钮 DOM 必须保持同一个节点，宽度与文字才真正走 CSS 过渡而不是重挂载瞬切
      expect(screen.getByRole('button', { name: '本地' })).toBe(localButton)
      const collapsedLocalText = screen
        .getByRole('button', { name: '本地' })
        .querySelector('span[aria-hidden="true"]') as HTMLElement
      const collapsedBrand = screen
        .getByText('local')
        .closest('[data-sidebar-brand]') as HTMLElement
      expect(collapsedLocalText.className).toContain('sidebar-nav-label')
      expect(collapsedLocalText).toHaveAttribute('aria-hidden', 'true')
      expect(collapsedBrand.className).toContain('sidebar-brand-text')
      expect(collapsedBrand).toHaveAttribute('aria-hidden', 'true')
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

      vi.useFakeTimers()
      fireEvent.mouseEnter(hoverTarget)
      act(() => {
        vi.advanceTimersByTime(350)
      })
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
      act(() => {
        vi.advanceTimersByTime(350)
      })
      const collapsedTip = screen
        .getAllByRole('tooltip')
        .find((el) => el.textContent === '右键切换侧栏状态')
      expect(collapsedTip?.className).toContain('opacity-100')
      fireEvent.contextMenu(collapsedTarget)
      expect(useUiStore.getState().sidebarCollapsed).toBe(false)
      vi.useRealTimers()
    })

    it('收起的底部设置按钮提示朝上，不落到窗口外（#242）', () => {
      const rectSpy = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: HTMLElement) {
          // Tooltip 定位读取的是包裹按钮的锚点 span，不是按钮自身
          if (this.querySelector?.('button[aria-label="设置"]')) {
            return {
              x: 10,
              y: 690,
              top: 690,
              left: 10,
              right: 54,
              bottom: 734,
              width: 44,
              height: 44,
              toJSON: () => ({}),
            } as DOMRect
          }
          return {
            x: 0,
            y: 0,
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            width: 0,
            height: 0,
            toJSON: () => ({}),
          } as DOMRect
        })
      const { container } = render(<Sidebar {...defaultProps} />)
      const root = container.firstElementChild as HTMLElement
      fireEvent.contextMenu(root)
      fireEvent.focus(screen.getByRole('button', { name: '设置' }))
      const tip = screen.getAllByRole('tooltip').find((el) => el.textContent === '设置')
      expect(tip).toBeDefined()
      expect(tip?.style.top).toBe('684px')
      expect(tip?.style.transform).toMatch(/^translate\(0(px)?, -100%\)$/)
      rectSpy.mockRestore()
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
    it('检测到新版本时不在设置按钮显示红点，只在设置内「通用」页签提示', () => {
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
      expect(container.querySelector('[data-update-badge]')).toBeNull()
      expect(
        screen.getByRole('button', { name: '设置' }).querySelector('[data-update-badge]')
      ).toBeNull()
      useUpdateStore.setState({ updateInfo: null })
    })
  })
})
