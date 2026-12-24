import { useState, useMemo, useCallback } from 'react'
import {
  SORT_STORAGE_KEY_PREFIX,
  isValidSort,
  isLegacyArtistSort,
  sortSongs,
  type TitleSortType,
  type ArtistSortType,
  type AlbumSortType,
  type LikeSortType,
  type PlayCountSortType,
  type DurationSortType,
  type SortableItem,
} from '../utils/songSort'

export type {
  TitleSortType,
  ArtistSortType,
  AlbumSortType,
  LikeSortType,
  PlayCountSortType,
  DurationSortType,
}
export type { SortableItem }

export interface SongSortOptions {
  /** 每次挂载时的播放次数排序初始值（需配合 resetSortOnMount） */
  defaultPlayCountSort?: PlayCountSortType
  /** 每次挂载忽略 sessionStorage 中保存的排序，全部恢复默认（播放次数采用 defaultPlayCountSort） */
  resetSortOnMount?: boolean
}

const SORT_KEY = SORT_STORAGE_KEY_PREFIX

function readStoredSort<T extends string>(key: string, fallback: T): T {
  try {
    const stored = sessionStorage.getItem(SORT_KEY + key)
    if (isValidSort(stored)) return stored as T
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
    if (isLegacyArtistSort(legacyTitle)) return legacyTitle
  } catch {
    /* noop */
  }
  return 'default'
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
    return isLegacyArtistSort(stored) ? 'default' : (stored as TitleSortType)
  })
  const [artistSort, setArtistSortState] = useState<ArtistSortType>(() => {
    if (!viewKey || resetSortOnMount) return 'default'
    const stored: string = readStoredSort(`${viewKey}_artist`, 'default')
    if (isLegacyArtistSort(stored)) return stored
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

  const sortedItems = useMemo(
    () =>
      sortSongs(
        items,
        { titleSort, artistSort, albumSort, likeSort, playCountSort, durationSort },
        effectiveLikedPaths,
        effectivePlayCounts
      ),
    [
      items,
      titleSort,
      artistSort,
      albumSort,
      likeSort,
      playCountSort,
      durationSort,
      effectiveLikedPaths,
      effectivePlayCounts,
    ]
  )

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
