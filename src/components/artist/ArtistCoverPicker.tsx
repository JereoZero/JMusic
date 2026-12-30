import { memo, useMemo, useState } from 'react'
import { coverDataUrl } from '../../utils/coverImage'
import { Check, Disc3, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { useSongCover } from '../../hooks/useSongCover'
import { useInView } from '../../hooks/useInView'
import { useLibraryStore } from '../../stores/libraryStore'
import { PRIMARY_COLOR_CSS_VAR, getOnPrimary } from '../../config/themes'
import { buildArtistAlbumCoverRows, type AlbumCoverRow } from '../../utils/artistCovers'
import { albumKeyOfSong } from '../../utils/albums'
import { resolveAlbumCoverPath } from '../../utils/albumCoverCache'
import { cn } from '../../utils/cn'
import type { Artist } from '../../utils/artists'
import type { Song } from '../../types'

/**
 * 专辑封面缩略图：进入视口才请求，缺失封面显示扁平占位图标。
 * 与歌曲列表 / 背景 112px 预热共用专辑代表路径，避免同专辑重复请求。
 */
const CoverThumb = memo(function CoverThumb({ song }: { song: Song }) {
  const { ref, inView } = useInView<HTMLDivElement>('160px')
  const coverPath = resolveAlbumCoverPath(albumKeyOfSong(song), song.path)
  const { cover } = useSongCover(coverPath, 'small', inView)

  return (
    <div
      ref={ref}
      className="w-11 h-11 shrink-0 overflow-hidden rounded-[10px] bg-[var(--surface-3)] flex items-center justify-center dock-hover-group-scale [--dock-hover-scale:1.06]"
    >
      {cover ? (
        <img
          src={coverDataUrl(cover) ?? ''}
          alt=""
          draggable={false}
          className="w-full h-full object-cover"
        />
      ) : (
        <Disc3 size={18} className="text-zinc-600" />
      )}
    </div>
  )
})

/**
 * 更换歌手头像封面：列出该歌手的专辑，点选一张专辑即用它的专辑封面
 * 替换歌手当前头像（覆盖在线歌手图）；底部可恢复默认头像。
 */
export default function ArtistCoverPicker({
  artist,
  onClose,
}: {
  artist: Artist
  onClose: () => void
}) {
  const primaryColor = PRIMARY_COLOR_CSS_VAR
  const currentPath = useLibraryStore((s) => s.artistCovers[artist.key] ?? null)
  const setArtistCover = useLibraryStore((s) => s.setArtistCover)
  const [submittingName, setSubmittingName] = useState<string | null>(null)
  const [resetting, setResetting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const albums = useMemo(() => buildArtistAlbumCoverRows(artist), [artist])

  const busy = submittingName !== null || resetting

  const handlePick = async (album: AlbumCoverRow) => {
    if (busy) return
    setSubmittingName(album.name)
    setError(null)
    try {
      await setArtistCover(artist.key, album.coverSong.path)
      toast.success(`已将「${artist.name}」的头像更换为《${album.name}》封面`)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '更换歌手头像封面失败')
      setSubmittingName(null)
    }
  }

  const handleReset = async () => {
    if (busy) return
    setResetting(true)
    setError(null)
    try {
      await setArtistCover(artist.key, null)
      toast.success('已恢复默认歌手头像')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '恢复默认头像失败')
      setResetting(false)
    }
  }

  return (
    <div>
      <p className="px-6 pb-2 text-[12px] text-zinc-500">
        选择一张专辑封面，替换「{artist.name}」当前显示的头像
      </p>

      <div className="max-h-[min(52vh,420px)] overflow-y-auto overscroll-contain px-3 pb-1 space-y-0.5">
        {albums.length === 0 ? (
          <div className="py-10 text-center text-[12px] text-zinc-500">
            这位歌手还没有可用于设置头像的专辑封面
          </div>
        ) : (
          albums.map((album) => {
            const isCurrent = Boolean(currentPath && album.songPaths.has(currentPath))
            const isSubmitting = submittingName === album.name
            return (
              <button
                key={album.name}
                type="button"
                onClick={() => void handlePick(album)}
                disabled={busy}
                aria-label={`用《${album.name}》的专辑封面作为歌手头像`}
                aria-pressed={isCurrent}
                className={cn(
                  'm3-state group w-full flex items-center gap-3 px-3 py-2 rounded-[12px] text-left transition-colors duration-150',
                  'disabled:opacity-60',
                  isCurrent ? 'bg-white/[0.08]' : 'hover:bg-white/[0.05]'
                )}
                style={isCurrent ? { boxShadow: `inset 0 0 0 1px ${primaryColor}` } : undefined}
              >
                <CoverThumb song={album.coverSong} />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-white truncate">{album.name}</p>
                  <p className="text-[11px] text-zinc-500 truncate">
                    {album.songCount > 1 ? `${album.songCount} 首歌曲` : album.coverSong.title}
                  </p>
                </div>
                {isCurrent ? (
                  <span
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
                    style={{ backgroundColor: primaryColor, color: getOnPrimary(primaryColor) }}
                    aria-hidden="true"
                  >
                    <Check size={12} strokeWidth={3} />
                  </span>
                ) : isSubmitting ? (
                  <span className="text-[11px] text-zinc-400 shrink-0">设置中…</span>
                ) : null}
              </button>
            )
          })
        )}
      </div>

      {error && <p className="px-6 pt-2 text-[12px] text-red-400">{error}</p>}

      <div className="mt-2 px-5 pb-5 pt-3 border-t border-[color:var(--hairline)] flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => void handleReset()}
          disabled={busy || !currentPath}
          className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[12px] font-medium text-zinc-300 hover:text-white disabled:opacity-40 disabled:pointer-events-none"
        >
          <RotateCcw size={13} />
          {resetting ? '恢复中…' : '恢复默认头像'}
        </button>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] h-9 px-4 rounded-full text-[12px] font-medium text-zinc-400 hover:text-white disabled:opacity-50"
        >
          取消
        </button>
      </div>
    </div>
  )
}
