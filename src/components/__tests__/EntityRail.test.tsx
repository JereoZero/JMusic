import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '../../test/utils'
import EntityRail from '../EntityRail'

const ITEMS = Array.from({ length: 30 }, (_, i) => ({ key: `k${i}`, label: `条目 ${i}` }))

describe('EntityRail 二级菜单', () => {
  beforeEach(() => {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
  })

  it('只渲染视口附近条目，并把选中项滚动到视口内', () => {
    const { container } = render(
      <EntityRail
        items={ITEMS}
        selectedKey="k20"
        getKey={(item) => item.key}
        getLabel={(item) => item.label}
        onSelect={() => {}}
        renderCover={() => <span />}
        ariaLabel="测试二级菜单"
        switchLabel="测试"
      />
    )

    expect(screen.getByRole('navigation', { name: '测试二级菜单' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '切换到测试 条目 20' })).toHaveAttribute(
      'aria-current',
      'true'
    )
    // 30 项全部挂载会超出虚拟滚动窗口，只应渲染一小部分
    expect(container.querySelectorAll('[data-rail-key]').length).toBeLessThan(30)
    const scroll = container.querySelector('[data-entity-rail-scroll]') as HTMLElement
    expect(scroll.scrollTop).toBeGreaterThan(0)
  })

  it('静止状态未占满视口时隐藏滚动条占位，条目超出视口时才显示', () => {
    const small = Array.from({ length: 4 }, (_, i) => ({ key: `k${i}`, label: `条目 ${i}` }))
    const { container, rerender } = render(
      <EntityRail
        items={small}
        selectedKey="k0"
        getKey={(item) => item.key}
        getLabel={(item) => item.label}
        onSelect={() => {}}
        renderCover={() => <span />}
        ariaLabel="测试二级菜单"
        switchLabel="测试"
      />
    )
    let scroll = container.querySelector('[data-entity-rail-scroll]') as HTMLElement
    // 4 项 × 86 + 选中项加高 20 + 上下留白 16 = 380，小于 600 视口高度 → 不显示滚动条
    expect(scroll).toHaveAttribute('data-rail-scrollbar', 'hidden')
    expect(container.querySelector('[data-rail-scroll-thumb]')).toBeNull()

    rerender(
      <EntityRail
        items={ITEMS}
        selectedKey="k0"
        getKey={(item) => item.key}
        getLabel={(item) => item.label}
        onSelect={() => {}}
        renderCover={() => <span />}
        ariaLabel="测试二级菜单"
        switchLabel="测试"
      />
    )
    scroll = container.querySelector('[data-entity-rail-scroll]') as HTMLElement
    // 30 项明显超出视口 → 保留滚动条
    expect(scroll).toHaveAttribute('data-rail-scrollbar', 'visible')
    expect(container.querySelector('[data-rail-scroll-thumb]')).not.toBeNull()
  })

  it('滚动时悬浮滚动条强调并随进度移动，停止 650ms 后退出滚动态', async () => {
    const { container } = render(
      <EntityRail
        items={ITEMS}
        selectedKey="k0"
        getKey={(item) => item.key}
        getLabel={(item) => item.label}
        onSelect={() => {}}
        renderCover={() => <span />}
        ariaLabel="测试二级菜单"
        switchLabel="测试"
      />
    )
    const nav = screen.getByRole('navigation', { name: '测试二级菜单' })
    const scroll = container.querySelector('[data-entity-rail-scroll]') as HTMLElement
    const thumb = container.querySelector('[data-rail-scroll-thumb]') as HTMLElement
    expect(nav).toHaveAttribute('data-rail-scrolling', 'false')
    expect(parseFloat(thumb.style.height)).toBeGreaterThan(28)

    scroll.scrollTop = 600
    fireEvent.scroll(scroll)

    expect(nav).toHaveAttribute('data-rail-scrolling', 'true')
    await waitFor(() => {
      expect(thumb.style.transform).not.toBe('translateY(0px)')
    })
    await waitFor(
      () => {
        expect(nav).toHaveAttribute('data-rail-scrolling', 'false')
      },
      { timeout: 2000, interval: 50 }
    )
  })

  it('新挂载条目直接写入封面布局尺寸：选中 68px、未选中 52px', () => {
    const { container } = render(
      <EntityRail
        items={ITEMS}
        selectedKey="k0"
        getKey={(item) => item.key}
        getLabel={(item) => item.label}
        onSelect={() => {}}
        renderCover={() => <span />}
        ariaLabel="测试二级菜单"
        switchLabel="测试"
      />
    )

    const active = container.querySelector('[data-rail-key="k0"]') as HTMLElement
    const idle = container.querySelector('[data-rail-key="k1"]') as HTMLElement
    expect(active.style.getPropertyValue('--rail-cover-size')).toBe('68px')
    expect(idle.style.getPropertyValue('--rail-cover-size')).toBe('52px')
  })

  it('点击条目触发切换回调', () => {
    const onSelect = vi.fn()
    render(
      <EntityRail
        items={ITEMS}
        selectedKey="k0"
        getKey={(item) => item.key}
        getLabel={(item) => item.label}
        onSelect={onSelect}
        renderCover={() => <span />}
        ariaLabel="测试二级菜单"
        switchLabel="测试"
      />
    )
    fireEvent.click(screen.getByRole('button', { name: '切换到测试 条目 2' }))
    expect(onSelect).toHaveBeenCalledWith(ITEMS[2])
  })

  it('搜索词过滤二级菜单条目，可定位到其他歌手 / 专辑', () => {
    render(
      <EntityRail
        items={ITEMS}
        selectedKey="k0"
        getKey={(item) => item.key}
        getLabel={(item) => item.label}
        onSelect={() => {}}
        renderCover={() => <span />}
        query="条目 20"
        ariaLabel="测试二级菜单"
        switchLabel="测试"
      />
    )
    expect(screen.getByRole('button', { name: '切换到测试 条目 20' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '切换到测试 条目 2' })).not.toBeInTheDocument()
  })

  it('名称位于封面下方，选中封面用大尺寸，未选中保持小尺寸，并给正在播放实体加小标记', () => {
    render(
      <EntityRail
        items={ITEMS}
        selectedKey="k0"
        playingKeys={['k2']}
        getKey={(item) => item.key}
        getLabel={(item) => item.label}
        onSelect={() => {}}
        renderCover={(_, active) => (
          <span data-testid="cover" data-cover-active={active ? 'true' : undefined} />
        )}
        ariaLabel="测试二级菜单"
        switchLabel="测试"
      />
    )
    const selected = screen.getByRole('button', { name: '切换到测试 条目 0' })
    expect(selected.className).toContain('flex-col')
    const selectedCover = selected.querySelector('[data-rail-cover]') as HTMLElement
    expect(selectedCover).toHaveAttribute('data-rail-size', 'active')
    expect(selectedCover.className).toContain('h-[68px]')
    expect(selectedCover.className).toContain('w-[68px]')
    expect(selectedCover.querySelector('[data-cover-active]')).toHaveAttribute(
      'data-cover-active',
      'true'
    )
    const playing = screen.getByRole('button', { name: '切换到测试 条目 2' })
    expect(playing).toHaveAttribute('data-rail-playing', 'true')
    expect(playing.querySelector('[data-rail-playing-marker]')).not.toBeNull()
    const idleCover = playing.querySelector('[data-rail-cover]') as HTMLElement
    expect(idleCover).toHaveAttribute('data-rail-size', 'idle')
    expect(idleCover.className).toContain('h-[52px]')
    expect(idleCover.className).toContain('w-[52px]')
    expect(idleCover.querySelector('[data-cover-active]')).toBeNull()
  })

  it('指针悬停时逐帧放大目标封面并推开相邻条目，离开后收回', async () => {
    const { container } = render(
      <EntityRail
        items={ITEMS}
        selectedKey="k0"
        getKey={(item) => item.key}
        getLabel={(item) => item.label}
        onSelect={() => {}}
        renderCover={() => <span />}
        ariaLabel="测试二级菜单"
        switchLabel="测试"
      />
    )
    const scroll = container.querySelector('[data-entity-rail-scroll]') as HTMLElement
    const item0 = container.querySelector('[data-rail-key="k0"]') as HTMLElement
    const item1 = container.querySelector('[data-rail-key="k1"]') as HTMLElement
    // 视口顶部为 0：k1 封面中心约在 114 + 34 = 148px
    fireEvent.pointerEnter(scroll)
    fireEvent.pointerMove(scroll, { clientY: 148 })

    await vi.waitFor(
      () => {
        const size = parseFloat(item1.style.getPropertyValue('--rail-cover-size'))
        expect(size).toBeGreaterThan(60)
        expect(size).toBeLessThanOrEqual(110)
        expect(parseFloat(item0.style.getPropertyValue('--rail-shift-y'))).not.toBe(0)
      },
      { timeout: 1200, interval: 30 }
    )

    fireEvent.pointerLeave(scroll)
    await vi.waitFor(
      () => {
        expect(item1.style.getPropertyValue('--rail-cover-size')).toBe('52px')
      },
      { timeout: 1800, interval: 40 }
    )
  })

  it('可见窗口（含 overscan）变化时通知上层，供批量预取 rail 封面', () => {
    const onVisibleItemsChange = vi.fn()
    render(
      <EntityRail
        items={ITEMS}
        selectedKey="k0"
        getKey={(item) => item.key}
        getLabel={(item) => item.label}
        onSelect={() => {}}
        onVisibleItemsChange={onVisibleItemsChange}
        renderCover={() => <span />}
        ariaLabel="测试二级菜单"
        switchLabel="测试"
      />
    )
    expect(onVisibleItemsChange).toHaveBeenCalled()
    const calls = onVisibleItemsChange.mock.calls
    const lastCall = calls[calls.length - 1]?.[0] as Array<{ key: string }> | undefined
    const visibleKeys = lastCall?.map((item) => item.key) ?? []
    expect(visibleKeys).toContain('k0')
    expect(visibleKeys).toContain('k5')
    expect(visibleKeys).not.toContain('k29')
  })

  it('点击条目触发选中弹性反馈类，并调用切换回调', () => {
    const onSelect = vi.fn()
    render(
      <EntityRail
        items={ITEMS}
        selectedKey="k0"
        getKey={(item) => item.key}
        getLabel={(item) => item.label}
        onSelect={onSelect}
        renderCover={() => <span />}
        ariaLabel="测试二级菜单"
        switchLabel="测试"
      />
    )
    const target = screen.getByRole('button', { name: '切换到测试 条目 2' })
    fireEvent.click(target)
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(target.className).toContain('entity-rail-item-selection-pop')
  })
})
