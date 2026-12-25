/**
 * 歌词「正在播放 / 回到当前播放」定位动效适配（D3 S3-11）。
 *
 * 参数与降级统一来自 S2-10 `scrollMotion.ts`（`lyrics` 预设），不再维护独立时长曲线：
 * 距离越远时长越长，接近目标先减速、末段轻微过冲再回弹；reduced-motion 与低性能直接落位。
 */
import {
  SCROLL_SPRING_CSS_EASE,
  SCROLL_SPRING_PRESETS,
  resolveScrollMotionTransition,
} from './scrollMotion'
import { prefersReducedMotion } from '../hooks/colorTransition'

export const LYRICS_LOCATE_MAX_DURATION_MS = SCROLL_SPRING_PRESETS.lyrics.maxDurationMs
export const LYRICS_LOCATE_EASE = SCROLL_SPRING_CSS_EASE

export interface LyricsLocateTransition {
  /** 可直接写入 el.style.transition 的值；不播放动画时为 'none' */
  transition: string
  durationMs: number
  animated: boolean
}

export function getLyricsLocateDurationMs(distancePx: number, lowPerformance = false): number {
  const distance = Math.abs(distancePx)
  if (!Number.isFinite(distance) || distance < 1) return 0
  return resolveScrollMotionTransition(0, distance, 'lyrics', { lowPerformance }).durationMs
}

export function getLyricsLocateTransition(
  distancePx: number,
  reducedMotion: boolean,
  lowPerformance = false
): LyricsLocateTransition {
  const distance = Math.abs(distancePx)
  if (!Number.isFinite(distance) || distance < 1) {
    return { transition: 'none', durationMs: 0, animated: false }
  }
  return resolveScrollMotionTransition(0, distance, 'lyrics', {
    reducedMotion,
    lowPerformance,
  })
}

/** 读取系统「减少动态效果」偏好；非浏览器 / 不支持 matchMedia 时返回 false */
export function prefersReducedLyricsMotion(): boolean {
  return prefersReducedMotion()
}
