import { memo } from 'react'
import { ListMusic } from 'lucide-react'
import { useSongCover } from '../../hooks/useSongCover'
import { coverDataUrl } from '../../utils/coverImage'
import { cn } from '../../utils/cn'
import type { PlaylistSummary } from '../../types'

/**
 * 歌单封面：首曲封面的 512px 高清图（卡片会涨到 200px 以上，200px 档会被放大发糊）；
 * 空歌单或无封面时用主题色 tonal 渐变 + 列表图标占位。
 *
 * 虚拟网格只挂载视口附近行，视口附近时由 preload 调度请求；详情头只有一张直接加载（eager）。
 */
const _PlaylistCoverArt = memo(function PlaylistCoverArt({
  coverPath,
  className,
  eager = false,
  preload = false,
}: {
  coverPath: string | null
  className?: string
  eager?: boolean
  preload?: boolean
}) {
  const { cover } = useSongCover(coverPath ?? '', 'xlarge', eager || preload)

  return (
    <div className={cn('overflow-hidden bg-[var(--surface-2)]', className)}>
      {cover ? (
        <img
          src={coverDataUrl(cover) ?? undefined}
          alt=""
          decoding="async"
          className="w-full h-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.06]"
          draggable={false}
        />
      ) : (
        <div
          className="w-full h-full flex items-center justify-center"
          style={{
            background:
              'linear-gradient(145deg, color-mix(in srgb, var(--primary-color) 24%, var(--surface-2)), var(--surface-2) 72%)',
          }}
        >
          <ListMusic size={44} strokeWidth={1.5} style={{ color: 'var(--on-primary-container)' }} />
        </div>
      )}
    </div>
  )
})

/** 二级菜单（左侧封面栏）：歌单方图；外层容器决定小 / 大尺寸，选中时只在封面边缘加主色描边 */
const _RailPlaylistCover = memo(function RailPlaylistCover({
  playlist,
  active,
}: {
  playlist: PlaylistSummary
  active: boolean
}) {
  const { cover } = useSongCover(playlist.cover_path ?? '', 'rail', true)
  return (
    <span
      className={cn(
        'flex h-full w-full items-center justify-center overflow-hidden rounded-[22%] border border-[color:var(--hairline)] bg-[var(--surface-2)]',
        active && 'border-transparent'
      )}
      style={active ? { boxShadow: '0 0 0 2px var(--primary-color, #fff)' } : undefined}
    >
      {cover ? (
        <img
          src={coverDataUrl(cover) ?? undefined}
          alt=""
          decoding="async"
          className="h-full w-full object-cover"
          draggable={false}
        />
      ) : (
        <ListMusic
          className="h-[42%] w-[42%]"
          strokeWidth={1.5}
          style={{ color: 'var(--on-primary-container)' }}
          aria-hidden="true"
        />
      )}
    </span>
  )
})

export { _PlaylistCoverArt as PlaylistCoverArt, _RailPlaylistCover as RailPlaylistCover }
