import { describe, it, expect, vi } from 'vitest'
import { render, act } from '../../test/utils'
import ViewHeader from '../ViewHeader'
import { useCoverStore } from '../../stores/coverStore'

describe('ViewHeader', () => {
  it('搜索框表面色通过局部 CSS 变量参考底边栏深度', () => {
    const prevColors = useCoverStore.getState().colors
    act(() => {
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
        useCoverStore.setState({ colors: prevColors })
      })
    }
  })
})
