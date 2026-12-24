import { useState, useMemo, useCallback } from 'react'
export type TitleSortType = 'default' | 'title-asc' | 'title-desc'
export type ArtistSortType = 'default' | 'artist-asc' | 'artist-desc'
export type AlbumSortType = 'default' | 'album-asc' | 'album-desc'
export type LikeSortType = 'default' | 'liked-first' | 'unliked-first'
export type PlayCountSortType = 'default' | 'count-desc' | 'count-asc'
export type DurationSortType = 'default' | 'duration-asc' | 'duration-desc'

export interface SongSortOptions {
  /** 每次挂载时的播放次数排序初始值（需配合 resetSortOnMount） */
  defaultPlayCountSort?: PlayCountSortType
  /** 每次挂载忽略 sessionStorage 中保存的排序，全部恢复默认（播放次数采用 defaultPlayCountSort） */
  resetSortOnMount?: boolean
}

interface SortableItem {
  title?: string
  artist?: string
  album?: string
  path: string
  duration?: number
  /** 曲目号（专辑内序号），缺失时尝试从文件名前缀解析 */
  track_number?: number
}

const SORT_KEY = 'jlocal_sort_'

// 合法排序值白名单，用于校验 sessionStorage 读取的值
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

function readStoredSort<T extends string>(key: string, fallback: T): T {
  try {
    const stored = sessionStorage.getItem(SORT_KEY + key)
    if (stored && VALID_SORTS.has(stored)) return stored as T
    return fallback
  } catch {
    return fallback
  }
}

function writeStoredSort(key: string, value: string) {
  try {
    sessionStorage.setItem(SORT_KEY + key, value)
  } catch {
    /* noop */
  }
}

