import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SlidingTabIndicator } from '../SlidingTabIndicator'
import { SegmentedControl } from '../albums/AlbumsGridParts'

const rects: Record<string, { left: number; top: number; width: number; height: number }> = {
  'tab-container': { left: 100, top: 50, width: 300, height: 40 },
  'tab-a': { left: 104, top: 54, width: 60, height: 32 },
  'tab-b': { left: 168, top: 54, width: 70, height: 32 },
}

function installRectMock() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    const rect = rects[this.dataset.testid ?? '']
    if (!rect) {
      return { left: 0, top: 0, width: 0, height: 0 } as DOMRect
    }
    return {
      ...rect,
      x: rect.left,
      y: rect.top,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      toJSON: () => ({}),
    } as DOMRect
  })
}

function IndicatorHarness() {
  const [active, setActive] = useState<'a' | 'b'>('a')
  return (
    <div data-testid="tab-container" style={{ position: 'relative', width: 300, height: 40 }}>
      <SlidingTabIndicator activeKey={active} background="rgb(1, 2, 3)" />
      <button
        type="button"
        data-tab-item
        data-testid="tab-a"
        aria-pressed={active === 'a'}
        onClick={() => setActive('a')}
      >
        A
      </button>
      <button
        type="button"
        data-tab-item
        data-testid="tab-b"
        aria-pressed={active === 'b'}
        onClick={() => setActive('b')}
      >
        B
      </button>
    </div>
  )
}

function SegmentedHarness() {
  const [value, setValue] = useState<'albums' | 'artists'>('artists')
  return (
    <SegmentedControl
      options={[
        { key: 'albums', label: '专辑' },
        { key: 'artists', label: '歌手' },
      ]}
      value={value}
      onChange={setValue}
      primaryColor="#123456"
      ariaLabel="浏览方式"
    />
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('SlidingTabIndicator / SegmentedControl', () => {
  it('按激活项布局矩形定位并随选中项平滑更新', () => {
    installRectMock()
    render(<IndicatorHarness />)
    const indicator = document.querySelector<HTMLElement>('.sliding-tab-indicator')!
    expect(indicator).not.toBeNull()
    expect(indicator).toHaveAttribute('data-ready', 'true')
    expect(indicator.style.transform).toBe('translate3d(4px, 4px, 0px)')
    expect(indicator.style.width).toBe('60px')
    expect(indicator.style.height).toBe('32px')
    expect(indicator.style.background).toBe('rgb(1, 2, 3)')

    fireEvent.click(screen.getByRole('button', { name: 'B' }))
    expect(screen.getByRole('button', { name: 'B' })).toHaveAttribute('aria-pressed', 'true')
    expect(indicator.style.transform).toBe('translate3d(68px, 4px, 0px)')
    expect(indicator.style.width).toBe('70px')
  })

  it('分段控件用共享指示器承载选中底色，按钮自身不再瞬切背景', () => {
    installRectMock()
    render(<SegmentedHarness />)
    const group = screen.getByRole('group', { name: '浏览方式' })
    const indicator = group.querySelector<HTMLElement>('.sliding-tab-indicator')
    expect(indicator).not.toBeNull()
    expect(indicator?.style.background).toContain('--primary-container')

    const albums = screen.getByRole('button', { name: '专辑' })
    const artists = screen.getByRole('button', { name: '歌手' })
    expect(albums).toHaveAttribute('data-tab-item')
    expect(albums).toHaveAttribute('aria-pressed', 'false')
    expect(artists).toHaveAttribute('aria-pressed', 'true')
    expect(artists.style.backgroundColor).toBe('')

    fireEvent.click(albums)
    expect(albums).toHaveAttribute('aria-pressed', 'true')
    expect(albums.style.backgroundColor).toBe('')
    expect(albums).toHaveStyle({ color: '#123456' })
  })
})
