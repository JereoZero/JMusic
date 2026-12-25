/**
 * 判断键盘事件目标是否是可交互控件。
 *
 * 全局 Space（播放/暂停）必须在按钮 / 链接 / 菜单项 / 输入框上让路：
 * 浏览器的原生 Space 会触发按钮 click，若全局热键同时响应会执行两次动作
 * （例如焦点在播放键上时先 togglePlay 再 click 又 togglePlay，表现为没反应）。
 */
export function isInteractiveHotkeyTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(
    target.closest(
      'button, a, [role="button"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], input, textarea, select, [contenteditable="true"]'
    )
  )
}

/** 当前焦点是否在可编辑的输入控件里（用于 Esc 先让输入框失焦而不是退出整页） */
export function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target instanceof HTMLElement && target.isContentEditable) return true
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'))
}

/** 焦点是否在歌曲列表上：列表聚焦时 ↑/↓ 归列表导航，全局音量热键让路 */
export function isSongListKeyboardTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('[data-song-list]'))
}

type KeyboardLike = {
  isComposing?: boolean
  keyCode?: number
  nativeEvent?: { isComposing?: boolean; keyCode?: number }
}

/**
 * 是否处于输入法组合输入（IME composition）阶段。
 *
 * 兼容原生 KeyboardEvent 与 React SyntheticEvent：Chrome/Safari 组合期间通常
 * `isComposing=true` 或 `keyCode=229`，两者任一命中都视为组合态。
 * 组合态的 Enter / 方向键 / Esc 应交给输入法处理，业务键盘逻辑必须让路。
 */
export function isImeComposing(event: KeyboardLike | null | undefined): boolean {
  if (!event) return false
  const native = event.nativeEvent ?? event
  return native.isComposing === true || native.keyCode === 229 || event.isComposing === true
}
