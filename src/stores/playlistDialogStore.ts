import { create } from 'zustand'
import type { PlaylistSummary } from '../types'
import type { AnchorRect } from '../utils/anchor'

/**
 * 歌单相关弹层的全局状态（挂载一次即可编程式唤起）：
 * - create：新建歌单
 * - rename：重命名歌单
 * - add：把指定歌曲加入某个歌单（列表选择 + 可现场新建）
 * - addSongs：往指定歌单挑选曲库歌曲加入
 *
 * `add` 带 `anchor` 时渲染成贴着按钮的小浮层（`PlaylistPickerPopover`），
 * 不带时退化为居中弹窗（`PlaylistDialogs`）。
 */
export type PlaylistDialogState =
  | { kind: 'create' }
  | { kind: 'rename'; playlist: PlaylistSummary }
  | { kind: 'add'; paths: string[]; anchor?: AnchorRect }
  | { kind: 'addSongs'; playlistId: string; playlistName: string }
  | null

interface PlaylistDialogStore {
  dialog: PlaylistDialogState
  openCreate: () => void
  openRename: (playlist: PlaylistSummary) => void
  openAdd: (paths: string[], anchor?: AnchorRect) => void
  openAddSongs: (playlistId: string, playlistName: string) => void
  close: () => void
}

export const usePlaylistDialogStore = create<PlaylistDialogStore>((set) => ({
  dialog: null,
  openCreate: () => set({ dialog: { kind: 'create' } }),
  openRename: (playlist) => set({ dialog: { kind: 'rename', playlist } }),
  openAdd: (paths, anchor) => {
    if (paths.length === 0) return
    set({ dialog: { kind: 'add', paths, anchor } })
  },
  openAddSongs: (playlistId, playlistName) =>
    set({ dialog: { kind: 'addSongs', playlistId, playlistName } }),
  close: () => set({ dialog: null }),
}))
