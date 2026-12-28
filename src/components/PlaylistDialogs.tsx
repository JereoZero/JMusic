import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X } from 'lucide-react'
import { toast } from 'sonner'
import { PRIMARY_COLOR_CSS_VAR, getOnPrimary } from '../config/themes'
import { usePlaylistStore } from '../stores/playlistStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { PLAYLIST_INPUT_CLASS } from './playlist/AddToPlaylistPanel'
import PlaylistCoverPicker from './playlist/PlaylistCoverPicker'
import { cn } from '../utils/cn'
import Tooltip from './Tooltip'
import { GRAVITY_EASE, GRAVITY_IN_EASE } from '../utils/motion'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap'
import { useBlockingOverlay } from '../stores/overlayStore'

const INPUT_CLASS = PLAYLIST_INPUT_CLASS

/** 统一的歌单模态框外壳：M3 对话框形状（28px 圆角）+ Esc 关闭 + 遮罩点击关闭 */
function DialogShell({
  title,
  onClose,
  children,
  widthClassName = 'max-w-[400px]',
}: {
  title: string
  onClose: () => void
  children: ReactNode
  widthClassName?: string
}) {
  const dialogRef = useRef<HTMLDivElement>(null)
  useEscapeLayer(true, onClose)
  useBlockingOverlay(true)
  useModalFocusTrap({ active: true, containerRef: dialogRef })

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 bg-[var(--scrim)] z-[100] flex items-center justify-center p-4"
      data-no-drag
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.94, opacity: 0, y: 14 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{
          scale: 0.96,
          opacity: 0,
          y: 8,
          transition: { duration: 0.18, ease: GRAVITY_IN_EASE },
        }}
        transition={{ duration: 0.36, ease: GRAVITY_EASE }}
        ref={dialogRef}
        tabIndex={-1}
        className={cn(
          'theme-overlay w-full bg-[var(--surface-2)] border border-[color:var(--hairline)] rounded-[28px] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.7)] overflow-hidden',
          widthClassName
        )}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="px-6 pt-5 pb-4 flex items-center justify-between gap-3">
          <h3 className="text-[17px] font-semibold text-white tracking-[-0.01em] truncate">
            {title}
          </h3>
          <Tooltip label="关闭" side="bottom" align="right">
            <button
              type="button"
              onClick={onClose}
              className="m3-state dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] p-2 rounded-full text-zinc-400 hover:text-white shrink-0"
              aria-label="关闭"
            >
              <X size={16} />
            </button>
          </Tooltip>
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
  const primaryColor = PRIMARY_COLOR_CSS_VAR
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
          className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.97] px-5 h-10 rounded-full text-[13px] font-medium text-zinc-300 hover:text-white"
        >
          取消
        </button>
        <button
          type="submit"
          disabled={!trimmed || submitting}
          className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.97] px-5 h-10 rounded-full text-[13px] font-semibold"
          style={{ backgroundColor: primaryColor, color: getOnPrimary(primaryColor) }}
        >
          {submitting ? '处理中...' : confirmText}
        </button>
      </div>
    </form>
  )
}

export default function PlaylistDialogs() {
  const dialog = usePlaylistDialogStore((s) => s.dialog)
  const close = usePlaylistDialogStore((s) => s.close)
  const createPlaylist = usePlaylistStore((s) => s.createPlaylist)
  const renamePlaylist = usePlaylistStore((s) => s.renamePlaylist)

  // 加入歌单 / 往歌单添加歌曲改为非遮罩浮层（PlaylistPickerPopover），
  // 这里只负责新建 / 重命名歌单的居中表单。
  const modalDialog =
    dialog && (dialog.kind === 'create' || dialog.kind === 'rename' || dialog.kind === 'cover')
      ? dialog
      : null

  const title = !modalDialog
    ? ''
    : modalDialog.kind === 'create'
      ? '新建歌单'
      : modalDialog.kind === 'rename'
        ? '重命名歌单'
        : '切换歌单封面'

  const dialogKey = !modalDialog
    ? 'none'
    : modalDialog.kind === 'rename'
      ? `rename-${modalDialog.playlist.id}`
      : modalDialog.kind === 'cover'
        ? `cover-${modalDialog.playlist.id}`
        : 'create'

  return (
    <AnimatePresence>
      {modalDialog && (
        <DialogShell
          key={dialogKey}
          title={title}
          onClose={close}
          widthClassName={modalDialog.kind === 'cover' ? 'max-w-[480px]' : undefined}
        >
          {modalDialog.kind === 'create' && (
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
          {modalDialog.kind === 'rename' && (
            <PlaylistNameForm
              initialName={modalDialog.playlist.name}
              confirmText="保存"
              onCancel={close}
              onSubmit={async (name) => {
                await renamePlaylist(modalDialog.playlist.id, name)
                toast.success('已重命名歌单')
                close()
              }}
            />
          )}
          {modalDialog.kind === 'cover' && (
            <PlaylistCoverPicker playlist={modalDialog.playlist} onClose={close} />
          )}
        </DialogShell>
      )}
    </AnimatePresence>
  )
}
