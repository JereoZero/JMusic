import { create } from 'zustand'

const STORAGE_KEY = 'jlocal:recent-searches'
const MAX_RECENT_SEARCHES = 8

function loadRecentSearches(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, MAX_RECENT_SEARCHES)
  } catch {
    return []
  }
}

function persist(items: string[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
  } catch {
    // 无痕 / 配额满时忽略持久化失败
  }
}

interface RecentSearchStore {
  items: string[]
  /** 记录一次搜索（去重、最新在前、最多 8 条） */
  add: (query: string) => void
  remove: (query: string) => void
  clear: () => void
}

export const useRecentSearchStore = create<RecentSearchStore>((set, get) => ({
  items: loadRecentSearches(),

  add: (rawQuery) => {
    const query = rawQuery.trim().replace(/\s+/g, ' ').slice(0, 80)
    if (!query) return
    const lowered = query.toLowerCase()
    const next = [query, ...get().items.filter((item) => item.toLowerCase() !== lowered)].slice(
      0,
      MAX_RECENT_SEARCHES
    )
    persist(next)
    set({ items: next })
  },

  remove: (query) => {
    const next = get().items.filter((item) => item !== query)
    persist(next)
    set({ items: next })
  },

  clear: () => {
    persist([])
    set({ items: [] })
  },
}))
