import { create } from 'zustand'
import type { ViewType } from '../types'

/** 跨视图跳转目标：专辑详情 / 歌手详情 / 歌单详情 / 顶层视图 */
export type EntityNavTarget =
  | { type: 'album'; key: string; locateCurrent?: boolean }
  | { type: 'artist'; key: string; locateCurrent?: boolean }
  | { type: 'playlist'; id: string; locateCurrent?: boolean }
  | { type: 'view'; view: ViewType; locateCurrent?: boolean }
  | { type: 'browse'; mode: 'albums' | 'artists' }

interface EntityNavState {
  /** 待处理的跳转请求；被 AlbumsView 消费后清空 */
  request: EntityNavTarget | null
  /** 请求跳转到某个专辑 / 歌手详情（由 App 切到专辑视图，AlbumsView 打开详情） */
  navigate: (target: EntityNavTarget) => void
  consume: () => void
}

/**
 * 列表行内「专辑名 / 歌手名」跳转的全局通道。
 *
 * 走 store 而不是逐层透传 props，与 playlistDialogStore / songMenuStore 一致：
 * SongItem 在任何列表里都能直接发起跳转，不需要 SongList 和各个 View 层层加参数。
 */
export const useEntityNavStore = create<EntityNavState>((set) => ({
  request: null,
  navigate: (request) => set({ request }),
  consume: () => set({ request: null }),
}))
