import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FolderOpen, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import api from '../api'
import type { Song } from '../types'
import type { SongFileInfo } from '../types/generated/SongFileInfo'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap'
import { useOverlayPresence } from '../hooks/useOverlayPresence'
import { useBlockingOverlay } from '../stores/overlayStore'
import { copyTextToClipboard } from '../utils/clipboard'
import { formatDuration } from '../utils/format'
import { revealInFileManagerLabel } from '../utils/platform'

interface SongPropertiesDialogProps {
  song: Song | null
  onClose: () => void
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '未知'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[unitIndex]}`
}

function formatModified(ms: number | null): string {
  if (!ms) return '未知'
  try {
    return new Date(ms).toLocaleString('zh-CN', { hour12: false })
  } catch {
    return '未知'
  }
}

function Row({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 border-b border-[color:var(--hairline)] last:border-b-0">
      <span className="text-[12px] text-zinc-500 shrink-0 w-20">{label}</span>
      <span
        className={
          mono
            ? 'text-[12px] text-zinc-200 text-right break-all font-mono'
            : 'text-[12px] text-zinc-200 text-right break-words'
        }
      >
        {value}
      </span>
    </div>
  )
}

/** 歌曲属性弹窗：展示文件大小、格式、码率、采样率等音频信息。 */
export default function SongPropertiesDialog({
  song: activeSong,
  onClose,
}: SongPropertiesDialogProps) {
  const [info, setInfo] = useState<SongFileInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const dialogRef = useRef<HTMLDivElement>(null)
  const { value: song, leaving } = useOverlayPresence(activeSong)
  const open = Boolean(activeSong)
  useEscapeLayer(open, onClose)
  useBlockingOverlay(open)
  useModalFocusTrap({ active: open, containerRef: dialogRef })

  useEffect(() => {
    if (!activeSong) return
    let cancelled = false
    setInfo(null)
    setError(null)
    setLoading(true)
    api
      .getSongFileInfo(activeSong.path)
      .then((data) => {
        if (!cancelled) setInfo(data)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '读取歌曲属性失败')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [activeSong])

  if (!song) return null

  const revealLabel = revealInFileManagerLabel()
  const title = info?.title || song.title
  const artist = info?.artist || song.artist
  const album = info?.album || song.album
  const duration = info?.duration || song.duration

  const handleReveal = async () => {
    try {
      await api.revealSongInFolder(song.path)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '无法打开所在文件夹')
    }
  }
  const handleCopyPath = async () => {
    const ok = await copyTextToClipboard(song.path)
    if (ok) toast.success('已复制文件路径')
    else toast.error('复制失败')
  }

  const dialog = (
    <div
      className="overlay-dialog-scrim-in fixed inset-0 z-[140] flex items-center justify-center bg-[var(--scrim)] p-6"
      data-state={leaving ? 'closing' : 'open'}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={`歌曲属性：${song.title}`}
        className="overlay-dialog-in theme-overlay w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-[22px] border border-[color:var(--hairline)] bg-[var(--surface-2)] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.8)]"
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-[color:var(--hairline)]">
          <div className="min-w-0">
            <p className="eyebrow">歌曲属性</p>
            <h3 className="mt-1 text-[16px] font-semibold text-white truncate" title={title}>
              {title}
            </h3>
            <p className="mt-0.5 text-[12px] text-zinc-400 truncate">
              {artist || '未知歌手'}
              {album ? ` · ${album}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭歌曲属性"
            className="m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-5 py-3">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-zinc-400">
              <Loader2 size={16} className="animate-spin" />
              正在读取文件属性…
            </div>
          ) : (
            <>
              {error && (
                <p className="mb-3 rounded-[12px] bg-red-500/10 px-3 py-2 text-[12px] text-red-300">
                  {error}（以下为曲库记录信息）
                </p>
              )}
              <Row label="标题" value={title} />
              <Row label="歌手" value={artist || '未知'} />
              <Row label="专辑" value={album || '未知'} />
              {info?.track_number != null && (
                <Row label="曲目号" value={String(info.track_number)} />
              )}
              <Row label="时长" value={duration > 0 ? formatDuration(duration) : '未知'} />
              <Row
                label="格式"
                value={(info?.extension || song.path.split('.').pop() || '未知').toUpperCase()}
              />
              <Row label="码率" value={info?.bitrate_kbps ? `${info.bitrate_kbps} kbps` : '未知'} />
              <Row
                label="采样率"
                value={
                  info?.sample_rate_hz
                    ? `${(info.sample_rate_hz / 1000).toFixed(info.sample_rate_hz % 1000 === 0 ? 0 : 1)} kHz`
                    : '未知'
                }
              />
              <Row
                label="声道"
                value={
                  info?.channels == null
                    ? '未知'
                    : info.channels === 1
                      ? '单声道'
                      : info.channels === 2
                        ? '立体声'
                        : `${info.channels} 声道`
                }
              />
              {info?.bit_depth != null && <Row label="位深" value={`${info.bit_depth} bit`} />}
              <Row label="文件大小" value={info ? formatBytes(info.file_size) : '未知'} />
              <Row label="修改时间" value={formatModified(info?.modified_at_ms ?? null)} />
              <Row label="文件路径" value={info?.path || song.path} mono />
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 px-5 pb-4 pt-2">
          <button
            type="button"
            onClick={() => void handleReveal()}
            className="m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] inline-flex h-9 items-center gap-2 rounded-full border border-[color:var(--hairline)] px-4 text-[12px] text-zinc-200 hover:text-white"
          >
            <FolderOpen size={14} />
            {revealLabel}
          </button>
          <button
            type="button"
            onClick={() => void handleCopyPath()}
            className="m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] inline-flex h-9 items-center gap-2 rounded-full border border-[color:var(--hairline)] px-4 text-[12px] text-zinc-200 hover:text-white"
          >
            复制路径
          </button>
          <button
            type="button"
            onClick={onClose}
            className="m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] inline-flex h-9 items-center rounded-full bg-white/[0.08] px-5 text-[12px] font-medium text-white hover:bg-white/[0.14]"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  )

  return createPortal(dialog, document.body)
}
