import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '../../../test/utils'
import UiScaleSection from '../UiScaleSection'
import { useUiStore } from '../../../stores/uiStore'

describe('UiScaleSection', () => {
  beforeEach(() => {
    useUiStore.setState({ scale: 'medium' })
  })

  it('渲染九档缩放按钮，标准档默认选中', () => {
    render(<UiScaleSection />)

    expect(screen.getByRole('heading', { name: '界面缩放' })).toBeInTheDocument()
    const scaleButtons = screen.getAllByRole('button', { name: /^界面缩放 / })
    expect(scaleButtons).toHaveLength(9)
    expect(screen.getByRole('button', { name: '界面缩放 最小' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '界面缩放 最大' })).toBeInTheDocument()
    const selected = screen.getByRole('button', { name: '界面缩放 标准' })
    const unselected = screen.getByRole('button', { name: '界面缩放 最小' })
    expect(selected).toHaveAttribute('aria-pressed', 'true')
    // 选中环始终保留 ring 宽度与 offset，只切 ring 颜色，让 dock-hover-scale 的 box-shadow 过渡自然插值
    expect(selected.className).toContain('ring-2')
    expect(selected.className).toContain('ring-white')
    expect(unselected.className).toContain('ring-2')
    expect(unselected.className).toContain('ring-transparent')
    expect(selected.querySelector('span')?.className).toContain('transition-colors')
  })
})
