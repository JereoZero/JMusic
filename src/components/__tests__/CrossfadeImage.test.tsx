import { describe, it, expect } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import CrossfadeImage from '../CrossfadeImage'
import { REDUCED_MOTION_QUERY } from '../../utils/accessibilityPreferences'
import { installMatchMediaMock } from '../../test/mediaQueryMock'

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

  it('运行中开启减少动态效果会立即移除淡入中的旧封面层', () => {
    const media = installMatchMediaMock({ [REDUCED_MOTION_QUERY]: false })
    const { rerender, container } = render(
      <CrossfadeImage src="data:image/jpeg;base64,OLD" alt="旧封面" className="h-full w-full" />
    )
    rerender(
      <CrossfadeImage src="data:image/jpeg;base64,NEW" alt="新封面" className="h-full w-full" />
    )
    expect(container.querySelectorAll('img')).toHaveLength(2)

    act(() => {
      media.setMatches(REDUCED_MOTION_QUERY, true)
    })
    expect(container.querySelectorAll('img')).toHaveLength(1)
    expect(container.querySelectorAll('img')[0]).toHaveAttribute(
      'src',
      'data:image/jpeg;base64,NEW'
    )
  })

  it('disableFade 阶段切换封面直接替换为最新图层，不做 460ms 淡入', () => {
    const { rerender, container } = render(
      <CrossfadeImage
        src="data:image/jpeg;base64,FALLBACK"
        alt="降级封面"
        className="h-full w-full"
        disableFade
      />
    )
    rerender(
      <CrossfadeImage
        src="data:image/jpeg;base64,HD"
        alt="高清封面"
        className="h-full w-full"
        disableFade
      />
    )
    const images = Array.from(container.querySelectorAll('img'))
    expect(images).toHaveLength(1)
    expect(images[0]).toHaveAttribute('src', 'data:image/jpeg;base64,HD')
    expect(images[0].className).not.toContain('crossfade-image-enter')
  })
})
