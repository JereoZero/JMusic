import { describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '../../../../test/utils'
import { REDUCED_MOTION_QUERY } from '../../../../utils/accessibilityPreferences'
import { installMatchMediaMock } from '../../../../test/mediaQueryMock'
import AppleBackdrop from '../AppleBackdrop'

// 预模糊生成依赖 Canvas / Image 解码；测试里直接用封面标识拼出稳定的预模糊图 URL
vi.mock('../../../../utils/coverPreblur', () => ({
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

  it('封面与配色分两步到达时保留三层做嵌套淡入，不提前丢掉仍在显示的旧场景', async () => {
    const { rerender, container } = render(
      <AppleBackdrop
        coverSrc="OLD"
        coverWash={wash('#ff0000', '#aa0000', '#220000')}
        panelColor="#101010"
      />
    )
    rerender(
      <AppleBackdrop
        coverSrc="OLD"
        coverWash={wash('#00ff00', '#00aa00', '#002200')}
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
    expect(scenes).toHaveLength(3)
    expect(scenes[0].querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,OLD')
    expect(scenes[1].querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,OLD')
    expect(scenes[2].querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,NEW')
    expect(scenes[2].className).toContain('is-entering')
    // 中间片段的入场动画必须保留：后续场景入栈时若移除 is-entering，中间层会从半透明瞬间跳到 opacity:1，造成背景突跳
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

  it('连续多步更新时保留最底层旧场景直到最后一次更新后清理，避免露出深色底', async () => {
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
    expect(scenes).toHaveLength(4)
    expect(scenes[0].querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,OLD')
    expect(scenes[0].className).not.toContain('is-entering')
    expect(scenes[3].className).toContain('is-entering')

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
})
