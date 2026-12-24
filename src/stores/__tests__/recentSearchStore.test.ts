import { describe, it, expect, beforeEach } from 'vitest'
import { useRecentSearchStore } from '../recentSearchStore'

describe('recentSearchStore', () => {
  beforeEach(() => {
    window.localStorage.clear()
    useRecentSearchStore.setState({ items: [] })
  })

  it('搜索历史已停用：不再记录任何关键词', () => {
    const { add } = useRecentSearchStore.getState()
    add('周杰伦')
    add('七里香')
    add('周杰伦')
    expect(useRecentSearchStore.getState().items).toEqual([])
    expect(window.localStorage.getItem('jlocal:recent-searches')).toBeNull()
  })

  it('删除与清空保持无副作用，不写入 localStorage', () => {
    const { add, remove, clear } = useRecentSearchStore.getState()
    add('a')
    remove('a')
    clear()
    expect(window.localStorage.getItem('jlocal:recent-searches')).toBeNull()
  })
})
