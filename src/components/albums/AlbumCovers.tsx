import { memo } from 'react'
import { Disc3, Users } from 'lucide-react'
import { useSongCover } from '../../hooks/useSongCover'
import { useArtistAvatar } from '../../hooks/useArtistAvatar'
import { coverDataUrl } from '../../utils/coverImage'
import { cn } from '../../utils/cn'
import type { Song } from '../../types'
import { albumKeyOfSong, type Album } from '../../utils/albums'
import { resolveAlbumCoverPath } from '../../utils/albumCoverCache'
import type { Artist } from '../../utils/artists'

/**
 * 封面：512px 高清图（卡片会涨到 200px 以上，用 200px 档会被放大发糊）；
 * 歌手卡优先用在线歌手图，缺图（加载中 / 未匹配 / 离线）时回退专辑封面；
 * 两者都没有时用主题色 tonal 渐变 + 图标占位。
 *
 * 网格里的卡片等进入视口再请求，避免一次性为全部条目生成高清缩略图；
 * 详情头只有一张，直接加载（eager）。
 */
export const CoverArt = memo(function CoverArt({
  song,
  fallbackIcon,
  className,
  eager = false,
  preload = false,
  artistName,
  customCoverSongPath,
}: {
  song: Song
  fallbackIcon: React.ReactNode
  className?: string
  eager?: boolean
  /** 虚拟网格中位于视口附近时提前加载封面 / 头像 */
  preload?: boolean
  /**
   * 传入歌手名时优先加载歌手头像（在线歌手图 + 本地缓存）；
   * 在线图未匹配 / 离线 / 加载中时回退到之前的专辑封面，再没有才显示占位图标。
   */
  artistName?: string
  /**
   * 歌手自定义头像封面曲目路径：存在时用该曲的专辑封面覆盖在线歌手头像；
   * 该曲封面缺失时回退到歌手首曲的专辑封面。
   */
  customCoverSongPath?: string
}) {
  const enabled = eager || preload
  const hasCustomCover = Boolean(customCoverSongPath)
  // 同一专辑的卡片 / 详情 / 列表行共用一个代表曲目路径的封面缓存，避免按歌曲路径重复请求
  const albumCoverPath = resolveAlbumCoverPath(albumKeyOfSong(song), song.path)
  // 专辑封面始终作为兜底加载：在线歌手图缺图时无缝沿用旧版专辑图，不出现空白/首字占位
  const { cover } = useSongCover(albumCoverPath, 'xlarge', enabled)
  // 二级菜单已经缓存 200px 的 large 封面：详情 512px 还在加载时先用它兜底，避免切图先空一拍
  const { cover: previewCover } = useSongCover(albumCoverPath, 'large', false)
  const displayCover = cover ?? previewCover
  const { cover: customCover } = useSongCover(
    customCoverSongPath,
    'xlarge',
    enabled && hasCustomCover
  )
  const { avatar } = useArtistAvatar(artistName, enabled && !hasCustomCover)
  const image = hasCustomCover
    ? (customCover ?? displayCover)
    : ((artistName ? avatar : null) ?? displayCover)

  return (
    <div data-cover-visual="" className={cn('overflow-hidden bg-[var(--surface-2)]', className)}>
      {image ? (
        <img
          src={coverDataUrl(image) ?? undefined}
          alt=""
          decoding="async"
          className="w-full h-full object-cover"
          draggable={false}
        />
      ) : (
        <div
          className="w-full h-full flex items-center justify-center"
          style={{
            background:
              'linear-gradient(145deg, color-mix(in srgb, var(--primary-color) 26%, var(--surface-2)), var(--surface-2) 72%)',
          }}
        >
          {fallbackIcon}
        </div>
      )}
    </div>
  )
})

/**
 * 左侧封面栏共用兜底：网格 / 启动预热已缓存同一路径的 512px 或 112px 封面时先直接显示，
 * 避免 256px rail 缩略图首次生成或快速拖动切换可见窗口时闪成占位图标。
 * 只读缓存、不发起额外请求，两档都没有时仍由调用方显示占位图标。
 */
function useCachedRailPreviewCover(path: string | undefined): string | null {
  const { cover: xlargeCover } = useSongCover(path, 'xlarge', false)
  const { cover: smallCover } = useSongCover(path, 'small', false)
  return xlargeCover ?? smallCover ?? null
}

/** 二级菜单（左侧封面栏）：专辑方图；外层容器决定小 / 大尺寸，选中时只在封面边缘加主色描边 */
export const RailAlbumCover = memo(function RailAlbumCover({
  album,
  active,
}: {
  album: Album
  active: boolean
}) {
  const coverPath = resolveAlbumCoverPath(album.key, album.coverSong.path)
  const { cover } = useSongCover(coverPath, 'rail', true)
  const previewCover = useCachedRailPreviewCover(coverPath)
  const displayCover = cover ?? previewCover
  return (
    <span
      data-cover-visual=""
      className={cn(
        'flex h-full w-full items-center justify-center overflow-hidden rounded-[22%] border border-[color:var(--hairline)] bg-[var(--surface-2)]',
        active && 'border-transparent'
      )}
      style={active ? { boxShadow: '0 0 0 2px var(--primary-color, #fff)' } : undefined}
    >
      {displayCover ? (
        <img
          src={coverDataUrl(displayCover) ?? undefined}
          alt=""
          decoding="async"
          className="h-full w-full object-cover"
          draggable={false}
        />
      ) : (
        <Disc3
          className="h-[42%] w-[42%]"
          strokeWidth={1.5}
          style={{ color: 'var(--on-primary-container)' }}
          aria-hidden="true"
        />
      )}
    </span>
  )
})

/** 二级菜单（左侧封面栏）：歌手圆形头像，自定义封面优先，缺图回退专辑封面 */
export const RailArtistCover = memo(function RailArtistCover({
  artist,
  customCoverSongPath,
  active,
}: {
  artist: Artist
  customCoverSongPath?: string
  active: boolean
}) {
  const hasCustomCover = Boolean(customCoverSongPath)
  const coverPath = resolveAlbumCoverPath(albumKeyOfSong(artist.coverSong), artist.coverSong.path)
  const { cover } = useSongCover(coverPath, 'rail', true)
  const previewCover = useCachedRailPreviewCover(coverPath)
  const { cover: customCover } = useSongCover(customCoverSongPath, 'rail', hasCustomCover)
  const customPreviewCover = useCachedRailPreviewCover(
    hasCustomCover ? customCoverSongPath : undefined
  )
  const { avatar } = useArtistAvatar(artist.name, !hasCustomCover)
  const image = hasCustomCover
    ? (customCover ?? customPreviewCover ?? cover ?? previewCover)
    : (avatar ?? cover ?? previewCover)
  return (
    <span
      data-cover-visual=""
      className={cn(
        'flex h-full w-full items-center justify-center overflow-hidden rounded-full border border-[color:var(--hairline)] bg-[var(--surface-2)]',
        active && 'border-transparent'
      )}
      style={active ? { boxShadow: '0 0 0 2px var(--primary-color, #fff)' } : undefined}
    >
      {image ? (
        <img
          src={coverDataUrl(image) ?? undefined}
          alt=""
          decoding="async"
          className="h-full w-full object-cover"
          draggable={false}
        />
      ) : (
        <Users
          className="h-[42%] w-[42%]"
          strokeWidth={1.5}
          style={{ color: 'var(--on-primary-container)' }}
          aria-hidden="true"
        />
      )}
    </span>
  )
})
