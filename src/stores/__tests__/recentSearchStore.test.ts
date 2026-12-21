import { describe, it, expect, beforeEach } from 'vitest'
import { useRecentSearchStore } from '../recentSearchStore'

describe('recentSearchStore', () => {
  beforeEach(() => {
    window.localStorage.clear()
    useRecentSearchStore.setState({ items: [] })
  })

  it('记录搜索：去重且最新在前', () => {
    const { add } = useRecentSearchStore.getState()
    add('周杰伦')
    add('七里香')
    add('周杰伦')
    expect(useRecentSearchStore.getState().items).toEqual(['周杰伦', '七里香'])
  })

  it('空白搜索不记录，最多保留 8 条', () => {
    const { add } = useRecentSearchStore.getState()
    add('   ')
    for (let i = 0; i < 10; i++) add(`关键词 ${i}`)
    const items = useRecentSearchStore.getState().items
    expect(items).toHaveLength(8)
    expect(items[0]).toBe('关键词 9')
    expect(items).not.toContain('关键词 0')
  })

  it('删除与清空同步持久化到 localStorage', () => {
    const { add, remove, clear } = useRecentSearchStore.getState()
    add('a')
    add('b')
    remove('a')
    expect(JSON.parse(window.localStorage.getItem('jlocal:recent-searches') || '[]')).toEqual(['b'])
    clear()
    expect(JSON.parse(window.localStorage.getItem('jlocal:recent-searches') || '[]')).toEqual([])
  })
})
