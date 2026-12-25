import { create } from 'zustand'
import { removeStorageItem } from '../utils/storage'

/**
 * 搜索历史已停用：用户要求不再保存任何最近搜索。
 * 保留这套无副作用的接口，避免其他模块引用时出错；启动时同时清掉旧版本残留。
 */
const LEGACY_STORAGE_KEY = 'jlocal:recent-searches'

removeStorageItem('local', LEGACY_STORAGE_KEY)

interface RecentSearchStore {
  items: string[]
  add: (query: string) => void
  remove: (query: string) => void
  clear: () => void
}

export const useRecentSearchStore = create<RecentSearchStore>(() => ({
  items: [],
  add: () => {},
  remove: () => {},
  clear: () => {},
}))
