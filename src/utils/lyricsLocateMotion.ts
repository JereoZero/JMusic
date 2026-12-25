/**
 * 歌词「正在播放 / 回到当前播放」定位动效参数（框架无关）。
 *
 * 手感约定：距离越远时长越长；先快速滑向目标，接近时减速刹车，
 * 末段允许轻微过冲再回弹稳定（cubic-bezier 的 y2 > 1 产生小幅 overshoot）。
 * 尊重 prefers-reduced-motion：开启时立即定位，不做弹簧动画。
 */
export const LYRICS_LOCATE_MIN_DURATION_MS = 420
export const LYRICS_LOCATE_MAX_DURATION_MS = 860
/** 每 1px 手动偏移增加的时长（ms），避免近处拖沓、远处太赶 */
export const LYRICS_LOCATE_MS_PER_PX = 0.45
/** 减速刹车 + 轻微过冲回弹的缓动曲线 */
export const LYRICS_LOCATE_EASE = 'cubic-bezier(0.2, 1.32, 0.32, 1)'

export interface LyricsLocateTransition {
  /** 可直接写入 el.style.transition 的值；不播放动画时为 'none' */
  transition: string
  durationMs: number
  animated: boolean
}

export function getLyricsLocateDurationMs(distancePx: number): number {
  const distance = Math.abs(distancePx)
  if (!Number.isFinite(distance) || distance < 1) return 0
  const raw = LYRICS_LOCATE_MIN_DURATION_MS + distance * LYRICS_LOCATE_MS_PER_PX
  return Math.round(Math.min(LYRICS_LOCATE_MAX_DURATION_MS, raw))
}

export function getLyricsLocateTransition(
  distancePx: number,
  reducedMotion: boolean
): LyricsLocateTransition {
  const durationMs = reducedMotion ? 0 : getLyricsLocateDurationMs(distancePx)
  if (durationMs <= 0) {
    return { transition: 'none', durationMs: 0, animated: false }
  }
  return {
    transition: `transform ${durationMs}ms ${LYRICS_LOCATE_EASE}`,
    durationMs,
    animated: true,
  }
}

/** 读取系统「减少动态效果」偏好；无 window / 不支持 matchMedia（测试环境）时返回 false */
export function prefersReducedLyricsMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}
