import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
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
})
