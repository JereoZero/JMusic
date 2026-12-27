import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import PlayAllButton from '../PlayAllButton'

describe('PlayAllButton', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('顶部按钮的悬停提示默认显示在下方，不盖住按钮文字（#242）', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.getAttribute('role') === 'tooltip') {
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
      }
      return {
        x: 100,
        y: 24,
        top: 24,
        left: 100,
        right: 220,
        bottom: 68,
        width: 120,
        height: 44,
        toJSON: () => ({}),
      } as DOMRect
    })
    render(<PlayAllButton onPlayAll={vi.fn()} />)
    fireEvent.focus(screen.getByRole('button', { name: '播放全部' }))
    const tip = screen.getByRole('tooltip')
    expect(tip.style.top).toBe('74px')
    expect(tip.style.transform).toMatch(/^translate\(-50%(, 0)?\)$/)
  })

  it('是单个按钮：没有下拉菜单按钮，点击只触发一次 onPlayAll', () => {
    const onPlayAll = vi.fn()
    render(<PlayAllButton onPlayAll={onPlayAll} />)

    expect(screen.queryByRole('button', { name: '更多播放方式' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '播放全部' }))
    expect(onPlayAll).toHaveBeenCalledTimes(1)
  })

  it('Shift + 点击不再切换为从头播放，仍走同一回调', () => {
    const onPlayAll = vi.fn()
    render(<PlayAllButton onPlayAll={onPlayAll} />)

    fireEvent.click(screen.getByRole('button', { name: '播放全部' }), { shiftKey: true })
    expect(onPlayAll).toHaveBeenCalledTimes(1)
  })

  it('外阴影交由共享 token 提供，文字阴影保持更柔和的暗底', () => {
    const onPlayAll = vi.fn()
    render(<PlayAllButton onPlayAll={onPlayAll} />)
    const button = screen.getByRole('button', { name: '播放全部' })
    expect(button.className).toContain('play-all-pill')
    expect(button.style.boxShadow).toBe('')
    expect(button.style.textShadow).toContain('0px 5px 14px')
    expect(button.style.textShadow).not.toContain('0px 1px 2px')
    fireEvent.click(button)
    expect(button.className).toMatch(/is-flash-[ab]/)
    expect(onPlayAll).toHaveBeenCalledTimes(1)
  })

  it('保持常亮主题色主按钮样式，禁用时仍可正确禁用', () => {
    const onPlayAll = vi.fn()
    const { rerender } = render(<PlayAllButton onPlayAll={onPlayAll} />)
    const button = screen.getByRole('button', { name: '播放全部' })
    const bgLayer = button.querySelector('.play-all-pill-bg') as HTMLElement
    expect(bgLayer).not.toBeNull()
    expect(bgLayer.style.backgroundColor).toBe('var(--primary-color)')
    expect(button.style.backgroundColor).toBe('')
    expect(button.textContent).toBe('播放全部')

    rerender(<PlayAllButton onPlayAll={onPlayAll} disabled />)
    const disabledButton = screen.getByRole('button', { name: '播放全部' })
    const disabledBgLayer = disabledButton.querySelector('.play-all-pill-bg') as HTMLElement
    expect(disabledButton).toBeDisabled()
    expect(disabledBgLayer.style.backgroundColor).toBe('transparent')
    expect(disabledButton.style.color).toBe('inherit')
    expect(disabledButton.style.textShadow).toBe('')
    expect(disabledButton.style.boxShadow).toBe('')
    expect(disabledButton.style.opacity).toBe('0.4')
    fireEvent.click(disabledButton)
    expect(onPlayAll).not.toHaveBeenCalled()
  })

  it('悬停 / 按压 / 闪光动画只缩放独立背景层，文字层与按钮本体不参与 transform', async () => {
    const onPlayAll = vi.fn()
    render(<PlayAllButton onPlayAll={onPlayAll} />)
    const button = screen.getByRole('button', { name: '播放全部' })
    const bgLayer = button.querySelector('.play-all-pill-bg') as HTMLElement
    const iconLayer = button.querySelector('.play-icon-hover') as HTMLElement
    const labelLayer = Array.from(button.querySelectorAll('span')).find(
      (node) => node.textContent === '播放全部'
    ) as HTMLElement
    expect(bgLayer).not.toBeNull()
    expect(bgLayer.getAttribute('aria-hidden')).toBe('true')
    expect(iconLayer.className).toContain('relative z-10')
    expect(labelLayer.className).toContain('relative z-10')

    // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取 CSS 做静态契约断言
    const fs = await import(/* @vite-ignore */ 'node:fs')
    const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
    const css = fs.readFileSync(`${cwd}/src/styles/base/utilities.css`, 'utf8') as string
    expect(css).toMatch(
      /\.play-all-pill:hover:not\(:disabled\) \.play-all-pill-bg\s*\{[^}]*transform:\s*scale\(1\.045\);/
    )
    expect(css).toMatch(
      /\.play-all-pill:active:not\(:disabled\) \.play-all-pill-bg\s*\{[^}]*transform:\s*scale\(0\.96\);/
    )
    expect(css).toMatch(
      /\.play-all-pill\.is-flash-a \.play-all-pill-bg,[\s\S]*?animation:\s*play-all-pill-pop-a/
    )
    expect(css).not.toMatch(/\.play-all-pill:hover:not\(:disabled\)\s*\{/)
    expect(css).not.toMatch(/\.play-all-pill:active:not\(:disabled\)\s*\{/)
    expect(css).not.toMatch(
      /\.play-all-pill\.is-flash-a,\s*\n\.play-all-pill\.is-flash-b\s*\{\s*\n\s*animation:/
    )
  })

  it('玻璃模式只在可用态给播放全部胶囊补主题色背景，禁用态与普通模式一致保持透明（#S4-17）', async () => {
    // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取 CSS 做静态契约断言
    const fs = await import(/* @vite-ignore */ 'node:fs')
    const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
    const css = fs.readFileSync(`${cwd}/src/styles/background-theme.css`, 'utf8') as string
    expect(css).toMatch(/\.main-bg-glass-shell \.play-all-pill:not\(:disabled\)/)
    expect(css).not.toMatch(/\.main-bg-glass-shell \.play-all-pill\s*,/)
    expect(css).not.toMatch(/\.main-bg-glass-shell \.play-all-pill\s*\{/)
  })
})
