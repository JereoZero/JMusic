import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Search, X } from 'lucide-react'
import { toast } from 'sonner'
import api from '../api'
import { useThemeStore } from '../stores/themeStore'
import { THEMES, getOnPrimary } from '../config/themes'
import { usePlaylistStore } from '../stores/playlistStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { useLibraryStore } from '../stores/libraryStore'
import { useDebouncedValue } from '../hooks'
import { filterSongs } from '../utils/songUtils'
import { formatDuration } from '../utils/format'
import AddToPlaylistPanel, { PLAYLIST_INPUT_CLASS } from './playlist/AddToPlaylistPanel'

const INPUT_CLASS = PLAYLIST_INPUT_CLASS

/** 统一的歌单模态框外壳：M3 对话框形状（28px 圆角）+ Esc 关闭 + 遮罩点击关闭 */
function DialogShell({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        // capture 阶段吞掉 ESC：避免冒泡到全局热键（清空搜索 / 详情页返回）
        e.stopImmediatePropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.92, opacity: 0, y: 8 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.92, opacity: 0, y: 8 }}
        transition={{ duration: 0.25, ease: [0.2, 0, 0, 1] }}
        className="w-full max-w-[400px] bg-[var(--surface-2)] border border-[color:var(--hairline)] rounded-[28px] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.7)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="px-6 pt-5 pb-4 flex items-center justify-between gap-3">
          <h3 className="text-[17px] font-semibold text-white tracking-[-0.01em] truncate">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="m3-state p-2 rounded-full text-zinc-400 hover:text-white flex-shrink-0"
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>
        {children}
      </motion.div>
    </motion.div>
  )
}

interface PlaylistNameFormProps {
  initialName: string
  confirmText: string
  onSubmit: (name: string) => Promise<void>
  onCancel: () => void
}

/** 新建 / 重命名歌单共用的名称表单（原生 form 提交：Enter 即可确认） */
function PlaylistNameForm({ initialName, confirmText, onSubmit, onCancel }: PlaylistNameFormProps) {
  const primaryColor = useThemeStore((s) => THEMES[s.currentThemeId].primary)
  const [name, setName] = useState(initialName)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const trimmed = name.trim()

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!trimmed || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await onSubmit(trimmed)
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败')
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="px-6 pb-5 space-y-3">
      <input
        autoFocus
        type="text"
        maxLength={60}
        value={name}
        onChange={(e) => {
          setName(e.target.value)
          setError(null)
        }}
        placeholder="例如：通勤路上"
        aria-label="歌单名称"
        className={INPUT_CLASS}
      />
      {error && <p className="text-[12px] text-red-400">{error}</p>}
      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="m3-state px-5 h-10 rounded-full text-[13px] font-medium text-zinc-300 hover:text-white"
        >
          取消
        </button>
        <button
          type="submit"
          disabled={!trimmed || submitting}
          className="m3-state px-5 h-10 rounded-full text-[13px] font-semibold active:scale-[0.98]"
          style={{ backgroundColor: primaryColor, color: getOnPrimary(primaryColor) }}
        >
          {submitting ? '处理中...' : confirmText}
        </button>
      </div>
    </form>
  )
}

