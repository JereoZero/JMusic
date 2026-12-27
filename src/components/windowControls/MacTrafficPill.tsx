import { cn } from '../../utils/cn'

/**
 * macOS 原生三个交通灯按钮不能被 DOM 覆盖，这里在窗口层（不在侧栏 overflow-hidden 内）
 * 用固定定位悬浮胶囊把它们圈起来；主界面准备 / mini 模式由调用方条件控制，全屏时 CSS 隐藏。
 */
export default function MacTrafficPill({
  backgroundColor,
  visible,
}: {
  backgroundColor?: string
  visible: boolean
}) {
  return (
    <div
      aria-hidden="true"
      data-mac-traffic-pill
      data-visible={visible ? 'true' : 'false'}
      className={cn(
        'pointer-events-none fixed left-0 top-0 z-[95] h-8 w-[88px] rounded-tl-2xl rounded-tr-none rounded-br-2xl rounded-bl-none border border-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_3px_10px_rgba(0,0,0,0.35)]',
        'transition-opacity duration-200 ease-out',
        visible ? 'opacity-100' : 'opacity-0'
      )}
      style={{
        backgroundColor: backgroundColor ?? 'var(--surface-1)',
        // 颜色切换与侧栏/全局表面通道保持 320ms 同节奏，展开收起仍保留 200ms 透明度过渡
        transition: 'background-color 320ms cubic-bezier(0.33, 0, 0.67, 1), opacity 200ms ease-out',
      }}
    />
  )
}
