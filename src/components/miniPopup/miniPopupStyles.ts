import { MINI_POPUP_SHADOW_PAD } from '../../utils/miniPopupProtocol'

/** 面板与屏幕工作区边缘之间的留白（逻辑像素） */
export const EDGE = 8
/** 透明弹窗四周留给阴影的透明边距（逻辑像素） */
export const SHADOW_PAD = MINI_POPUP_SHADOW_PAD

/** 与主界面 SongContextMenu 完全一致的菜单项样式 */
export const MENU_ITEM_CLASS =
  'm3-state gravity-press-soft w-full flex items-center gap-2.5 px-3 h-9 rounded-full text-[13px] text-left text-zinc-200 hover:text-white'
/** 与主界面 AddToPlaylistPanel 完全一致的行 / 输入框样式 */
export const ROW_CLASS =
  'm3-state w-full flex items-center gap-3 px-3 py-2 rounded-[12px] text-left'
export const INPUT_CLASS =
  'w-full h-10 px-4 rounded-full bg-[var(--surface-3)] border border-[color:var(--hairline)] text-[13px] text-white placeholder:text-zinc-600 focus:outline-hidden focus:border-[var(--primary-color)] transition-colors'
