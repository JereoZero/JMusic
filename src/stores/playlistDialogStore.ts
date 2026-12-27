import { create } from 'zustand'
import type { PlaylistSummary } from '../types'
import type { AnchorRect } from '../utils/anchor'

/**
 * 歌单相关弹层的全局状态（挂载一次即可编程式唤起）：
 * - create：新建歌单
 * - rename：重命名歌单
 * - cover：切换歌单封面（从歌单内选一首歌作为封面）
 * - add：把指定歌曲加入某个歌单（列表选择 + 可现场新建）
 * - addSongs：往指定歌单挑选曲库歌曲加入
 *
 * `add` / `addSongs` 统一由 `PlaylistPickerPopover` 渲染成贴按钮的小浮层（无全屏遮罩）；
 * 没有 anchor 时浮层退化为视口中央的小面板，依然不会压暗其他区域。
 */
export type PlaylistDialogState =
  | { kind: 'create' }
  | { kind: 'rename'; playlist: PlaylistSummary }
  | { kind: 'cover'; playlist: PlaylistSummary }
  | {
      kind: 'add'
      paths: string[]
      anchor?: AnchorRect
      startCreating?: boolean
      /** 来源上下文（如「专辑《黑马》」），用于添加成功后的提示文案 */
      sourceLabel?: string
    }
  | { kind: 'addSongs'; playlistId: string; playlistName: string; anchor?: AnchorRect }
  | null

interface PlaylistDialogStore {
  dialog: PlaylistDialogState
  openCreate: () => void
  openRename: (playlist: PlaylistSummary) => void
  openCover: (playlist: PlaylistSummary) => void
  openAdd: (
    paths: string[],
    anchor?: AnchorRect,
    startCreating?: boolean,
    sourceLabel?: string
  ) => void
  openAddSongs: (playlistId: string, playlistName: string, anchor?: AnchorRect) => void
  close: () => void
}

export const usePlaylistDialogStore = create<PlaylistDialogStore>((set) => ({
  dialog: null,
  openCreate: () => set({ dialog: { kind: 'create' } }),
  openRename: (playlist) => set({ dialog: { kind: 'rename', playlist } }),
  openCover: (playlist) => set({ dialog: { kind: 'cover', playlist } }),
  openAdd: (paths, anchor, startCreating, sourceLabel) => {
    if (paths.length === 0) return
    set({
      dialog: {
        kind: 'add',
        paths,
        anchor,
        ...(startCreating ? { startCreating: true } : {}),
        ...(sourceLabel ? { sourceLabel } : {}),
      },
    })
  },
  openAddSongs: (playlistId, playlistName, anchor) =>
    set({ dialog: { kind: 'addSongs', playlistId, playlistName, anchor } }),
  close: () => set({ dialog: null }),
}))
