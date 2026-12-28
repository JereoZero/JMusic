import { describe, it, expect, beforeEach } from 'vitest'
import { Activity, createElement } from 'react'
import { renderHook, act, render, screen } from '@testing-library/react'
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

  it('Activity 切换视图后只清空当前可见搜索框，隐藏视图的搜索词恢复后仍保留', () => {
    const setters: Record<string, (value: string) => void> = {}

    function SearchProbe({ scope }: { scope: string }) {
      const [value, setValue] = usePersistedSearch(scope)
      setters[scope] = setValue
      return createElement(
        'div',
        {
          'data-testid': scope,
          'data-value': value,
        },
        createElement('input', { 'data-search-input': 'true', value, readOnly: true })
      )
    }

    function SearchActivities({ localVisible }: { localVisible: boolean }) {
      return createElement(
        'div',
        null,
        createElement(Activity, {
          mode: localVisible ? 'visible' : 'hidden',
          children: createElement(SearchProbe, { scope: 'local-search' }),
        }),
        createElement(Activity, {
          mode: localVisible ? 'hidden' : 'visible',
          children: createElement(SearchProbe, { scope: 'liked-search' }),
        })
      )
    }

    const { rerender } = render(createElement(SearchActivities, { localVisible: true }))
    act(() => setters['local-search']('本地关键词'))
    expect(screen.getByTestId('local-search')).toHaveAttribute('data-value', '本地关键词')

    rerender(createElement(SearchActivities, { localVisible: false }))
    act(() => setters['liked-search']('喜欢关键词'))
    expect(screen.getByTestId('liked-search')).toHaveAttribute('data-value', '喜欢关键词')

    act(() => {
      window.dispatchEvent(new Event(CLEAR_SEARCH_EVENT))
    })
    expect(screen.getByTestId('liked-search')).toHaveAttribute('data-value', '')

    rerender(createElement(SearchActivities, { localVisible: true }))
    expect(screen.getByTestId('local-search')).toHaveAttribute('data-value', '本地关键词')

    act(() => {
      window.dispatchEvent(new Event(CLEAR_SEARCH_EVENT))
    })
    expect(screen.getByTestId('local-search')).toHaveAttribute('data-value', '')
  })
})
