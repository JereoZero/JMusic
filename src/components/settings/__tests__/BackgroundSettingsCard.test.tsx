import { describe, it, expect, afterEach } from 'vitest'
import { act, render } from '../../../test/utils'
import BackgroundSettingsCard from '../BackgroundSettingsCard'
import { useBackgroundStore, DEFAULT_HIDDEN_FEATURES } from '../../../stores/backgroundStore'
import { useCoverStore } from '../../../stores/coverStore'
import { NULL_COLORS } from '../../../utils/coverColors'

const COLORS_A = {
  ...NULL_COLORS,
  main: '#102030',
  sidebar: '#111111',
  playerBar: '#121212',
  accent: '#ff3355',
  lyrics: '#223344',
}

afterEach(() => {
  act(() => {
    useCoverStore.setState({
      path: null,
      cover: null,
      xlargeCover: null,
      colors: NULL_COLORS,
      colorsPath: null,
      isLoading: false,
    })
    useBackgroundStore.setState({
      mode: 'gradient-1',
      hiddenFeatures: { ...DEFAULT_HIDDEN_FEATURES },
    })
  })
})

describe('BackgroundSettingsCard 主题预览', () => {
  it('切歌取色 pending 期间继续使用上一首配色，不闪回默认蓝', () => {
    useBackgroundStore.setState({ mode: 'gradient-2' })
    useCoverStore.setState({ path: '/music/a.flac', colorsPath: '/music/a.flac', colors: COLORS_A })
    const { container } = render(<BackgroundSettingsCard />)
    const card = container.querySelector('button[aria-label="主题：渐变 · 渐变 1"]') as HTMLElement
    const preview = card.querySelector('.h-full.w-full') as HTMLElement
    const before = preview.style.backgroundImage
    expect(before).not.toBe('')

    act(() => {
      useCoverStore.setState({
        path: '/music/b.flac',
        colors: NULL_COLORS,
        colorsPath: null,
        isLoading: true,
      })
    })

    expect(card.querySelector('.h-full.w-full')).toBe(preview)
    expect(preview.style.backgroundImage).toBe(before)
  })
})
