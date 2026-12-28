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
      title: '播放控制',
      items: [
        { keys: 'Space', description: '播放 / 暂停（焦点在按钮或输入框时保留原生操作）' },
        { keys: `${mod} ←`, description: '上一首（>3s 时回到开头）' },
        { keys: `${mod} →`, description: '下一首' },
        { keys: '←', description: '快退 5 秒' },
        { keys: '→', description: '快进 5 秒' },
        { keys: '↑', description: '音量 +10%' },
        { keys: '↓', description: '音量 -10%' },
      ],
    },
    {
      title: '导航',
      items: [
        { keys: `${mod} F`, description: '聚焦当前视图的搜索框' },
        { keys: `${mod} K`, description: '全局搜索：歌曲 / 专辑 / 歌手 / 歌单' },
        { keys: `${mod} ,`, description: '打开 / 关闭设置' },
        { keys: `${mod} L`, description: '打开 / 关闭歌词页' },
        { keys: `${mod} ${shift} M`, description: '进入 / 退出 mini 模式' },
        { keys: 'Ctrl 1–6', description: '切换：我喜欢 / 历史 / 本地 / 专辑 / 歌单 / 已隐藏' },
        { keys: 'Alt ← / →', description: '返回 / 前进（详情页先关详情，也支持鼠标侧键）' },
        { keys: `${mod} /`, description: '打开 / 关闭快捷键帮助' },
        {
          keys: 'Esc',
          description: '按层级关闭：当前浮层/多选 → 详情 → 歌词 → mini → 设置 → 清空搜索',
        },
      ],
    },
    {
      title: '滑块（聚焦后）',
      items: [
        { keys: '← →', description: `进度 ±5 秒（${mod} ±10%）` },
        { keys: '↑ ↓', description: '音量 ±10%' },
        { keys: 'Home / End', description: '跳到开头 / 结尾（音量：满 / 静音）' },
        { keys: 'M', description: '音量滑块：切换静音' },
      ],
    },
    {
      title: '歌曲列表',
      items: [
        { keys: '单击', description: '播放该歌曲' },
        { keys: `${mod} 点击`, description: '切换单首选中' },
        { keys: `${shift} 点击`, description: '从上次位置到当前范围多选' },
        { keys: '↑ ↓ / Home / End', description: '在列表中移动活动行（PageUp / PageDown 翻页）' },
        { keys: `${shift} ↑ ↓`, description: '从锚点扩展多选' },
        { keys: 'Enter', description: '播放当前活动行' },
        { keys: `${mod} A`, description: '全选列表歌曲' },
        { keys: `${shift} F10 / 菜单键`, description: '打开活动行右键菜单' },
        { keys: 'Esc', description: '清空选择' },
      ],
    },
    {
      title: '对话框',
      items: [
        { keys: 'Enter', description: '确认' },
        { keys: 'Esc', description: '取消' },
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
            className="theme-overlay w-full max-w-lg bg-[var(--surface-2)] border border-[color:var(--hairline)] rounded-[28px] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.7)] overflow-hidden"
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

            <div className="px-6 py-5 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5 max-h-[70vh] overflow-y-auto">
              {SHORTCUT_GROUPS.map((group) => (
                <div key={group.title}>
                  <h4 className="eyebrow mb-2.5">{group.title}</h4>
                  <ul className="space-y-1.5">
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
