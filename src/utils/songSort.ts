/**
 * 歌曲排序的纯规则与比较器：不含任何 React 状态、持久化读写或副作用。
 * hook（useSongSort）只负责状态、sessionStorage 读写与组装，排序结果与本模块规则一一对应。
 */

export type TitleSortType = 'default' | 'title-asc' | 'title-desc'
export type ArtistSortType = 'default' | 'artist-asc' | 'artist-desc'
export type AlbumSortType = 'default' | 'album-asc' | 'album-desc'
export type LikeSortType = 'default' | 'liked-first' | 'unliked-first'
export type PlayCountSortType = 'default' | 'count-desc' | 'count-asc'
export type DurationSortType = 'default' | 'duration-asc' | 'duration-desc'

export interface SortableItem {
  title?: string
  artist?: string
  album?: string
  path: string
  duration?: number
  /** 曲目号（专辑内序号），缺失时尝试从文件名前缀解析 */
  track_number?: number
}

/** 持久化 sessionStorage key 前缀（与 hook 写入的 key 保持一致） */
export const SORT_STORAGE_KEY_PREFIX = 'jlocal_sort_'

/** 合法排序值白名单，用于校验持久化读取的值 */
const VALID_SORTS = new Set([
  'default',
  'title-asc',
  'title-desc',
  'artist-asc',
  'artist-desc',
  'album-asc',
  'album-desc',
  'liked-first',
  'unliked-first',
  'count-desc',
  'count-asc',
  'duration-asc',
  'duration-desc',
])

/** 校验持久化值是否为合法排序键 */
export function isValidSort(value: string | null | undefined): value is string {
  return typeof value === 'string' && VALID_SORTS.has(value)
}

/** 把持久化读取到的原始值解析为合法排序键；非法/缺失时回退到 fallback */
export function normalizeStoredSort<T extends string>(
  value: string | null | undefined,
  fallback: T
): T {
  if (isValidSort(value)) return value as T
  return fallback
}

/** 旧版本把歌手排序混在标题排序里（artist-asc / artist-desc），识别这类遗留值 */
export function isLegacyArtistSort(value: string | null | undefined): value is ArtistSortType {
  return value === 'artist-asc' || value === 'artist-desc'
}

function titleOf(song: SortableItem): string {
  return (song.title || '').toLowerCase()
}

function albumOf(song: SortableItem): string {
  return (song.album || '').toLowerCase()
}

function artistOf(song: SortableItem): string {
  return (song.artist || '').toLowerCase()
}

function fileNameOf(path: string): string {
  const idx = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return idx >= 0 ? path.slice(idx + 1) : path
}

/** 曲目号：优先标签值，缺失时解析文件名前缀（如 `01 - 晴天`） */
export function trackNumberOf(song: SortableItem): number | null {
  if (typeof song.track_number === 'number' && song.track_number > 0) return song.track_number
  const match = fileNameOf(song.path).match(/^\s*(\d{1,3})\s*[-._、\s]/)
  if (!match) return null
  const n = Number(match[1])
  return n >= 1 && n <= 999 ? n : null
}

/** 标题比较：先按标题（小写），同标题回退到路径 */
export function titleCompare(a: SortableItem, b: SortableItem): number {
  return titleOf(a).localeCompare(titleOf(b)) || a.path.localeCompare(b.path)
}

/** 专辑名比较（小写），不附带二级回退 */
export function albumCompare(a: SortableItem, b: SortableItem): number {
  return albumOf(a).localeCompare(albumOf(b))
}

/** 专辑内曲序：同专辑多曲时作为专辑 / 歌手排序的二级排序 */
export function trackCompare(a: SortableItem, b: SortableItem): number {
  const ta = trackNumberOf(a)
  const tb = trackNumberOf(b)
  if (ta === null && tb === null) return titleCompare(a, b)
  if (ta === null) return 1
  if (tb === null) return -1
  return ta - tb || titleCompare(a, b)
}

/** 当前生效的各维度排序状态快照（由 hook 组装后传入纯函数） */
export interface SongSortState {
  titleSort: TitleSortType
  artistSort: ArtistSortType
  albumSort: AlbumSortType
  likeSort: LikeSortType
  playCountSort: PlayCountSortType
  durationSort: DurationSortType
}

/**
 * 主排序函数：返回排序后的新数组（不改动入参顺序）。
 * 排序优先级与原 hook 内联逻辑一致：先按喜欢分组，再按专辑 / 歌手 / 标题 /
 * 播放次数 / 时长中的主排序维度稳定排序；未传入的 Set/Map 视为空。
 */
export function sortSongs<T extends SortableItem>(
  items: T[],
  state: SongSortState,
  likedPaths?: Set<string> | null,
  playCounts?: Map<string, number> | null
): T[] {
  const result = [...items]
  const { titleSort, artistSort, albumSort, likeSort, playCountSort, durationSort } = state

  if (likeSort !== 'default' && likedPaths) {
    result.sort((a, b) => {
      const aLiked = likedPaths.has(a.path) ? 1 : 0
      const bLiked = likedPaths.has(b.path) ? 1 : 0
      return likeSort === 'liked-first' ? bLiked - aLiked : aLiked - bLiked
    })
  }

  if (albumSort !== 'default') {
    // 专辑排序：二阶按专辑内曲目号（同专辑多碟 / 多曲时顺序符合直觉）
    result.sort((a, b) => {
      const cmp = albumCompare(a, b)
      if (cmp === 0) return trackCompare(a, b)
      return albumSort === 'album-asc' ? cmp : -cmp
    })
  } else if (artistSort !== 'default') {
    // 歌手排序：二阶按专辑名、再按曲目号，保证同一歌手的作品聚在一起
    const direction = artistSort === 'artist-asc' ? 1 : -1
    result.sort((a, b) => {
      const artistCmp = artistOf(a).localeCompare(artistOf(b))
      if (artistCmp !== 0) return artistCmp * direction
      const albumCmp = albumCompare(a, b)
      if (albumCmp !== 0) return albumCmp
      return trackCompare(a, b)
    })
  } else if (titleSort !== 'default') {
    result.sort((a, b) => {
      const cmp = titleOf(a).localeCompare(titleOf(b)) || a.path.localeCompare(b.path)
      return titleSort === 'title-asc' ? cmp : -cmp
    })
  } else if (playCountSort !== 'default' && playCounts) {
    result.sort((a, b) => {
      const countA = playCounts.get(a.path) ?? 0
      const countB = playCounts.get(b.path) ?? 0
      const cmp = playCountSort === 'count-desc' ? countB - countA : countA - countB
      return cmp || titleCompare(a, b)
    })
  } else if (durationSort !== 'default') {
    result.sort((a, b) => {
      const cmp = (a.duration ?? 0) - (b.duration ?? 0)
      return (durationSort === 'duration-asc' ? cmp : -cmp) || titleCompare(a, b)
    })
  }

  return result
}
