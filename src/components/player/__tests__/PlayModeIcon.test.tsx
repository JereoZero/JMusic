import { describe, expect, it } from 'vitest'
import { render } from '../../../test/utils'
import PlayModeIcon from '../PlayModeIcon'

describe('PlayModeIcon 模式切换', () => {
  it('保留各模式 data-mode-icon，并在模式变化时重挂动画层以重放弹入', () => {
    const { container, rerender } = render(<PlayModeIcon mode="list" />)
    expect(container.querySelector('.play-mode-icon-frame')).not.toBeNull()
    const firstLayer = container.querySelector('.play-mode-icon-layer')
    expect(firstLayer).not.toBeNull()
    expect(container.querySelector('[data-mode-icon="list"]')).not.toBeNull()

    rerender(<PlayModeIcon mode="loop" />)
    const secondLayer = container.querySelector('.play-mode-icon-layer')
    expect(secondLayer).not.toBeNull()
    expect(secondLayer).not.toBe(firstLayer)
    expect(container.querySelector('[data-mode-icon="loop"]')).not.toBeNull()

    rerender(<PlayModeIcon mode="shuffle" />)
    expect(container.querySelector('[data-mode-icon="shuffle"]')).not.toBeNull()
    rerender(<PlayModeIcon mode="hot" />)
    expect(container.querySelector('[data-mode-icon="hot"]')).not.toBeNull()
  })
})
