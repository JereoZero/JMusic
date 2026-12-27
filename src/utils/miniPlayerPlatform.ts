import { isMacOS } from './platform'

/** mini 专辑框圆角：双端统一与 macOS 原生 Mini 一致的 18px（队列卡片仍为 16px，用间距分开） */
export const MINI_ALBUM_FRAME_RADIUS_CLASS = 'rounded-[18px]'

/** mini 标题区域平台留白：macOS 左侧避让系统交通灯按钮 */
export const MINI_TITLE_AREA_PLATFORM_CLASS = isMacOS ? 'pl-20' : ''

/** mini 标题下方悬停提示：macOS 向左借回交通灯留白，保证 240px 最小宽度下「双击返回 · 滚轮调整进度条」完整显示 */
export const MINI_HINT_PLATFORM_CLASS = isMacOS ? '-ml-20' : ''
