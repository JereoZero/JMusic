import { describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '../../../../../test/utils'
import { REDUCED_MOTION_QUERY } from '../../../../../utils/accessibilityPreferences'
import { installMatchMediaMock } from '../../../../../test/mediaQueryMock'
import AppleBackdrop from '../AppleBackdrop'

// 预模糊生成依赖 Canvas / Image 解码；测试里直接用封面标识拼出稳定的预模糊图 URL
vi.mock('../../../../../utils/coverPreblur', () => ({
  getCachedPreblurredCover: (cover: string | null) =>
    cover ? `data:image/jpeg;base64,${cover}` : null,
  preblurCover: async (cover: string) => `data:image/jpeg;base64,${cover}`,
}))

const wash = (primary: string, secondary: string, deep: string) => ({ primary, secondary, deep })

describe('AppleBackdrop', () => {
  it('切歌时保留旧背景场景并在上层淡入新场景，过渡结束后移除旧层', async () => {
    const { rerender, container } = render(
      <AppleBackdrop
        coverSrc="OLD"
        coverWash={wash('#ff0000', '#aa0000', '#220000')}
        panelColor="#101010"
      />
    )
    expect(container.querySelectorAll('.lyrics-apple-backdrop-scene')).toHaveLength(1)

    rerender(
      <AppleBackdrop
        coverSrc="NEW"
        coverWash={wash('#0000ff', '#0000aa', '#000022')}
        panelColor="#101010"
      />
    )
    const scenes = Array.from(container.querySelectorAll('.lyrics-apple-backdrop-scene'))
    expect(scenes).toHaveLength(2)
    expect(scenes[0].querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,OLD')
    expect(scenes[1].querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,NEW')
    expect(scenes[1].className).toContain('is-entering')
    expect(scenes[0].className).not.toContain('is-entering')

    await waitFor(
      () => {
        expect(container.querySelectorAll('.lyrics-apple-backdrop-scene')).toHaveLength(1)
      },
      { timeout: 1600 }
    )
    expect(container.querySelector('.lyrics-apple-backdrop-scene img')).toHaveAttribute(
      'src',
      'data:image/jpeg;base64,NEW'
    )
  })

  it('同一首歌的颜色平滑帧只原地更新当前场景，不逐帧叠加新层', () => {
    const { rerender, container } = render(
      <AppleBackdrop
        coverSrc="OLD"
        coverWash={wash('#ff0000', '#aa0000', '#220000')}
        panelColor="#101010"
      />
    )
    expect(container.querySelectorAll('.lyrics-apple-backdrop-scene')).toHaveLength(1)

    for (const color of ['#cc2200', '#992200', '#552200', '#220000']) {
      rerender(
        <AppleBackdrop coverSrc="OLD" coverWash={wash(color, color, color)} panelColor="#101010" />
      )
    }
    const scenes = Array.from(container.querySelectorAll('.lyrics-apple-backdrop-scene'))
    expect(scenes).toHaveLength(1)
    const blobA = scenes[0].querySelector('.lyrics-apple-backdrop-blob-a') as HTMLElement
    expect(blobA.getAttribute('style')).toContain('rgb(34, 0, 0)')
    expect(scenes[0].className).not.toContain('is-entering')
  })

  it('封面与配色分两步到达时，新场景原地吸收配色更新而不额外叠层', async () => {
    const { rerender, container } = render(
      <AppleBackdrop
        coverSrc="OLD"
        coverWash={wash('#ff0000', '#aa0000', '#220000')}
        panelColor="#101010"
      />
    )
    rerender(
      <AppleBackdrop
        coverSrc="NEW"
        coverWash={wash('#ff0000', '#aa0000', '#220000')}
        panelColor="#101010"
      />
    )
    rerender(
      <AppleBackdrop
        coverSrc="NEW"
        coverWash={wash('#0000ff', '#0000aa', '#000022')}
        panelColor="#101010"
      />
    )
    const scenes = Array.from(container.querySelectorAll('.lyrics-apple-backdrop-scene'))
    expect(scenes).toHaveLength(2)
    expect(scenes[0].querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,OLD')
    expect(scenes[1].querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,NEW')
    expect(scenes[1].className).toContain('is-entering')
    const blobA = scenes[1].querySelector('.lyrics-apple-backdrop-blob-a') as HTMLElement
    expect(blobA.getAttribute('style')).toContain('rgb(0, 0, 255)')

    await waitFor(
      () => {
        expect(container.querySelectorAll('.lyrics-apple-backdrop-scene')).toHaveLength(1)
      },
      { timeout: 1600 }
    )
    expect(container.querySelector('.lyrics-apple-backdrop-scene img')).toHaveAttribute(
      'src',
      'data:image/jpeg;base64,NEW'
    )
  })

  it('快速连续切歌只保留初始底层与最新目标场景，中间歌曲不排队回放', async () => {
    const { rerender, container } = render(
      <AppleBackdrop
        coverSrc="OLD"
        coverWash={wash('#ff0000', '#aa0000', '#220000')}
        panelColor="#101010"
      />
    )
    for (const tag of ['M1', 'M2', 'NEW']) {
      rerender(
        <AppleBackdrop
          coverSrc={tag}
          coverWash={wash('#0000ff', '#0000aa', '#000022')}
          panelColor="#101010"
        />
      )
    }
    const scenes = Array.from(container.querySelectorAll('.lyrics-apple-backdrop-scene'))
    expect(scenes).toHaveLength(2)
    expect(scenes[0].querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,OLD')
    expect(scenes[0].className).not.toContain('is-entering')
    expect(scenes[1].querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,NEW')
    expect(scenes[1].className).toContain('is-entering')
    expect(container.textContent).not.toContain('M1')
    expect(container.textContent).not.toContain('M2')

    await waitFor(
      () => {
        expect(container.querySelectorAll('.lyrics-apple-backdrop-scene')).toHaveLength(1)
      },
      { timeout: 1600 }
    )
    expect(container.querySelector('.lyrics-apple-backdrop-scene img')).toHaveAttribute(
      'src',
      'data:image/jpeg;base64,NEW'
    )
  })

  it('开启减少动态效果时直接替换背景，不保留旧层', () => {
    const media = installMatchMediaMock({ [REDUCED_MOTION_QUERY]: false })
    const { rerender, container } = render(
      <AppleBackdrop
        coverSrc="OLD"
        coverWash={wash('#ff0000', '#aa0000', '#220000')}
        panelColor="#101010"
      />
    )
    rerender(
      <AppleBackdrop
        coverSrc="NEW"
        coverWash={wash('#0000ff', '#0000aa', '#000022')}
        panelColor="#101010"
      />
    )
    expect(container.querySelectorAll('.lyrics-apple-backdrop-scene')).toHaveLength(2)
    act(() => {
      media.setMatches(REDUCED_MOTION_QUERY, true)
    })
    expect(container.querySelectorAll('.lyrics-apple-backdrop-scene')).toHaveLength(1)
    expect(container.querySelector('.lyrics-apple-backdrop-scene')?.className).not.toContain(
      'is-entering'
    )
    expect(container.querySelector('.lyrics-apple-backdrop-scene img')).toHaveAttribute(
      'src',
      'data:image/jpeg;base64,NEW'
    )
  })

  it('背景最上层始终有一层静态抖动颗粒，切歌与减少动态效果时都不重复叠层', async () => {
    const media = installMatchMediaMock({ [REDUCED_MOTION_QUERY]: false })
    const { rerender, container } = render(
      <AppleBackdrop
        coverSrc="OLD"
        coverWash={wash('#ff0000', '#aa0000', '#220000')}
        panelColor="#101010"
      />
    )
    const grain = container.querySelector('.lyrics-apple-backdrop-grain') as HTMLElement | null
    expect(grain).not.toBeNull()
    expect(grain?.style.backgroundImage).toContain('data:image/png;base64,')
    expect(container.querySelectorAll('.lyrics-apple-backdrop-grain')).toHaveLength(1)
    expect(grain?.previousElementSibling?.className).toBe('lyrics-apple-backdrop-vignette')

    rerender(
      <AppleBackdrop
        coverSrc="NEW"
        coverWash={wash('#0000ff', '#0000aa', '#000022')}
        panelColor="#101010"
      />
    )
    expect(container.querySelectorAll('.lyrics-apple-backdrop-scene')).toHaveLength(2)
    expect(container.querySelectorAll('.lyrics-apple-backdrop-grain')).toHaveLength(1)

    act(() => {
      media.setMatches(REDUCED_MOTION_QUERY, true)
    })
    expect(container.querySelectorAll('.lyrics-apple-backdrop-scene')).toHaveLength(1)
    expect(container.querySelectorAll('.lyrics-apple-backdrop-grain')).toHaveLength(1)
  })
})
