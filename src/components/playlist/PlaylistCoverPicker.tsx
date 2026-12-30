import { memo, useEffect, useState } from 'react'
import { coverDataUrl } from '../../utils/coverImage'
import { Check, ListMusic, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import api from '../../api'
import { useSongCover } from '../../hooks/useSongCover'
import { useInView } from '../../hooks/useInView'
import { usePlaylistStore } from '../../stores/playlistStore'
import { PRIMARY_COLOR_CSS_VAR, getOnPrimary } from '../../config/themes'
import { handleError } from '../../utils/errorHandler'
import { albumKeyOfSong } from '../../utils/albums'
import { resolveAlbumCoverPath } from '../../utils/albumCoverCache'
import { cn } from '../../utils/cn'
import type { PlaylistSummary, Song } from '../../types'

/**
 * 选歌行的平面小封面：进入视口才请求，缺失封面显示扁平占位图标。
 * 与歌曲列表 / 背景 112px 预热共用专辑代表路径，避免同专辑多首歌各请求一次。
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
        <ListMusic size={18} className="text-zinc-600" />
      )}
    </div>
  )
})

/**
 * 切换歌单封面：列出歌单内歌曲，点选一首即可把它的专辑封面设为歌单封面。
 * 底部提供「恢复默认封面」（回退到歌单第一首歌曲的封面）。
 */
export default function PlaylistCoverPicker({
  playlist,
  onClose,
}: {
  playlist: PlaylistSummary
  onClose: () => void
}) {
  const primaryColor = PRIMARY_COLOR_CSS_VAR
  const setPlaylistCover = usePlaylistStore((s) => s.setPlaylistCover)
  const [songs, setSongs] = useState<Song[]>([])
  const [loading, setLoading] = useState(true)
  const [submittingPath, setSubmittingPath] = useState<string | null>(null)
  const [resetting, setResetting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    api
      .getPlaylistSongs(playlist.id)
      .then((list) => {
        if (cancelled) return
        setSongs(list)
        setLoading(false)
      })
      .catch((err) => {
        if (cancelled) return
        setLoading(false)
        handleError(err, '加载歌单歌曲')
      })
    return () => {
      cancelled = true
    }
  }, [playlist.id])

  const busy = submittingPath !== null || resetting

  const handlePick = async (song: Song) => {
    if (busy) return
    setSubmittingPath(song.path)
    setError(null)
    try {
      await setPlaylistCover(playlist.id, song.path)
      toast.success(`已切换歌单封面为「${song.title}」`)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '切换封面失败')
      setSubmittingPath(null)
    }
  }

  const handleReset = async () => {
    if (busy) return
    setResetting(true)
    setError(null)
    try {
      await setPlaylistCover(playlist.id, null)
      toast.success('已恢复默认封面')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '恢复默认封面失败')
      setResetting(false)
    }
  }

  return (
    <div>
      <p className="px-6 pb-2 text-[12px] text-zinc-500">
        选择一首歌，用它的专辑封面作为这个歌单的封面
      </p>

      <div className="max-h-[min(52vh,420px)] overflow-y-auto overscroll-contain px-3 pb-1 space-y-0.5">
        {loading ? (
          <div className="space-y-1.5 px-3 py-1">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 py-1.5">
                <div className="skeleton w-11 h-11 rounded-[10px] shrink-0" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="skeleton h-3 w-1/2 rounded" />
                  <div className="skeleton h-2.5 w-1/3 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : songs.length === 0 ? (
          <div className="py-10 text-center text-[12px] text-zinc-500">
            这个歌单还没有歌曲，先添加歌曲再设置封面
          </div>
        ) : (
          songs.map((song) => {
            const isCurrent = song.path === playlist.cover_path
            const isSubmitting = submittingPath === song.path
            return (
              <button
                key={song.path}
                type="button"
                onClick={() => void handlePick(song)}
                disabled={busy}
                aria-label={`用「${song.title}」的封面作为歌单封面`}
                aria-pressed={isCurrent}
                className={cn(
                  'm3-state group w-full flex items-center gap-3 px-3 py-2 rounded-[12px] text-left transition-colors duration-150',
                  'disabled:opacity-60',
                  isCurrent ? 'bg-white/[0.08]' : 'hover:bg-white/[0.05]'
                )}
                style={isCurrent ? { boxShadow: `inset 0 0 0 1px ${primaryColor}` } : undefined}
              >
                <CoverThumb song={song} />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-white truncate">{song.title}</p>
                  <p className="text-[11px] text-zinc-500 truncate">{song.artist || '未知歌手'}</p>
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
          disabled={busy || songs.length === 0}
          className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[12px] font-medium text-zinc-300 hover:text-white disabled:opacity-40 disabled:pointer-events-none"
        >
          <RotateCcw size={13} />
          {resetting ? '恢复中…' : '恢复默认封面'}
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
