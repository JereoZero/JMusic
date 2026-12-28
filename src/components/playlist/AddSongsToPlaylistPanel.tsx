import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Search } from 'lucide-react'
import api from '../../api'
import { PRIMARY_COLOR_CSS_VAR, getOnPrimary } from '../../config/themes'
import { usePlaylistStore } from '../../stores/playlistStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { useDebouncedValue } from '../../hooks'
import { usePinyinEngine } from '../../hooks/usePinyinEngine'
import { loadPinyinEngine } from '../../utils/pinyinMatch'
import { searchSongs } from '../../utils/searchService'
import { formatDuration } from '../../utils/format'

/**
 * 「往指定歌单里挑歌」的内容面板：搜索 + 多选（已存在/隐藏歌曲不列出）。
 *
 * 挂在贴着按钮的 `PlaylistPickerPopover` 里，不再使用全屏遮罩弹窗。
 */
export default function AddSongsToPlaylistPanel({
  playlistId,
  playlistName,
  onClose,
}: {
  playlistId: string
  playlistName: string
  onClose: () => void
}) {
  const primaryColor = PRIMARY_COLOR_CSS_VAR
  const allSongs = useLibraryStore((s) => s.songs)
  const hiddenPaths = useLibraryStore((s) => s.hiddenPaths)
  const addSongsToPlaylist = usePlaylistStore((s) => s.addSongsToPlaylist)

  const [existing, setExisting] = useState<Set<string> | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const debouncedQuery = useDebouncedValue(query, 200)
  const pinyinVersion = usePinyinEngine()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!query.trim()) return
    void loadPinyinEngine().catch(() => {})
  }, [query])

  useEffect(() => {
    let cancelled = false
    api
      .getPlaylistSongs(playlistId)
      .then((songs) => {
        if (!cancelled) setExisting(new Set(songs.map((song) => song.path)))
      })
      .catch((err) => {
        if (cancelled) return
        setExisting(new Set())
        setError(err instanceof Error ? err.message : '加载歌单歌曲失败')
      })
    return () => {
      cancelled = true
    }
  }, [playlistId])

  const candidates = useMemo(() => {
    void pinyinVersion
    if (!existing) return []
    const available = allSongs.filter(
      (song) => !existing.has(song.path) && !hiddenPaths.has(song.path)
    )
    return searchSongs(available, debouncedQuery)
  }, [allSongs, existing, hiddenPaths, debouncedQuery, pinyinVersion])

  const allVisibleSelected =
    candidates.length > 0 && candidates.every((song) => selected.has(song.path))

  const toggle = (path: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  const toggleAllVisible = () => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (allVisibleSelected) candidates.forEach((song) => next.delete(song.path))
      else candidates.forEach((song) => next.add(song.path))
      return next
    })
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (selected.size === 0 || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await addSongsToPlaylist(playlistId, Array.from(selected))
      toast(`已将 ${selected.size} 首加入歌单「${playlistName}」`)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '添加失败')
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="px-1 pb-1 flex min-h-0 flex-col">
      <p className="pb-2 text-[11px] text-zinc-500 shrink-0">
        从曲库挑选歌曲加入「{playlistName}」
      </p>
      <div className="relative mb-3 shrink-0">
        <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索歌曲、歌手、专辑..."
          aria-label="搜索歌曲"
          className="w-full h-10 pl-10 pr-4 rounded-full bg-[var(--surface-3)] border border-[color:var(--hairline)] text-[13px] text-white placeholder:text-zinc-600 focus:outline-hidden focus:border-[var(--primary-color)] transition-colors"
        />
      </div>

      <div className="flex items-center justify-between mb-1.5 text-[11px] text-zinc-500 shrink-0">
        <span className="tabular-nums">
          {existing === null ? '加载曲库中...' : `可添加 ${candidates.length} 首`}
        </span>
        {candidates.length > 0 && (
          <button
            type="button"
            onClick={toggleAllVisible}
            className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] px-2.5 h-7 rounded-full text-[11px] font-medium"
            style={{ color: primaryColor }}
          >
            {allVisibleSelected ? '取消全选' : '全选当前结果'}
          </button>
        )}
      </div>

      <div
        className="max-h-[300px] min-h-0 overflow-y-auto overscroll-contain -mx-1 px-1 space-y-0.5"
        data-playlist-options
      >
        {existing === null ? (
          <p className="py-10 text-center text-[12px] text-zinc-600">加载中...</p>
        ) : candidates.length === 0 ? (
          <p className="py-10 text-center text-[12px] text-zinc-600">
            {allSongs.length === 0
              ? '曲库暂无歌曲'
              : debouncedQuery.trim()
                ? '没有匹配的歌曲'
                : '曲库歌曲已全部在歌单中'}
          </p>
        ) : (
          candidates.map((song) => (
            <label
              key={song.path}
              className="flex items-center gap-3 px-3 py-2 rounded-[16px] hover:bg-white/[0.05] cursor-pointer select-none"
            >
              <input
                type="checkbox"
                checked={selected.has(song.path)}
                onChange={() => toggle(song.path)}
                className="w-4 h-4 shrink-0 accent-[var(--primary-color)]"
              />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] text-white truncate">{song.title}</p>
                <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                  {song.artist} · {song.album}
                </p>
              </div>
              <span className="text-[11px] text-zinc-600 tabular-nums shrink-0">
                {formatDuration(song.duration)}
              </span>
            </label>
          ))
        )}
      </div>

      {error && <p className="text-[12px] text-red-400 mt-2 shrink-0">{error}</p>}

      <div className="flex items-center justify-between mt-3 pt-3 border-t border-[color:var(--hairline)] shrink-0">
        <span className="text-[11px] text-zinc-500 tabular-nums">已选 {selected.size} 首</span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.97] px-5 h-10 rounded-full text-[13px] font-medium text-zinc-300 hover:text-white"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={selected.size === 0 || submitting}
            className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.97] px-5 h-10 rounded-full text-[13px] font-semibold"
            style={{ backgroundColor: primaryColor, color: getOnPrimary(primaryColor) }}
          >
            {submitting ? '添加中...' : `添加${selected.size > 0 ? ` (${selected.size})` : ''}`}
          </button>
        </div>
      </div>
    </form>
  )
}
