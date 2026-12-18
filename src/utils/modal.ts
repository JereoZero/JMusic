/**
 * 当前是否有应用级模态框打开。
 *
 * AlertDialog / ShortcutsHelp / PlaylistDialogs 统一带 `role="dialog"|"alertdialog"` +
 * `aria-modal="true"`；详情页（专辑/歌单）的 Esc 返回监听用 capture 阶段抢占全局热键，
 * 若此时有模态框打开必须让出优先级，否则会先关掉详情页而模态框仍停留。
 */
export function isModalOpen(): boolean {
  return (
    document.querySelector(
      '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]'
    ) !== null
  )
}
