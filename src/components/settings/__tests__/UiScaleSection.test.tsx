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
    expect(screen.getByRole('button', { name: '界面缩放 标准' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })
})
