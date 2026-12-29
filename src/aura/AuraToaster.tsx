import { Toaster } from 'sonner'

/**
 * Aura 专用紧凑 Toaster。
 *
 * Aura 没有可切换的主界面，Mini（最小 240px）与全屏歌词都需要承接操作反馈：
 * 「已添加到歌单 / 已喜欢 / 已在歌单中」等。
 * - 固定顶部居中，避开 Mini 底部播放控制与封面标题；
 * - 通过 sonner 的移动端样式（<=600px）自动贴合窄窗口左右各 8px；
 * - 字号、内边距、圆角压小一档，不遮住整块封面。
 */
const AURA_TOAST_OPTIONS = {
  style: {
    background: 'color-mix(in srgb, var(--theme-surface-2, #17171b) 60%, #050506)',
    color: '#fff',
    border: '1px solid rgba(255, 255, 255, 0.16)',
    borderRadius: '12px',
    fontSize: '12px',
    lineHeight: 1.35,
    padding: '8px 10px',
    gap: '6px',
    boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 10px 26px -10px rgba(0, 0, 0, 0.7)',
  },
} as const

export default function AuraToaster() {
  return (
    <Toaster
      position="top-center"
      theme="dark"
      offset={{ top: 12 }}
      mobileOffset={{ top: 8, left: 8, right: 8 }}
      visibleToasts={1}
      duration={2600}
      closeButton={false}
      toastOptions={AURA_TOAST_OPTIONS}
    />
  )
}
