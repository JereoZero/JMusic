import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistStore } from '../stores/playlistStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import type { AnchorRect } from './anchor'
import type { PlaylistSummary } from '../types'

/**
 * 歌曲常用动作统一入口（songActions）。
 *
 * 本模块只是现有 store 动作的薄封装：不复制业务逻辑，不新增 / 删除功能。
 * 乐观更新、失败回滚、toast 反馈、操作日志、「喜欢自动恢复隐藏」等副作用
 * 全部保留在对应 store 内；这里只负责统一命名、转发参数，保证各调用点
 * （右键菜单、mini 菜单 / 弹窗、底栏、隐藏页、歌词页）走同一套动作入口。
 */

/** 新建歌单并加入歌曲的结果 */
export interface CreatePlaylistResult {
  playlist: PlaylistSummary
  /** 实际新增到歌单的歌曲数量；0 表示已在歌单中 */
  added: number
}

/**
 * 切换单首歌曲的喜欢状态。
 *
 * `unhideWhenLiked` 默认 `true`：隐藏歌曲点喜欢时一并取消隐藏，
 * 否则「我喜欢」列表（过滤隐藏歌）里看不到它；对未隐藏歌曲无影响。
 * 与原 `libraryStore.toggleLike(path, unhideWhenLiked)` 语义完全一致。
 */
export function toggleSongLike(path: string, unhideWhenLiked = true): Promise<void> {
  return useLibraryStore.getState().toggleLike(path, unhideWhenLiked)
}

/**
 * 批量设置喜欢 / 取消喜欢。
 *
 * `options.silent` 透传给批量动作，跳过成功 toast；参数与原
 * `libraryStore.batchToggleLike(paths, liked, options)` 一致。
 */
export function setSongsLiked(
  paths: string[],
  liked: boolean,
  options?: { silent?: boolean }
): Promise<void> {
  const state = useLibraryStore.getState()
  return options === undefined
    ? state.batchToggleLike(paths, liked)
    : state.batchToggleLike(paths, liked, options)
}

/**
 * 切换单首歌曲的隐藏 / 恢复状态。
 *
 * `shouldRemoveLike` 默认 `false`：隐藏时不连带取消喜欢；
 * 与原 `libraryStore.toggleHidden(path, shouldRemoveLike)` 语义一致。
 */
export function toggleSongHidden(path: string, shouldRemoveLike?: boolean): Promise<void> {
  const state = useLibraryStore.getState()
  return shouldRemoveLike === undefined
    ? state.toggleHidden(path)
    : state.toggleHidden(path, shouldRemoveLike)
}

/** 批量设置隐藏 / 恢复，与原 `libraryStore.batchToggleHidden(paths, hidden)` 一致。 */
export function setSongsHidden(paths: string[], hidden: boolean): Promise<void> {
  return useLibraryStore.getState().batchToggleHidden(paths, hidden)
}

/**
 * 把歌曲加入指定歌单，返回实际新增数量（0 表示这些歌曲已在歌单中）。
 * 具体 toast / 错误反馈由调用方按场景处理，store 内部副作用保持不变。
 */
export function addSongsToPlaylist(playlistId: string, paths: string[]): Promise<number> {
  return usePlaylistStore.getState().addSongsToPlaylist(playlistId, paths)
}

/**
 * 打开「加入歌单」选择浮层（复用歌单对话框状态）。
 * `startCreating` 为 true 时直接进入新建歌单表单。
 */
export function openAddSongsDialog(
  paths: string[],
  anchor?: AnchorRect,
  startCreating?: boolean
): void {
  const state = usePlaylistDialogStore.getState()
  if (anchor === undefined) {
    state.openAdd(paths)
  } else if (startCreating === undefined) {
    state.openAdd(paths, anchor)
  } else {
    state.openAdd(paths, anchor, startCreating)
  }
}

/** 新建歌单并把歌曲加入，返回新建歌单与实际新增数量；toast / 错误反馈由调用方处理。 */
export async function createPlaylistAndAddSongs(
  name: string,
  paths: string[]
): Promise<CreatePlaylistResult> {
  const playlist = await usePlaylistStore.getState().createPlaylist(name)
  const added = await usePlaylistStore.getState().addSongsToPlaylist(playlist.id, paths)
  return { playlist, added }
}
