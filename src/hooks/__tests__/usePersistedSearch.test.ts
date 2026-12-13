import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { usePersistedSearch, CLEAR_SEARCH_EVENT } from '../index'

describe('usePersistedSearch', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  it('收到清空事件后应清空搜索词', () => {
    // 回归 #7：ESC 清空搜索此前直接改 DOM input.value 并派发 input 事件，
    // React 19 的 value tracker 会认为值未变化，受控组件收不到 onChange，
    // 搜索词实际没有被清空。改为事件驱动后由 hook 自己重置状态。
    const { result } = renderHook(() => usePersistedSearch('test-view'))

    act(() => result.current[1]('关键词'))
    expect(result.current[0]).toBe('关键词')

    act(() => {
      window.dispatchEvent(new Event(CLEAR_SEARCH_EVENT))
    })

    expect(result.current[0]).toBe('')
  })

  it('搜索词应持久化到 sessionStorage', () => {
    const { result } = renderHook(() => usePersistedSearch('persist-view'))
    act(() => result.current[1]('周杰伦'))
    expect(sessionStorage.getItem('search:persist-view')).toBe('周杰伦')
  })
})
