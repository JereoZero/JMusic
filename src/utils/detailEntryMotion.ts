/**
 * 专辑 / 歌手 / 歌单二级详情切换（左侧二级菜单切换、详情内点歌手名跨实体、无来源入口）的动效参数。
 *
 * 面板位移方向不写死上下左右，而是沿「点击点到新详情封面的连线」方向入场：
 * 点击点与封面之间连成一条线，内容从点击点一侧沿这条线推向新封面。
 */

export interface DetailMotionVector {
  x: number
  y: number
}

export const DETAIL_SWAP_MOTION = {
  panel: {
    /** 沿点击点→详情封面方向推入的距离（px） */
    distance: 26,
    scaleFrom: 0.992,
    opacityFrom: 0,
    durationMs: 300,
    easing: 'cubic-bezier(0.27, 1, 0.45, 1)',
  },
  cover: {
    durationMs: 360,
    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
  },
} as const

/**
 * 把「点击点 → 详情封面」的连线向量归一化，并生成面板入场关键帧。
 * 面板起点落在点击点一侧：沿相反方向回退 distance，再沿连线推到终点。
 * 没有连线信息（例如搜索等无来源入口）时回退为水平从左侧推入。
 */
export function resolveDetailPanelFrames(direction?: DetailMotionVector): Keyframe[] {
  let ux = 1
  let uy = 0
  if (direction) {
    const length = Math.hypot(direction.x, direction.y)
    if (length > 0.5) {
      ux = direction.x / length
      uy = direction.y / length
    }
  }
  const { distance, scaleFrom, opacityFrom } = DETAIL_SWAP_MOTION.panel
  const offsetX = -ux * distance
  const offsetY = -uy * distance
  const round = (value: number) => Number(value.toFixed(3))
  return [
    {
      opacity: opacityFrom,
      transform: `translate3d(${round(offsetX)}px, ${round(offsetY)}px, 0) scale(${scaleFrom})`,
    },
    {
      opacity: 1,
      transform: 'translate3d(0px, 0px, 0px) scale(1)',
    },
  ]
}
