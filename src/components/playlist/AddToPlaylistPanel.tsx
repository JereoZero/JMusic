import { useEffect, useState, type FormEvent } from 'react'
import { coverDataUrl } from '../../utils/coverImage'
import { toast } from 'sonner'
import { Heart, ListMusic, Plus } from 'lucide-react'
import { PRIMARY_COLOR_CSS_VAR, getOnPrimary } from '../../config/themes'
import { usePlaylistStore } from '../../stores/playlistStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { useSongCover } from '../../hooks/useSongCover'
import type { PlaylistSummary } from '../../types'

export const PLAYLIST_INPUT_CLASS =
  'w-full h-10 px-4 rounded-full bg-[var(--surface-3)] border border-[color:var(--hairline)] text-[13px] text-white placeholder:text-zinc-600 focus:outline-hidden focus:border-[var(--primary-color)] transition-colors'

const ROW_CLASS = 'm3-state w-full flex items-center gap-3 px-3 py-2 rounded-[12px] text-left'

/** 平面小封面：自动显示歌单页使用的专辑封面（无封面时用扁平图标占位） */
function PlaylistRowCover({ coverPath }: { coverPath: string | null }) {
  const { cover } = useSongCover(coverPath ?? '', 'small')
  return (
    <div className="w-9 h-9 rounded-[8px] shrink-0 overflow-hidden bg-[var(--surface-3)] flex items-center justify-center">
      {cover ? (
        <img
          src={coverDataUrl(cover) ?? ''}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="w-full h-full object-cover"
        />
      ) : (
        <ListMusic size={16} className="text-zinc-500" />
      )}
    </div>
  )
}

/**
 * 「把歌曲加入歌单」的内容面板：选择已有歌单，或现场新建后加入。
 *
 * 挂在贴着按钮的非遮罩浮层（`PlaylistPickerPopover`）里；
 * 加入成功后关闭浮层，并用轻量文字 toast 告知加入了哪里（不遮挡其他区域）。
 */
