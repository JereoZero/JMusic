import { toast } from 'sonner'
import { useLibraryStore } from '../stores/libraryStore'
import { setSongsLiked, addSongsToPlaylist } from './songActions'

/** 弹窗「加入我喜欢」：已收藏不重复写库，只给提示。 */
export async function addLikedSongWithToast(path: string): Promise<void> {
  try {
    if (useLibraryStore.getState().likedPaths.has(path)) {
      toast('这首歌已在「我喜欢」中', { duration: 1800 })
      return
    }
    await setSongsLiked([path], true, { silent: true })
    toast.success('已添加到「我喜欢」')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '添加到喜欢失败')
  }
}

/** 弹窗「加入歌单」：按实际新增数量给出 0 首 / 成功提示。 */
export async function addSongToPlaylistByIdWithToast(
  path: string,
  playlistId: string,
  playlistName: string
): Promise<void> {
  try {
    const added = await addSongsToPlaylist(playlistId, [path])
    if (added === 0) {
      toast(`这首歌已在歌单「${playlistName}」中`, { duration: 1800 })
      return
    }
    toast.success(`已添加到歌单「${playlistName}」`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '添加失败')
  }
}
