/**
 * 切页方向类型仍由视图导航记录（歌词/设置返回等语义保留），但顶层一级视图切换不再播放
 * 任何整页入场动画：标题、列表和文字全程固定在原位，不做 translate / scale / opacity 淡入。
 *
 * 下面的横向参数只供二级详情面板进入（DetailMotionStage 的 detail-pane-in）使用。
 */
export type ViewEnterDirection = 'left' | 'right' | 'up' | 'down'

export interface ViewEnterMotionSpec {
  distanceX: number
  distanceY: number
  scaleFrom: number
  opacityFrom: number
  durationMs: number
  easing: string
}

/** 二级详情面板进入使用的横向轻快参数 */
export const HORIZONTAL_VIEW_ENTER_MOTION: ViewEnterMotionSpec = {
  distanceX: 18,
  distanceY: 0,
  scaleFrom: 0.995,
  opacityFrom: 0,
  durationMs: 300,
  easing: 'cubic-bezier(0.27, 1, 0.45, 1)',
}
