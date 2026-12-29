/** Aura Mini 无当前歌曲时的最小空状态入口。 */
export type AuraMiniEmptyActionKind = 'choose-folder' | 'play-local'

export function resolveAuraMiniEmptyActionKind(input: {
  hasCurrentSong: boolean
  libraryLoading: boolean
  songCount: number
}): AuraMiniEmptyActionKind | null {
  if (input.hasCurrentSong || input.libraryLoading) return null
  return input.songCount > 0 ? 'play-local' : 'choose-folder'
}
