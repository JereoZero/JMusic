import { useRef } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { useArtistCoverDialogStore } from '../stores/artistCoverDialogStore'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap'
import { useBlockingOverlay } from '../stores/overlayStore'
import { GRAVITY_EASE, GRAVITY_IN_EASE } from '../utils/motion'
import Tooltip from './Tooltip'
import ArtistCoverPicker from './artist/ArtistCoverPicker'

/** 全局歌手头像封面选择弹窗：样式与歌单弹窗一致 */
export default function ArtistCoverDialog() {
  const artist = useArtistCoverDialogStore((s) => s.artist)
  const close = useArtistCoverDialogStore((s) => s.close)

  const dialogRef = useRef<HTMLDivElement>(null)
  const open = Boolean(artist)
  useEscapeLayer(open, close)
  useBlockingOverlay(open)
  useModalFocusTrap({ active: open, containerRef: dialogRef })

  return (
    <AnimatePresence>
      {artist && (
        <motion.div
          key={`artist-cover-${artist.key}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 bg-[var(--scrim)] z-[100] flex items-center justify-center p-4"
          data-no-drag
          onClick={close}
        >
          <motion.div
            ref={dialogRef}
            tabIndex={-1}
            initial={{ scale: 0.94, opacity: 0, y: 14 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{
              scale: 0.96,
              opacity: 0,
              y: 8,
              transition: { duration: 0.18, ease: GRAVITY_IN_EASE },
            }}
            transition={{ duration: 0.36, ease: GRAVITY_EASE }}
            className="theme-overlay w-full max-w-[480px] bg-[var(--surface-2)] border border-[color:var(--hairline)] rounded-[28px] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.7)] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="更换歌手头像封面"
          >
            <div className="px-6 pt-5 pb-4 flex items-center justify-between gap-3">
              <h3 className="text-[17px] font-semibold text-white tracking-[-0.01em] truncate">
                更换歌手头像封面
              </h3>
              <Tooltip label="关闭" side="bottom" align="right">
                <button
                  type="button"
                  onClick={close}
                  className="m3-state dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] p-2 rounded-full text-zinc-400 hover:text-white shrink-0"
                  aria-label="关闭"
                >
                  <X size={16} />
                </button>
              </Tooltip>
            </div>
            <ArtistCoverPicker artist={artist} onClose={close} />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