/** 向指定歌单挑选曲库歌曲加入：搜索 + 多选（已存在/隐藏歌曲不列出） */
function AddSongsToPlaylistDialog({
  playlistId,
  playlistName,
  onClose,
}: {
  playlistId: string
  playlistName: string
  onClose: () => void
}) {
  const primaryColor = useThemeStore((s) => THEMES[s.currentThemeId].primary)
  const allSongs = useLibraryStore((s) => s.songs)
  const hiddenPaths = useLibraryStore((s) => s.hiddenPaths)
  const addSongsToPlaylist = usePlaylistStore((s) => s.addSongsToPlaylist)

  const [existing, setExisting] = useState<Set<string> | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const debouncedQuery = useDebouncedValue(query, 200)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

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
    if (!existing) return []
    const available = allSongs.filter(
      (song) => !existing.has(song.path) && !hiddenPaths.has(song.path)
    )
    return filterSongs(available, debouncedQuery)
  }, [allSongs, existing, hiddenPaths, debouncedQuery])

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
      const added = await addSongsToPlaylist(playlistId, Array.from(selected))
      toast.success(
        added > 0 ? `已添加 ${added} 首到「${playlistName}」` : `所选歌曲已在「${playlistName}」中`
      )
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '添加失败')
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="px-6 pb-5">
      <div className="relative mb-3">
        <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索歌曲、歌手、专辑..."
          aria-label="搜索歌曲"
          className="w-full h-10 pl-10 pr-4 rounded-full bg-[var(--surface-3)] border border-[color:var(--hairline)] text-[13px] text-white placeholder-zinc-600 focus:outline-none focus:border-[var(--primary-color)] transition-colors"
        />
      </div>

      <div className="flex items-center justify-between mb-1.5 text-[11px] text-zinc-500">
        <span className="tabular-nums">
          {existing === null ? '加载曲库中...' : `可添加 ${candidates.length} 首`}
        </span>
        {candidates.length > 0 && (
          <button
            type="button"
            onClick={toggleAllVisible}
            className="m3-state px-2.5 h-7 rounded-full text-[11px] font-medium"
            style={{ color: primaryColor }}
          >
            {allVisibleSelected ? '取消全选' : '全选当前结果'}
          </button>
        )}
      </div>

      <div className="max-h-[300px] overflow-y-auto -mx-2 px-2 space-y-0.5">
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
                className="w-4 h-4 flex-shrink-0 accent-[var(--primary-color)]"
              />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] text-white truncate">{song.title}</p>
                <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                  {song.artist} · {song.album}
                </p>
              </div>
              <span className="text-[11px] text-zinc-600 tabular-nums flex-shrink-0">
                {formatDuration(song.duration)}
              </span>
            </label>
          ))
        )}
      </div>

      {error && <p className="text-[12px] text-red-400 mt-2">{error}</p>}

      <div className="flex items-center justify-between mt-3 pt-3 border-t border-[color:var(--hairline)]">
        <span className="text-[11px] text-zinc-500 tabular-nums">已选 {selected.size} 首</span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="m3-state px-5 h-10 rounded-full text-[13px] font-medium text-zinc-300 hover:text-white"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={selected.size === 0 || submitting}
            className="m3-state px-5 h-10 rounded-full text-[13px] font-semibold active:scale-[0.98]"
            style={{ backgroundColor: primaryColor, color: getOnPrimary(primaryColor) }}
          >
            {submitting ? '添加中...' : `添加${selected.size > 0 ? ` (${selected.size})` : ''}`}
          </button>
        </div>
      </div>
    </form>
  )
}

export default function PlaylistDialogs() {
  const dialog = usePlaylistDialogStore((s) => s.dialog)
  const close = usePlaylistDialogStore((s) => s.close)
  const createPlaylist = usePlaylistStore((s) => s.createPlaylist)
  const renamePlaylist = usePlaylistStore((s) => s.renamePlaylist)

  const title = !dialog
    ? ''
    : dialog.kind === 'create'
      ? '新建歌单'
      : dialog.kind === 'rename'
        ? '重命名歌单'
        : dialog.kind === 'add'
          ? '添加到歌单'
          : `添加歌曲到「${dialog.playlistName}」`

  const dialogKey = !dialog
    ? 'none'
    : dialog.kind === 'rename'
      ? `rename-${dialog.playlist.id}`
      : dialog.kind === 'add'
        ? `add-${dialog.paths.length}-${dialog.paths[0] ?? ''}`
        : dialog.kind === 'addSongs'
          ? `addSongs-${dialog.playlistId}`
          : 'create'

  return (
    <AnimatePresence>
      {dialog && (
        <DialogShell key={dialogKey} title={title} onClose={close}>
          {dialog.kind === 'create' && (
            <PlaylistNameForm
              initialName=""
              confirmText="创建"
              onCancel={close}
              onSubmit={async (name) => {
                await createPlaylist(name)
                toast.success(`已创建歌单「${name}」`)
                close()
              }}
            />
          )}
          {dialog.kind === 'rename' && (
            <PlaylistNameForm
              initialName={dialog.playlist.name}
              confirmText="保存"
              onCancel={close}
              onSubmit={async (name) => {
                await renamePlaylist(dialog.playlist.id, name)
                toast.success('已重命名歌单')
                close()
              }}
            />
          )}
          {dialog.kind === 'add' && !dialog.anchor && (
            <div className="px-6 pb-5">
              <AddToPlaylistPanel paths={dialog.paths} onClose={close} />
            </div>
          )}
          {dialog.kind === 'addSongs' && (
            <AddSongsToPlaylistDialog
              playlistId={dialog.playlistId}
              playlistName={dialog.playlistName}
              onClose={close}
            />
          )}
        </DialogShell>
      )}
    </AnimatePresence>
  )
}
