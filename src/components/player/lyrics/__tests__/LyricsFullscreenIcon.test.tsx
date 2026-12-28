import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import LyricsFullscreenIcon from '../LyricsFullscreenIcon'

function pathCoordinates(container: HTMLElement): Array<[number, number]> {
  const coords: Array<[number, number]> = []
  for (const path of Array.from(container.querySelectorAll('path'))) {
    const d = path.getAttribute('d') ?? ''
    for (const match of d.matchAll(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)) {
      coords.push([Number(match[1]), Number(match[2])])
    }
  }
  return coords
}

describe('LyricsFullscreenIcon', () => {
  it('进入全屏的两枚箭头沿左下—右上方向向外展开', () => {
    const { container } = render(<LyricsFullscreenIcon direction="enter" />)
    const coords = pathCoordinates(container)
    expect(coords.length).toBeGreaterThan(0)
    // 每个端点都落在 “/” 对角线上：x 与 y 同增同减（相对中心 12 的偏移符号相反）
    for (const [x, y] of coords) {
      expect((x - 12) * (y - 12)).toBeLessThan(0)
    }
    expect(container.querySelector('[data-lyrics-fullscreen-icon="enter"]')).toBeInTheDocument()
    // 两枚箭头内端沿对角线留出呼吸间距（中心空隙 ≥ 4.4 个 viewBox 单位）
    const xs = coords.map(([x]) => x)
    expect(
      Math.min(...xs.filter((x) => x > 12)) - Math.max(...xs.filter((x) => x < 12))
    ).toBeGreaterThan(4.39)
    expect(container.querySelector('svg')).toHaveAttribute('stroke-width', '2.2')
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(18.4, 2)
  })

  it('退出全屏的两枚箭头沿同一条左下—右上对角线向内收拢', () => {
    const { container } = render(<LyricsFullscreenIcon direction="exit" />)
    const coords = pathCoordinates(container)
    expect(coords.length).toBeGreaterThan(0)
    for (const [x, y] of coords) {
      expect((x - 12) * (y - 12)).toBeLessThan(0)
    }
    expect(container.querySelector('[data-lyrics-fullscreen-icon="exit"]')).toBeInTheDocument()
    const xs = coords.map(([x]) => x)
    expect(
      Math.min(...xs.filter((x) => x > 12)) - Math.max(...xs.filter((x) => x < 12))
    ).toBeGreaterThan(4.39)
    expect(container.querySelector('svg')).toHaveAttribute('stroke-width', '2.2')
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(18.4, 2)
  })
})
