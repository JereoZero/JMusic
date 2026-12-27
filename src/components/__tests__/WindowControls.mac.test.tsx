import { describe, it, expect, vi } from 'vitest'
import { render } from '../../test/utils'
import WindowControls from '../WindowControls'

vi.mock('../../utils/platform', () => ({
  isWindows: false,
  isMacOS: true,
}))

describe('WindowControls macOS 交通灯胶囊', () => {
  it('在窗口层输出固定定位的悬浮胶囊，把原生交通灯圈起来', () => {
    const { container } = render(<WindowControls />)
    const pill = container.querySelector('[data-mac-traffic-pill]') as HTMLElement
    expect(pill).not.toBeNull()
    expect(pill.className).toContain('fixed')
    expect(pill.className).toContain('rounded-tl-2xl')
    expect(pill.className).toContain('rounded-tr-none')
    expect(pill.className).toContain('rounded-br-2xl')
    expect(pill.className).toContain('rounded-bl-none')
    expect(pill.className).toContain('pointer-events-none')
    expect(pill.className).toContain('left-0')
    expect(pill.className).toContain('top-0')
    expect(pill.className).toContain('w-[88px]')
    expect(pill.className).toContain('h-8')
    expect(pill.style.backgroundColor).toBe('var(--surface-1)')
    expect(pill.style.transition).toContain('background-color 320ms cubic-bezier(0.33, 0, 0.67, 1)')
    expect(pill.style.transition).toContain('opacity 200ms ease-out')
  })

  it('平面主题下交通灯胶囊使用调用方传入的展示底色', () => {
    const { container } = render(<WindowControls backgroundColor="#102030" />)
    const pill = container.querySelector('[data-mac-traffic-pill]') as HTMLElement
    expect(pill.style.backgroundColor).not.toBe('var(--surface-1)')
    expect(pill.style.backgroundColor).not.toBe('')
  })

  it('侧栏展开时不显示交通灯圆角块，只有收起侧栏才包住左上角', () => {
    const { container } = render(<WindowControls showMacTrafficPill={false} />)
    expect(container.querySelector('[data-mac-traffic-pill]')).toBeNull()
  })

  it('保留挂载时用 opacity 过渡收起 / 展开，避免胶囊瞬间出现和消失', () => {
    const { container, rerender } = render(
      <WindowControls showMacTrafficPill={false} keepMacTrafficPillMounted />
    )
    const pill = container.querySelector('[data-mac-traffic-pill]') as HTMLElement
    expect(pill).not.toBeNull()
    expect(pill).toHaveAttribute('data-visible', 'false')
    expect(pill.className).toContain('opacity-0')
    expect(pill.className).toContain('transition-opacity')

    rerender(<WindowControls showMacTrafficPill keepMacTrafficPillMounted />)
    expect(pill).toHaveAttribute('data-visible', 'true')
    expect(pill.className).toContain('opacity-100')
  })
})
