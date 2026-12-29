import type { ViewType } from '../types'

export type DetailCapableView = 'albums' | 'playlists'

const detailOpenState: Record<DetailCapableView, boolean> = {
  albums: false,
  playlists: false,
}

/** 记录专辑 / 歌单视图当前是否停留在二级详情（跨常驻视图隐藏保留，用于方向判断） */
export function setViewDetailOpen(view: DetailCapableView, open: boolean): void {
  detailOpenState[view] = open
}

export function isDetailCapableView(view: ViewType): view is DetailCapableView {
  return view === 'albums' || view === 'playlists'
}

export function isViewDetailOpen(view: ViewType): boolean {
  return isDetailCapableView(view) ? detailOpenState[view] : false
}

export function resetViewDetailOpen(): void {
  detailOpenState.albums = false
  detailOpenState.playlists = false
}