export default function AddToPlaylistPanel({
  paths,
  onClose,
  initialCreating = false,
  sourceLabel,
}: {
  paths: string[]
  onClose: () => void
  initialCreating?: boolean
  /** 来源上下文（如「专辑《黑马》」），用于添加成功提示 */
  sourceLabel?: string
}) {
  const primaryColor = PRIMARY_COLOR_CSS_VAR
  const playlists = usePlaylistStore((s) => s.playlists)
  const isLoading = usePlaylistStore((s) => s.isLoading)
  const hasLoaded = usePlaylistStore((s) => s.hasLoaded)
  const fetchPlaylists = usePlaylistStore((s) => s.fetchPlaylists)
  const addSongsToPlaylist = usePlaylistStore((s) => s.addSongsToPlaylist)
  const createPlaylist = usePlaylistStore((s) => s.createPlaylist)
  const likedPaths = useLibraryStore((s) => s.likedPaths)
  const batchToggleLike = useLibraryStore((s) => s.batchToggleLike)

  const [creating, setCreating] = useState(initialCreating)
  const [newName, setNewName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  // 新建歌单成功后若加歌失败，保留该歌单，重试只补加歌曲，避免重复创建同名歌单
  const [createdPlaylist, setCreatedPlaylist] = useState<PlaylistSummary | null>(null)

  useEffect(() => {
    // 已成功加载过（含空列表）时直接复用 store；首次失败保持未加载并展示失败态，重试/重开再请求
    if (hasLoaded) {
      setLoadFailed(false)
      return
    }
    let cancelled = false
    setLoadFailed(false)
    void fetchPlaylists().then(() => {
      if (!cancelled && !usePlaylistStore.getState().hasLoaded) setLoadFailed(true)
    })
    return () => {
      cancelled = true
    }
  }, [fetchPlaylists, hasLoaded, loadAttempt])

  useEffect(() => {
    if (initialCreating) setCreating(true)
  }, [initialCreating])

  const handlePick = async (playlist: PlaylistSummary) => {
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const added = await addSongsToPlaylist(playlist.id, paths)
      const skipped = Math.max(0, paths.length - added)
      if (added === 0) {
        // 重复添加时如实反馈，而不是继续提示成功
        toast(`这些歌曲已在歌单「${playlist.name}」中`, { duration: 1800 })
      } else if (skipped > 0) {
        toast(
          sourceLabel
            ? `已将${sourceLabel}的 ${added} 首歌添加到歌单「${playlist.name}」，${skipped} 首已在歌单中`
            : `已添加 ${added} 首到歌单「${playlist.name}」，${skipped} 首已在歌单中`
        )
      } else if (sourceLabel) {
        toast(`已将${sourceLabel}的 ${paths.length} 首歌添加到歌单「${playlist.name}」`)
      } else {
        toast(
          paths.length > 1
            ? `已将 ${paths.length} 首添加到歌单「${playlist.name}」`
            : `已添加到歌单「${playlist.name}」`
        )
      }
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '添加失败')
      setSubmitting(false)
    }
  }

  const handleAddToLiked = async () => {
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const targetPaths = paths.filter((path) => !likedPaths.has(path))
      const alreadyLiked = paths.length - targetPaths.length
      if (targetPaths.length === 0) {
        toast('这些歌曲已在「我喜欢」中', { duration: 1800 })
        onClose()
        return
      }
      // 与批量喜欢同一套接口；静默调用避免通用批量提示覆盖「加入我喜欢」的专属文案
      await batchToggleLike(targetPaths, true, { silent: true })
      // batchToggleLike 部分失败时会刷新 likedPaths 而不抛错，必须按最终喜欢状态判断实际结果
      const finalLiked = useLibraryStore.getState().likedPaths
      const added = targetPaths.filter((path) => finalLiked.has(path)).length
      const failed = targetPaths.length - added
      if (failed > 0) {
        setError(
          added > 0
            ? `已添加 ${added} 首到「我喜欢」，${failed} 首添加失败，请重试`
            : '添加到「我喜欢」失败，请重试'
        )
        setSubmitting(false)
        return
      }
      if (alreadyLiked > 0) {
        toast(`已添加 ${added} 首到「我喜欢」，${alreadyLiked} 首已喜欢`)
      } else {
        toast(paths.length > 1 ? `已将 ${added} 首添加到「我喜欢」` : '已添加到「我喜欢」')
      }
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '添加到喜欢失败')
      setSubmitting(false)
    }
  }

  const handleCreateAndAdd = async (e: FormEvent) => {
    e.preventDefault()
    const name = newName.trim()
    if (!name || submitting) return
    setSubmitting(true)
    setError(null)
    let target = createdPlaylist
    let createdNow = false
    try {
      if (!target) {
        target = await createPlaylist(name)
        createdNow = true
        setCreatedPlaylist(target)
      }
      const added = await addSongsToPlaylist(target.id, paths)
      toast(
        sourceLabel
          ? createdNow
            ? `已新建歌单「${target.name}」并添加${sourceLabel}的 ${added} 首歌`
            : `已将${sourceLabel}的 ${added} 首歌添加到歌单「${target.name}」`
          : createdNow
            ? paths.length > 1
              ? `已新建歌单「${target.name}」并添加 ${added} 首`
              : `已新建歌单「${target.name}」并添加歌曲`
            : paths.length > 1
              ? `已将 ${added} 首添加到歌单「${target.name}」`
              : `已添加到歌单「${target.name}」`
      )
      setCreatedPlaylist(null)
      onClose()
    } catch (err) {
      const detail = err instanceof Error ? err.message : '创建失败'
      setError(target ? `歌单「${target.name}」已创建，${detail}` : detail)
      setSubmitting(false)
    }
  }

  if (creating) {
    return (
      <form
        onSubmit={handleCreateAndAdd}
        className="space-y-2.5 min-h-0 overflow-y-auto overscroll-contain"
      >
        <p className="text-[12px] text-zinc-500">新建歌单并把这 {paths.length} 首加进去</p>
        <input
          autoFocus
          type="text"
          maxLength={60}
          value={newName}
          disabled={submitting || createdPlaylist !== null}
          onChange={(e) => {
            setNewName(e.target.value)
            setError(null)
          }}
          placeholder="歌单名称"
          aria-label="歌单名称"
          className={PLAYLIST_INPUT_CLASS}
        />
        {error && <p className="text-[12px] text-red-400">{error}</p>}
        <div className="flex justify-end gap-1.5">
          <button
            type="button"
            onClick={() => {
              setCreating(false)
              setError(null)
              setNewName('')
              setCreatedPlaylist(null)
            }}
            disabled={submitting}
            className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.97] px-4 h-9 rounded-full text-[13px] font-medium text-zinc-300 hover:text-white"
          >
            返回
          </button>
          <button
            type="submit"
            disabled={!newName.trim() || submitting}
            className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.97] px-4 h-9 rounded-full text-[13px] font-semibold"
            style={{ backgroundColor: primaryColor, color: getOnPrimary(primaryColor) }}
          >
            {submitting ? '处理中...' : createdPlaylist ? '重试添加' : '新建并添加'}
          </button>
        </div>
      </form>
    )
  }

  return (
    <div className="flex min-h-0 flex-col">
      <p className="px-1 pb-2 text-[11px] text-zinc-500 shrink-0">{`选择歌单 · 已选 ${paths.length} 首`}</p>
      <div
        className="max-h-56 min-h-0 overflow-y-auto overscroll-contain -mx-1 px-1 space-y-0.5"
        data-playlist-options
      >
        {/* 固定第一项：直接加入「我喜欢」，不用先建歌单 */}
        <button
          type="button"
          onClick={() => void handleAddToLiked()}
          disabled={submitting}
          className={ROW_CLASS}
        >
          <div className="w-9 h-9 rounded-[8px] shrink-0 flex items-center justify-center bg-[var(--surface-3)]">
            <Heart size={16} fill="currentColor" style={{ color: primaryColor }} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-white truncate">我喜欢</p>
            <p className="text-[11px] text-zinc-500 tabular-nums">{likedPaths.size} 首</p>
          </div>
          <Plus size={15} className="text-zinc-500 shrink-0" />
        </button>
        <div className="my-1 h-px bg-[color:var(--hairline)]" role="separator" />
        {playlists.map((playlist) => (
          <button
            key={playlist.id}
            type="button"
            onClick={() => void handlePick(playlist)}
            disabled={submitting}
            className={ROW_CLASS}
          >
            <PlaylistRowCover coverPath={playlist.cover_path} />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-white truncate">{playlist.name}</p>
              <p className="text-[11px] text-zinc-500 tabular-nums">{playlist.song_count} 首</p>
            </div>
            <Plus size={15} className="text-zinc-500 shrink-0" />
          </button>
        ))}
        {playlists.length === 0 && (
          <div className="py-6 text-center text-[12px] text-zinc-500">
            {isLoading || (!hasLoaded && !loadFailed) ? (
              '加载中...'
            ) : loadFailed ? (
              <div className="space-y-2">
                <p className="text-red-400">加载歌单失败</p>
                <button
                  type="button"
                  onClick={() => setLoadAttempt((n) => n + 1)}
                  className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] inline-flex h-7 items-center justify-center rounded-full bg-white/[0.06] px-3 text-[12px] font-medium text-zinc-200 hover:text-white"
                >
                  重试加载歌单
                </button>
              </div>
            ) : (
              '还没有歌单，先新建一个吧'
            )}
          </div>
        )}
      </div>
      {error && <p className="px-1 pt-2 text-[12px] text-red-400 shrink-0">{error}</p>}
      <div className="mt-2 pt-2 border-t border-[color:var(--hairline)] flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            setCreating(true)
            setError(null)
          }}
          disabled={submitting}
          className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-medium bg-white/[0.06] text-zinc-200"
        >
          <Plus size={14} />
          新建歌单
        </button>
        <button
          type="button"
          onClick={onClose}
          className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] h-8 px-3 rounded-full text-[12px] font-medium text-zinc-400 hover:text-white"
        >
          取消
        </button>
      </div>
    </div>
  )
}