/** 旧版本把歌手排序混在标题排序里（artist-asc / artist-desc），读取时迁移到独立的歌手排序 */
function readLegacyArtistSort(viewKey?: string): ArtistSortType {
  if (!viewKey) return 'default'
  try {
    const legacyTitle = sessionStorage.getItem(SORT_KEY + `${viewKey}_title`)
    if (legacyTitle === 'artist-asc' || legacyTitle === 'artist-desc') return legacyTitle
  } catch {
    /* noop */
  }
  return 'default'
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

function titleCompare(a: SortableItem, b: SortableItem): number {
  return titleOf(a).localeCompare(titleOf(b)) || a.path.localeCompare(b.path)
}

function albumCompare(a: SortableItem, b: SortableItem): number {
  return albumOf(a).localeCompare(albumOf(b))
}

function fileNameOf(path: string): string {
  const idx = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return idx >= 0 ? path.slice(idx + 1) : path
}

/** 曲目号：优先标签值，缺失时解析文件名前缀（如 `01 - 晴天`） */
function trackNumberOf(song: SortableItem): number | null {
  if (typeof song.track_number === 'number' && song.track_number > 0) return song.track_number
  const match = fileNameOf(song.path).match(/^\s*(\d{1,3})\s*[-._、\s]/)
  if (!match) return null
  const n = Number(match[1])
  return n >= 1 && n <= 999 ? n : null
}

/** 专辑内曲序：同专辑多曲时作为专辑 / 歌手排序的二级排序 */
function trackCompare(a: SortableItem, b: SortableItem): number {
  const ta = trackNumberOf(a)
  const tb = trackNumberOf(b)
  if (ta === null && tb === null) return titleCompare(a, b)
  if (ta === null) return 1
  if (tb === null) return -1
  return ta - tb || titleCompare(a, b)
}

export function useSongSort<T extends SortableItem>(
  items: T[],
  likedPaths?: Set<string>,
  viewKey?: string,
  playCounts?: Map<string, number>,
  options?: SongSortOptions
) {
  const resetSortOnMount = options?.resetSortOnMount === true
  const [titleSort, setTitleSortState] = useState<TitleSortType>(() => {
    if (!viewKey || resetSortOnMount) return 'default'
    const stored: string = readStoredSort(`${viewKey}_title`, 'default')
    // 旧值 artist-asc / artist-desc 已迁移到 artistSort，这里回退默认避免标题列显示歌手排序箭头
    return stored === 'artist-asc' || stored === 'artist-desc'
      ? 'default'
      : (stored as TitleSortType)
  })
  const [artistSort, setArtistSortState] = useState<ArtistSortType>(() => {
    if (!viewKey || resetSortOnMount) return 'default'
    const stored: string = readStoredSort(`${viewKey}_artist`, 'default')
    if (stored === 'artist-asc' || stored === 'artist-desc') return stored
    return readLegacyArtistSort(viewKey)
  })
  const [albumSort, setAlbumSortState] = useState<AlbumSortType>(() =>
    viewKey && !resetSortOnMount ? readStoredSort(`${viewKey}_album`, 'default') : 'default'
  )
  const [likeSort, setLikeSortState] = useState<LikeSortType>(() =>
    viewKey && !resetSortOnMount ? readStoredSort(`${viewKey}_like`, 'default') : 'default'
  )
  const [playCountSort, setPlayCountSortState] = useState<PlayCountSortType>(() => {
    if (resetSortOnMount) return options?.defaultPlayCountSort ?? 'default'
    return viewKey ? readStoredSort(`${viewKey}_count`, 'default') : 'default'
  })
  const [durationSort, setDurationSortState] = useState<DurationSortType>(() =>
    viewKey && !resetSortOnMount ? readStoredSort(`${viewKey}_duration`, 'default') : 'default'
  )

  const persistSort = useCallback(
    (key: string, value: string) => {
      if (viewKey) writeStoredSort(`${viewKey}_${key}`, value)
    },
    [viewKey]
  )

  const setTitleSort = useCallback(
    (value: TitleSortType) => {
      setTitleSortState(value)
      persistSort('title', value)
    },
    [persistSort]
  )

  const setArtistSort = useCallback(
    (value: ArtistSortType) => {
      setArtistSortState(value)
      persistSort('artist', value)
    },
    [persistSort]
  )

  const setAlbumSort = useCallback(
    (value: AlbumSortType) => {
      setAlbumSortState(value)
      persistSort('album', value)
    },
    [persistSort]
  )

  const setLikeSort = useCallback(
    (value: LikeSortType) => {
      setLikeSortState(value)
      persistSort('like', value)
    },
    [persistSort]
  )

  const setPlayCountSort = useCallback(
    (value: PlayCountSortType) => {
      setPlayCountSortState(value)
      persistSort('count', value)
    },
    [persistSort]
  )

  const setDurationSort = useCallback(
    (value: DurationSortType) => {
      setDurationSortState(value)
      persistSort('duration', value)
    },
    [persistSort]
  )

  /** 点击任一排序维度时，把其余维度全部恢复默认，保证同一时刻只有一个主排序 */
  const resetAllExcept = useCallback(
    (keep: 'title' | 'artist' | 'album' | 'like' | 'count' | 'duration') => {
      if (keep !== 'title') setTitleSort('default')
      if (keep !== 'artist') setArtistSort('default')
      if (keep !== 'album') setAlbumSort('default')
      if (keep !== 'like') setLikeSort('default')
      if (keep !== 'count') setPlayCountSort('default')
      if (keep !== 'duration') setDurationSort('default')
    },
    [setTitleSort, setArtistSort, setAlbumSort, setLikeSort, setPlayCountSort, setDurationSort]
  )

  const advanceSort = <S extends string>(
    order: S[],
    current: S,
    apply: (next: S) => void
  ): void => {
    const next = order[(order.indexOf(current) + 1) % order.length]
    apply(next)
  }

  const handleTitleSort = useCallback(() => {
    advanceSort(['default', 'title-asc', 'title-desc'] as TitleSortType[], titleSort, setTitleSort)
    resetAllExcept('title')
  }, [titleSort, setTitleSort, resetAllExcept])

  const handleArtistSort = useCallback(() => {
    advanceSort(
      ['default', 'artist-asc', 'artist-desc'] as ArtistSortType[],
      artistSort,
      setArtistSort
    )
    resetAllExcept('artist')
  }, [artistSort, setArtistSort, resetAllExcept])

  const handleAlbumSort = useCallback(() => {
    advanceSort(['default', 'album-asc', 'album-desc'] as AlbumSortType[], albumSort, setAlbumSort)
    resetAllExcept('album')
  }, [albumSort, setAlbumSort, resetAllExcept])

  const handleLikeSort = useCallback(() => {
    advanceSort(
      ['default', 'liked-first', 'unliked-first'] as LikeSortType[],
      likeSort,
      setLikeSort
    )
    resetAllExcept('like')
  }, [likeSort, setLikeSort, resetAllExcept])

  const handlePlayCountSort = useCallback(() => {
    // 默认顺序 → 播放次数从多到少 → 从少到多 → 默认顺序
    advanceSort(
      ['default', 'count-desc', 'count-asc'] as PlayCountSortType[],
      playCountSort,
      setPlayCountSort
    )
    resetAllExcept('count')
  }, [playCountSort, setPlayCountSort, resetAllExcept])

  const handleDurationSort = useCallback(() => {
    // 默认顺序 → 短到长 → 长到短 → 默认顺序
    advanceSort(
      ['default', 'duration-asc', 'duration-desc'] as DurationSortType[],
      durationSort,
      setDurationSort
    )
    resetAllExcept('duration')
  }, [durationSort, setDurationSort, resetAllExcept])

  // 「喜欢优先」档位才需要 likedPaths。把它收窄成条件依赖：
  // 默认档（大多数时候）下点赞不会让 sortedItems 重建 —— 否则每次点赞都会
  // 产生新数组引用，导致所有可见行重渲染，并且下游 SongList 会在
  // `songs` 引用变化时清空多选（用户先多选再点爱心，选择会被莫名清掉）。
  const effectiveLikedPaths = likeSort === 'default' ? null : likedPaths
  // 同理：只有按播放次数排序时才依赖对应 Map，
  // 默认档下计数变化不重建数组，避免清空多选。
  const effectivePlayCounts = playCountSort === 'default' ? null : playCounts

  const sortedItems = useMemo(() => {
    const result = [...items]

    if (likeSort !== 'default' && effectiveLikedPaths) {
      result.sort((a, b) => {
        const aLiked = effectiveLikedPaths.has(a.path) ? 1 : 0
        const bLiked = effectiveLikedPaths.has(b.path) ? 1 : 0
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
    } else if (playCountSort !== 'default' && effectivePlayCounts) {
      result.sort((a, b) => {
        const countA = effectivePlayCounts.get(a.path) ?? 0
        const countB = effectivePlayCounts.get(b.path) ?? 0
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
  }, [
    items,
    titleSort,
    artistSort,
    albumSort,
    likeSort,
    playCountSort,
    durationSort,
    effectiveLikedPaths,
    effectivePlayCounts,
  ])

  return {
    sortedItems,
    titleSort,
    artistSort,
    albumSort,
    likeSort,
    playCountSort,
    durationSort,
    handleTitleSort,
    handleArtistSort,
    handleAlbumSort,
    handleLikeSort,
    handlePlayCountSort,
    handleDurationSort,
  }
}
