import { isMacOS } from './platform'

/** mini 专辑框圆角：macOS 悬浮小窗 18px，Windows 改用 16px 悬浮卡片（与下方队列卡片用间距断开） */
export const MINI_ALBUM_FRAME_RADIUS_CLASS = isMacOS ? 'rounded-[18px]' : 'rounded-[16px]'

/** mini 标题区域平台留白：macOS 左侧避让系统交通灯按钮 */
export const MINI_TITLE_AREA_PLATFORM_CLASS = isMacOS ? 'pl-20' : ''
