import type { Song } from '../types'
import { resolveSongAlbumCoverPath } from './albumCoverCache'

/** 小窗黑灰过渡（hover 顶带 / 底带 + 歌词底带）峰值透明度配置 */
export interface MiniScrimConfig {
  topPeak: number
  bottomPeak: number
  lyricsPeak: number
}

export interface MiniScrimLevel extends MiniScrimConfig {
  id: string
  name: string
  description: string
}

/** 临时手动测试档位：L1 旧轻带对照 → L5 旧 Mac 重带对照 */
export const MINI_SCRIM_LEVELS: readonly MiniScrimLevel[] = [
  {
    id: 'L1',
    name: '轻带',
    description: '旧 Windows 薄带对照（顶 0.35 / 底 0.42 / 歌词 0.44）',
    topPeak: 0.35,
    bottomPeak: 0.42,
    lyricsPeak: 0.44,
  },
  {
    id: 'L2',
    name: '偏轻',
    description: '比旧薄带略深（顶 0.42 / 底 0.48 / 歌词 0.52）',
    topPeak: 0.42,
    bottomPeak: 0.48,
    lyricsPeak: 0.52,
  },
  {
    id: 'L3',
    name: '标准',
    description: '默认档，亮底白字接近 WCAG 大文本门槛（顶 0.50 / 底 0.55 / 歌词 0.60）',
    topPeak: 0.5,
    bottomPeak: 0.55,
    lyricsPeak: 0.6,
  },
  {
    id: 'L4',
    name: '偏重',
    description: '强对比档（顶 0.58 / 底 0.62 / 歌词 0.68）',
    topPeak: 0.58,
    bottomPeak: 0.62,
    lyricsPeak: 0.68,
  },
  {
    id: 'L5',
    name: '重带',
    description: '旧 Mac 重带对照（顶 0.65 / 底 0.58 / 歌词 0.80）',
    topPeak: 0.65,
    bottomPeak: 0.58,
    lyricsPeak: 0.8,
  },
]

export const DEFAULT_MINI_SCRIM_LEVEL_INDEX = 2
export const MINI_SCRIM_CUSTOM_INDEX = MINI_SCRIM_LEVELS.length

export function clampMiniScrimPeak(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(0.9, Math.max(0, value))
}

export function resolveMiniScrimConfig(
  levelIndex: number,
  custom: MiniScrimConfig
): MiniScrimConfig {
  const preset = MINI_SCRIM_LEVELS[levelIndex]
  if (preset) {
    return {
      topPeak: preset.topPeak,
      bottomPeak: preset.bottomPeak,
      lyricsPeak: preset.lyricsPeak,
    }
  }
  return {
    topPeak: clampMiniScrimPeak(custom.topPeak),
    bottomPeak: clampMiniScrimPeak(custom.bottomPeak),
    lyricsPeak: clampMiniScrimPeak(custom.lyricsPeak),
  }
}

export interface MiniScrimGradients {
  top: string
  bottom: string
  lyrics: string
}

function formatAlpha(value: number): string {
  return Number(clampMiniScrimPeak(value).toFixed(3)).toString()
}

function buildBlackGradient(
  direction: '180deg' | '0deg' | 'to top',
  stops: ReadonlyArray<readonly [percent: number, alpha: number]>
): string {
  const body = stops
    .map(([percent, alpha]) => `rgba(0, 0, 0, ${formatAlpha(alpha)}) ${percent}%`)
    .join(', ')
  return `linear-gradient(${direction}, ${body})`
}

/** 将峰值换算为贴边渐隐的渐变，保持原曲线比例，只改变峰值档位 */
export function buildMiniScrimGradients(config: MiniScrimConfig): MiniScrimGradients {
  const top = clampMiniScrimPeak(config.topPeak)
  const bottom = clampMiniScrimPeak(config.bottomPeak)
  const lyrics = clampMiniScrimPeak(config.lyricsPeak)
  return {
    top: buildBlackGradient('180deg', [
      [0, top],
      [30, top * 0.743],
      [62, top * 0.314],
      [86, top * 0.057],
      [100, 0],
    ]),
    bottom: buildBlackGradient('0deg', [
      [0, bottom],
      [28, bottom * 0.762],
      [62, bottom * 0.333],
      [86, bottom * 0.071],
      [100, 0],
    ]),
    lyrics: buildBlackGradient('to top', [
      [0, lyrics],
      [14, lyrics * 0.864],
      [32, lyrics * 0.614],
      [52, lyrics * 0.341],
      [74, lyrics * 0.125],
      [90, lyrics * 0.034],
      [100, 0],
    ]),
  }
}

export function getDefaultMiniScrimGradients(): MiniScrimGradients {
  return buildMiniScrimGradients(
    resolveMiniScrimConfig(DEFAULT_MINI_SCRIM_LEVEL_INDEX, {
      topPeak: 0.5,
      bottomPeak: 0.55,
      lyricsPeak: 0.6,
    })
  )
}

/**
 * 临时遮罩测试使用的本地封面样本：从曲库按封面路径去重，再均匀抽样，
 * 避免只拿相邻的同一张专辑封面或单一白底封面看不出档位差异。
 */
export function collectMiniScrimTestCovers(songs: readonly Song[], max = 12): Song[] {
  const seen = new Set<string>()
  const unique: Song[] = []
  for (const song of songs) {
    const coverPath = resolveSongAlbumCoverPath(song)
    if (!coverPath || seen.has(coverPath)) continue
    seen.add(coverPath)
    unique.push(song)
  }
  if (unique.length <= max) return unique
  const step = unique.length / max
  return Array.from({ length: max }, (_, i) => unique[Math.floor(i * step)])
}
