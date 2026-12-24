import { isMacOS } from './platform'

/** mini 专辑框圆角：macOS 悬浮小窗保留圆角，Windows 使用直角窗口 */
export const MINI_ALBUM_FRAME_RADIUS_CLASS = isMacOS ? 'rounded-[18px]' : 'rounded-none'

/** mini 标题区域平台留白：macOS 左侧避让系统交通灯按钮 */
export const MINI_TITLE_AREA_PLATFORM_CLASS = isMacOS ? 'pl-20' : ''
