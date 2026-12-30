import { describe, it, expect, vi } from 'vitest'
import { render, act, fireEvent, waitFor } from '../../test/utils'
import ViewHeader from '../ViewHeader'
import { useCoverStore } from '../../stores/coverStore'
import { useBackgroundStore } from '../../stores/backgroundStore'
import { ViewActiveContext } from '../../app/viewActivity'

describe('ViewHeader', () => {
  it('平面主题下搜索框通过局部 CSS 变量参考底边栏深度', () => {
    const prevColors = useCoverStore.getState().colors
    const prevMode = useBackgroundStore.getState().mode
    const prevGlass = useBackgroundStore.getState().glass
    act(() => {
      useBackgroundStore.setState({ mode: 'plane-1', glass: false })
      useCoverStore.setState({ colors: { ...prevColors, playerBar: '#18120f' } })
    })
    try {
      const { getByLabelText } = render(
        <ViewHeader title="歌曲" searchValue="" onSearchChange={vi.fn()} />
      )
      const input = getByLabelText('搜索歌曲')
      const wrapper = input.parentElement as HTMLElement
      expect(wrapper.style.getPropertyValue('--surface-2')).toBe('#18120f')
      expect(wrapper.style.getPropertyValue('--surface-3')).not.toBe('')
      expect(wrapper.style.getPropertyValue('--surface-3')).not.toBe('#18120f')
    } finally {
      act(() => {
        useBackgroundStore.setState({ mode: prevMode, glass: prevGlass })
        useCoverStore.setState({ colors: prevColors })
      })
    }
  })

  it('聚焦空搜索框时不再弹出「最近搜索」浮层', () => {
    const { getByLabelText, queryByRole } = render(
      <ViewHeader title="歌曲" searchValue="" onSearchChange={vi.fn()} />
    )
    const input = getByLabelText('搜索歌曲')
    fireEvent.focus(input)
    expect(queryByRole('listbox', { name: '最近搜索' })).not.toBeInTheDocument()
  })

  it('渐变 / 模糊主题下不再写死平面内联色，由主题壳层 CSS 变量接管', () => {
    const prevColors = useCoverStore.getState().colors
    act(() => {
      useBackgroundStore.setState({ mode: 'blur-2', glass: false })
      useCoverStore.setState({ colors: { ...prevColors, playerBar: '#18120f' } })
    })
    try {
      const { getByLabelText } = render(
        <ViewHeader title="歌曲" searchValue="" onSearchChange={vi.fn()} />
      )
      const wrapper = getByLabelText('搜索歌曲').parentElement as HTMLElement
      expect(wrapper.style.getPropertyValue('--surface-2')).toBe('')
      expect(wrapper.style.getPropertyValue('--surface-3')).toBe('')
    } finally {
      act(() => {
        useCoverStore.setState({ colors: prevColors })
      })
    }
  })

  it('leadingActions（如播放全部）与标题同处左侧，右侧工具组不包含它', () => {
    const { getByRole, getByTestId, container } = render(
      <ViewHeader
        title="我喜欢"
        count={47}
        searchValue=""
        onSearchChange={vi.fn()}
        onLocateCurrent={vi.fn()}
        leadingActions={<button type="button">播放全部</button>}
      />
    )
    const playAll = getByRole('button', { name: '播放全部' })
    const leading = getByTestId('view-header-leading-actions')
    const header = container.querySelector('.view-header') as HTMLElement
    const [left, right] = Array.from(header.children) as HTMLElement[]
    expect(playAll).toBeInTheDocument()
    expect(leading).toContainElement(playAll)
    expect(left).toContainElement(playAll)
    expect(right).not.toContainElement(playAll)
    expect(getByRole('heading', { name: '我喜欢' })).toHaveClass('view-header-title')
  })

  it('标题、计数与左右工具组提供 Windows 顶栏底部基线样式所需的类名', () => {
    const { getByTestId, container } = render(
      <ViewHeader
        title="歌单"
        count={4}
        countUnit="个"
        searchValue=""
        onSearchChange={vi.fn()}
        onLocateCurrent={vi.fn()}
      />
    )
    const header = container.querySelector('.view-header') as HTMLElement
    const left = header.querySelector('.view-header-left') as HTMLElement
    const right = header.querySelector('.view-header-right') as HTMLElement
    const titleGroup = header.querySelector('.view-header-title-group') as HTMLElement
    const count = getByTestId('view-header-count')
    expect(left).not.toBeNull()
    expect(right).not.toBeNull()
    expect(titleGroup).toContainElement(count)
    expect(count).toHaveClass('view-header-count')
  })

  it('搜索框仅用视图激活标记暴露给全局热键，不写死重复 id；隐藏视图不暴露', () => {
    const { getByLabelText, rerender } = render(
      <ViewHeader title="歌曲" searchValue="" onSearchChange={vi.fn()} />
    )
    const activeInput = getByLabelText('搜索歌曲')
    expect(activeInput).not.toHaveAttribute('id')
    expect(activeInput).toHaveAttribute('data-search-input', 'true')

    rerender(
      <ViewActiveContext.Provider value={false}>
        <ViewHeader title="歌曲" searchValue="" onSearchChange={vi.fn()} />
      </ViewActiveContext.Provider>
    )
    const hiddenInput = getByLabelText('搜索歌曲')
    expect(hiddenInput).not.toHaveAttribute('id')
    expect(hiddenInput).not.toHaveAttribute('data-search-input')
  })

  it('清空搜索按钮挂载时淡入，清空后保留 closing 态再卸载', async () => {
    const { getByLabelText, queryByLabelText, rerender } = render(
      <ViewHeader title="歌曲" searchValue="晴天" onSearchChange={vi.fn()} />
    )
    const clear = getByLabelText('清空搜索')
    expect(clear).toHaveClass('clear-control-pop')
    expect(clear).toHaveAttribute('data-state', 'open')

    rerender(<ViewHeader title="歌曲" searchValue="" onSearchChange={vi.fn()} />)
    expect(getByLabelText('清空搜索')).toHaveAttribute('data-state', 'closing')
    await waitFor(
      () => {
        expect(queryByLabelText('清空搜索')).not.toBeInTheDocument()
      },
      { timeout: 500 }
    )
  })
})
