import { useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X } from 'lucide-react'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { useModalFocusTrap } from '../hooks/useModalFocusTrap'
import { useBlockingOverlay } from '../stores/overlayStore'
import Tooltip from './Tooltip'
import { GRAVITY_EASE, GRAVITY_IN_EASE } from '../utils/motion'
import { MOD_KEY_LABEL, SHIFT_KEY_LABEL } from '../utils/platform'

interface ShortcutGroup {
  title: string
  items: Array<{ keys: string; description: string }>
}

function getShortcutGroups(): ShortcutGroup[] {
  const mod = MOD_KEY_LABEL
  const shift = SHIFT_KEY_LABEL
  return [
    {
      title: '播放',
      items: [
        { keys: 'Space', description: '播放 / 暂停' },
        { keys: `${mod} ← / →`, description: '上一首 / 下一首' },
        { keys: '← / →', description: '快退 / 快进 5 秒' },
        { keys: '↑ / ↓', description: '音量 ±10%' },
      ],
    },
    {
      title: '常用',
      items: [
        { keys: `${mod} K`, description: '全局搜索' },
        { keys: `${mod} L`, description: '歌词页' },
        { keys: `${mod} ${shift} M`, description: 'mini 模式' },
        { keys: `${mod} ,`, description: '设置' },
      ],
    },
  ]
}

const SHORTCUT_GROUPS = getShortcutGroups()

interface ShortcutsHelpProps {
  open: boolean
  onClose: () => void
}

export default function ShortcutsHelp({ open, onClose }: ShortcutsHelpProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  useEscapeLayer(open, onClose)
  useBlockingOverlay(open)
  useModalFocusTrap({ active: open, containerRef: dialogRef, initialFocusRef: closeButtonRef })

  return (
    <AnimatePresence>
      {open && (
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
            className="theme-overlay w-full max-w-md bg-[var(--surface-2)] border border-[color:var(--hairline)] rounded-[28px] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.7)] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="键盘快捷键"
          >
            <div className="flex items-center justify-between px-6 py-4 hairline-b">
              <h3 className="text-[16px] font-semibold text-white tracking-[-0.01em]">
                键盘快捷键
              </h3>
              <Tooltip label="关闭" side="bottom" align="right">
                <button
                  ref={closeButtonRef}
                  onClick={onClose}
                  className="m3-state dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] p-2 rounded-full text-zinc-400 hover:text-white"
                  aria-label="关闭"
                >
                  <X size={16} />
                </button>
              </Tooltip>
            </div>

            <div className="px-6 py-5 space-y-5 max-h-[70vh] overflow-y-auto">
              {SHORTCUT_GROUPS.map((group) => (
                <div key={group.title}>
                  <h4 className="eyebrow mb-2.5">{group.title}</h4>
                  <ul className="space-y-2">
                    {group.items.map((item) => (
                      <li
                        key={item.keys}
                        className="flex items-center justify-between gap-3 text-sm"
                      >
                        <span className="text-zinc-300">{item.description}</span>
                        <kbd className="text-[11px] font-mono px-2 py-1 rounded-[8px] bg-[var(--surface-3)] border border-[color:var(--hairline)] text-zinc-200 whitespace-nowrap">
                          {item.keys}
                        </kbd>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <div className="px-6 py-3 border-t border-[color:var(--hairline)] text-center text-[11px] text-zinc-600">
              按 Esc 关闭
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
