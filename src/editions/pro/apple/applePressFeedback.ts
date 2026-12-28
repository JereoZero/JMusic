/**
 * Apple 6/7 号歌词播控与底部工具按钮的一次性点击反馈。
 *
 * 播放键 / 上一首 / 下一首各自有字形形变与滚落动画；模式键、心形键和底部四个小按钮
 * 只有悬停变色与按压态，鼠标松开后几乎感知不到。这里在 click 捕获阶段给目标按钮
 * 打上一个短生命周期的 data-apple-pop 属性，由 apple-css.css 中 200–260ms 的
 * 微弹 keyframes 统一驱动，结束后自动清理，不把瞬态动画状态塞进 React 状态树。
 */
const popTimers = new WeakMap<HTMLButtonElement, number>()

export function pulseAppleControl(button: HTMLButtonElement, durationMs = 300): void {
  const previous = popTimers.get(button)
  if (previous !== undefined) window.clearTimeout(previous)
  // 先移除再强制回流，确保连续快速点击也能从头重播同一段动画
  button.removeAttribute('data-apple-pop')
  void button.offsetWidth
  button.setAttribute('data-apple-pop', '1')
  const timer = window.setTimeout(() => {
    popTimers.delete(button)
    button.removeAttribute('data-apple-pop')
  }, durationMs)
  popTimers.set(button, timer)
}

/** 处理 root 上的 click 捕获：模式键 / 心形键给稍明显的反馈，底部四个小按钮给更轻的反馈 */
export function handleAppleControlClickCapture(
  event: { target: EventTarget | null }
): void {
  const target = event.target
  if (!(target instanceof Element)) return
  const button = target.closest<HTMLButtonElement>('button')
  if (!button) return
  if (button.classList.contains('lyrics-apple-exit')) {
    // 与播放键共用 420ms SF Bounce 节奏；这里只把标记挂在标签按钮上，由 CSS 驱动图标字形回弹
    pulseAppleControl(button, 440)
    return
  }
  if (
    button.classList.contains('lyrics-apple-mode') ||
    button.classList.contains('lyrics-apple-like')
  ) {
    pulseAppleControl(button, 320)
    return
  }
  if (button.closest('.lyrics-apple-utility')) {
    pulseAppleControl(button, 260)
  }
}
