import { useEffect } from 'react'
import { AlertTriangle } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { GRAVITY_EASE, GRAVITY_IN_EASE } from '../utils/motion'
import { useDialogStore } from '../stores/dialogStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { getOnPrimary } from '../config/themes'

/**
 * 全局确认对话框组件。挂载一次即可，通过 confirmDialog() 编程式触发。
 * 替换浏览器原生 confirm()，按 Material 3 基本对话框（圆角 28dp、居中内容、
 * 胶囊按钮）重做，进入/退出使用 emphasized 缓动。
 */
export default function AlertDialog() {
  const { open, options, resolve } = useDialogStore()
  const primaryColor = useThemeStore(selectPrimaryColor)
  const isDanger = options?.variant === 'danger'
  const accent = isDanger ? '#dc2626' : primaryColor

  // ESC 取消、Enter 确认（焦点在按钮上时让浏览器原生 click 触发，避免双重 resolve）
  // 用 capture 阶段 + stopImmediatePropagation 吞掉 ESC，避免冒泡到其他全局监听器
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        resolve(false)
      } else if (e.key === 'Enter') {
        const active = document.activeElement
        if (active && active.tagName === 'BUTTON') {
          return
        }
        e.preventDefault()
        e.stopImmediatePropagation()
        resolve(true)
      }
    }
    // capture 阶段优先于冒泡阶段的 react-hotkeys-hook 监听器
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, resolve])

  return (
    <AnimatePresence>
      {open && options && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4"
          data-no-drag
          onClick={() => resolve(false)}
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
            className="w-full max-w-[360px] bg-[var(--surface-2)] border border-[color:var(--hairline)] rounded-[28px] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.7)] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-modal="true"
            aria-label={options.title}
          >
            <div className="px-6 pt-6 pb-2 flex flex-col items-center text-center">
              {isDanger && (
                <div className="mb-4 w-12 h-12 rounded-full bg-red-500/15 flex items-center justify-center">
                  <AlertTriangle size={22} className="text-red-400" />
                </div>
              )}
              <h3 className="text-[18px] font-semibold text-white whitespace-pre-line tracking-[-0.01em]">
                {options.title}
              </h3>
              {options.description && (
                <p className="mt-2 text-[13.5px] leading-relaxed text-zinc-400 whitespace-pre-line">
                  {options.description}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-1.5 px-6 pb-5 pt-4">
              <button
                onClick={() => resolve(false)}
                className="m3-state px-5 h-10 rounded-full text-[13px] font-medium text-zinc-300 hover:text-white"
              >
                {options.cancelText ?? '取消'}
              </button>
              <button
                onClick={() => resolve(true)}
                autoFocus
                className="m3-state px-5 h-10 rounded-full text-[13px] font-semibold"
                style={{
                  backgroundColor: accent,
                  color: getOnPrimary(accent),
                }}
              >
                {options.confirmText ?? '确定'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
