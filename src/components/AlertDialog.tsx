import { useEffect, useRef } from 'react'
import { AlertTriangle } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { GRAVITY_EASE, GRAVITY_IN_EASE } from '../utils/motion'
import { useDialogStore } from '../stores/dialogStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { getOnPrimary } from '../config/themes'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { isEditableElement, isImeComposing } from '../utils/keyboard'

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

function getFocusableElements(dialog: HTMLElement | null): HTMLElement[] {
  if (!dialog) return []
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getAttribute('aria-hidden') !== 'true' && !el.hasAttribute('hidden')
  )
}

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
  const dialogRef = useRef<HTMLDivElement>(null)
  const confirmButtonRef = useRef<HTMLButtonElement>(null)

  // ESC 走全局分层栈（确认框永远在队列面板 / 详情页之上）
  useEscapeLayer(open, () => resolve(false))

  // 模态焦点陷阱：Tab/Shift+Tab 只在对话框内循环，外部焦点强制拉回；关闭后恢复触发元素焦点
  useEffect(() => {
    if (!open) return
    const dialog = dialogRef.current
    if (!dialog) return

    const previous = useDialogStore.getState().restoreFocus
    if (!dialog.contains(document.activeElement)) {
      ;(confirmButtonRef.current ?? dialog).focus({ preventScroll: true })
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const currentDialog = dialogRef.current
      if (!currentDialog) return
      const focusables = getFocusableElements(currentDialog)
      if (focusables.length === 0) {
        e.preventDefault()
        currentDialog.focus({ preventScroll: true })
        return
      }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement
      if (e.shiftKey) {
        if (active === first || !(active instanceof Node) || !currentDialog.contains(active)) {
          e.preventDefault()
          last.focus({ preventScroll: true })
        }
      } else if (active === last || !(active instanceof Node) || !currentDialog.contains(active)) {
        e.preventDefault()
        first.focus({ preventScroll: true })
      }
    }

    const onFocusIn = (e: FocusEvent) => {
      const currentDialog = dialogRef.current
      if (!currentDialog) return
      const target = e.target
      if (target instanceof Node && currentDialog.contains(target)) return
      const focusables = getFocusableElements(currentDialog)
      ;(focusables[0] ?? currentDialog).focus({ preventScroll: true })
    }

    window.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('focusin', onFocusIn)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('focusin', onFocusIn)
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  }, [open])

  // Enter 确认（焦点在按钮上时让浏览器原生 click 触发，避免双重 resolve）
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || isImeComposing(e)) return
      const dialog = dialogRef.current
      const target = e.target
      // 只处理确认框内部的 Enter：焦点在命令面板/对话框外输入框时不得被全局 capture 误确认
      if (!dialog || !(target instanceof Node) || !dialog.contains(target)) return
      if (isEditableElement(target)) return
      const active = document.activeElement
      // 焦点在按钮上时让浏览器原生 click 触发（Enter 激活取消/确认按钮），避免双重 resolve
      if (active instanceof HTMLButtonElement && dialog.contains(active)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      resolve(true)
    }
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
          className="fixed inset-0 bg-[var(--scrim)] z-[100] flex items-center justify-center p-4"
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
            ref={dialogRef}
            className="theme-overlay w-full max-w-[360px] bg-[var(--surface-2)] border border-[color:var(--hairline)] rounded-[28px] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.7)] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            tabIndex={-1}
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
                ref={confirmButtonRef}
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
