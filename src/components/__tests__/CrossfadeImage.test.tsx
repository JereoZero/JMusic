import { describe, it, expect } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import CrossfadeImage from '../CrossfadeImage'

describe('CrossfadeImage', () => {
  it('切歌换图时新旧封面同时存在，新图带淡入类，过渡结束后移除旧层', async () => {
    const { rerender, container } = render(
      <CrossfadeImage src="data:image/jpeg;base64,OLD" alt="旧封面" className="h-full w-full" />
    )
    expect(container.querySelectorAll('img')).toHaveLength(1)

    rerender(
      <CrossfadeImage src="data:image/jpeg;base64,NEW" alt="新封面" className="h-full w-full" />
    )
    const images = Array.from(container.querySelectorAll('img'))
    expect(images).toHaveLength(2)
    const oldLayer = images.find((img) => img.getAttribute('src')?.endsWith('OLD'))!
    const newLayer = images.find((img) => img.getAttribute('src')?.endsWith('NEW'))!
    expect(oldLayer).toHaveAttribute('aria-hidden', 'true')
    expect(newLayer).toHaveAttribute('data-crossfade-active', 'true')
    expect(newLayer.className).toContain('crossfade-image-enter')
    expect(newLayer).toHaveAccessibleName('新封面')

    await waitFor(
      () => {
        expect(container.querySelectorAll('img')).toHaveLength(1)
      },
      { timeout: 1200 }
    )
    expect(container.querySelectorAll('img')[0]).toHaveAttribute(
      'src',
      'data:image/jpeg;base64,NEW'
    )
  })
})
