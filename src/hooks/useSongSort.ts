import { useState, useMemo, useCallback } from 'react'
export type TitleSortType = 'default' | 'title-asc' | 'title-desc'
export type ArtistSortType = 'default' | 'artist-asc' | 'artist-desc'
export type AlbumSortType = 'default' | 'album-asc' | 'album-desc'
export type LikeSortType = 'default' | 'liked-first' | 'unliked-first'

interface SortableItem {
  title?: string
  artist?: string
  album?: string
  path: string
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

export function useSongSort<T extends SortableItem>(
  items: T[],
  likedPaths?: Set<string>,
  viewKey?: string
) {
  const [titleSort, setTitleSortState] = useState<TitleSortType>(() => {
    if (!viewKey) return 'default'
    const stored: string = readStoredSort(`${viewKey}_title`, 'default')
    // 旧值 artist-asc / artist-desc 已迁移到 artistSort，这里回退默认避免标题列显示歌手排序箭头
    return stored === 'artist-asc' || stored === 'artist-desc'
      ? 'default'
      : (stored as TitleSortType)
  })
  const [artistSort, setArtistSortState] = useState<ArtistSortType>(() => {
    if (!viewKey) return 'default'
    const stored: string = readStoredSort(`${viewKey}_artist`, 'default')
    if (stored === 'artist-asc' || stored === 'artist-desc') return stored
    return readLegacyArtistSort(viewKey)
  })
  const [albumSort, setAlbumSortState] = useState<AlbumSortType>(() =>
    viewKey ? readStoredSort(`${viewKey}_album`, 'default') : 'default'
  )
  const [likeSort, setLikeSortState] = useState<LikeSortType>(() =>
    viewKey ? readStoredSort(`${viewKey}_like`, 'default') : 'default'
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

  const handleTitleSort = useCallback(() => {
    const order: TitleSortType[] = ['default', 'title-asc', 'title-desc']
    const currentIndex = order.indexOf(titleSort)
    const nextSort = order[(currentIndex + 1) % order.length]
    setTitleSort(nextSort)
    setArtistSort('default')
    setAlbumSort('default')
    setLikeSort('default')
  }, [titleSort, setTitleSort, setArtistSort, setAlbumSort, setLikeSort])

  const handleArtistSort = useCallback(() => {
    const order: ArtistSortType[] = ['default', 'artist-asc', 'artist-desc']
    const currentIndex = order.indexOf(artistSort)
    const nextSort = order[(currentIndex + 1) % order.length]
    setArtistSort(nextSort)
    setTitleSort('default')
    setAlbumSort('default')
    setLikeSort('default')
  }, [artistSort, setArtistSort, setTitleSort, setAlbumSort, setLikeSort])

  const handleAlbumSort = useCallback(() => {
    const order: AlbumSortType[] = ['default', 'album-asc', 'album-desc']
    const currentIndex = order.indexOf(albumSort)
    const nextSort = order[(currentIndex + 1) % order.length]
    setAlbumSort(nextSort)
    setTitleSort('default')
    setArtistSort('default')
    setLikeSort('default')
  }, [albumSort, setAlbumSort, setTitleSort, setArtistSort, setLikeSort])

  const handleLikeSort = useCallback(() => {
    const order: LikeSortType[] = ['default', 'liked-first', 'unliked-first']
    const currentIndex = order.indexOf(likeSort)
    const nextSort = order[(currentIndex + 1) % order.length]
    setLikeSort(nextSort)
    setTitleSort('default')
    setArtistSort('default')
    setAlbumSort('default')
  }, [likeSort, setLikeSort, setTitleSort, setArtistSort, setAlbumSort])

  // 「喜欢优先」档位才需要 likedPaths。把它收窄成条件依赖：
  // 默认档（大多数时候）下点赞不会让 sortedItems 重建 —— 否则每次点赞都会
  // 产生新数组引用，导致所有可见行重渲染，并且下游 SongList 会在
  // `songs` 引用变化时清空多选（用户先多选再点爱心，选择会被莫名清掉）。
  const effectiveLikedPaths = likeSort === 'default' ? null : likedPaths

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
      result.sort((a, b) => {
        const albumA = (a.album || '').toLowerCase()
        const albumB = (b.album || '').toLowerCase()
        return albumSort === 'album-asc'
          ? albumA.localeCompare(albumB)
          : albumB.localeCompare(albumA)
      })
    } else if (artistSort !== 'default') {
      result.sort((a, b) => {
        const artistA = (a.artist || '').toLowerCase()
        const artistB = (b.artist || '').toLowerCase()
        return artistSort === 'artist-asc'
          ? artistA.localeCompare(artistB)
          : artistB.localeCompare(artistA)
      })
    } else if (titleSort !== 'default') {
      result.sort((a, b) => {
        const titleA = (a.title || '').toLowerCase()
        const titleB = (b.title || '').toLowerCase()
        return titleSort === 'title-asc'
          ? titleA.localeCompare(titleB)
          : titleB.localeCompare(titleA)
      })
    }

    return result
  }, [items, titleSort, artistSort, albumSort, likeSort, effectiveLikedPaths])

  return {
    sortedItems,
    titleSort,
    artistSort,
    albumSort,
    likeSort,
    handleTitleSort,
    handleArtistSort,
    handleAlbumSort,
    handleLikeSort,
  }
}
