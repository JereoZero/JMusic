export interface SongListColumnConfig {
  showLike: boolean
  showHide: boolean
  /** 每行显示「加入歌单」按钮列 */
  showAddToPlaylist?: boolean
  /** 歌单详情：每行显示「从歌单移除」按钮列 */
  showRemove?: boolean
}

export function getSongListGridColumns({
  showLike,
  showHide,
  showAddToPlaylist,
  showRemove,
}: SongListColumnConfig): string {
  const columns = ['40px', '1fr', '128px']
  if (showAddToPlaylist) columns.push('40px')
  if (showLike) columns.push('40px')
  if (showHide) columns.push('40px')
  if (showRemove) columns.push('40px')
  columns.push('64px')
  return columns.join(' ')
}
