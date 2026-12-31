import { describe, expect, it } from 'vitest'
import type { Song } from '../../types'
import {
  DEFAULT_MINI_SCRIM_LEVEL_INDEX,
  MINI_SCRIM_LEVELS,
  buildMiniScrimGradients,
  collectMiniScrimTestCovers,
  resolveMiniScrimConfig,
} from '../miniScrim'

function makeSong(index: number, album = `Album ${index}`): Song {
  return {
    id: `id-${index}`,
    title: `Title ${index}`,
    artist: `Artist ${index}`,
    album,
    duration: 180,
    path: `C:/music/${index}.flac`,
    created_at: '2026-12-30T00:00:00Z',
  }
}

describe('miniScrim 预设与渐变', () => {
  it('提供 L1-L5 五档并默认使用 L3 标准档', () => {
    expect(MINI_SCRIM_LEVELS.map((level) => level.id)).toEqual(['L1', 'L2', 'L3', 'L4', 'L5'])
    expect(DEFAULT_MINI_SCRIM_LEVEL_INDEX).toBe(2)
    expect(
      resolveMiniScrimConfig(DEFAULT_MINI_SCRIM_LEVEL_INDEX, {
        topPeak: 0,
        bottomPeak: 0,
        lyricsPeak: 0,
      })
    ).toEqual({ topPeak: 0.5, bottomPeak: 0.55, lyricsPeak: 0.6 })
  })

  it('自定义档位按峰值裁切并生成顶带 / 底带 / 歌词底带渐变', () => {
    const config = resolveMiniScrimConfig(99, { topPeak: 2, bottomPeak: -1, lyricsPeak: 0.48 })
    expect(config).toEqual({ topPeak: 0.9, bottomPeak: 0, lyricsPeak: 0.48 })
    const gradients = buildMiniScrimGradients({ topPeak: 0.5, bottomPeak: 0.55, lyricsPeak: 0.6 })
    expect(gradients.top).toContain('linear-gradient(180deg, rgba(0, 0, 0, 0.5) 0%')
    expect(gradients.bottom).toContain('linear-gradient(0deg, rgba(0, 0, 0, 0.55) 0%')
    expect(gradients.lyrics).toContain('linear-gradient(to top, rgba(0, 0, 0, 0.6) 0%')
    expect(gradients.lyrics).toContain('rgba(0, 0, 0, 0) 100%')
  })
})

describe('collectMiniScrimTestCovers', () => {
  it('按专辑代表封面路径去重，并在多张封面之间均匀抽样', () => {
    const songs = [makeSong(0, 'Same Album'), makeSong(1, 'Same Album')]
    for (let i = 2; i < 30; i += 1) songs.push(makeSong(i))
    const covers = collectMiniScrimTestCovers(songs, 12)
    expect(covers).toHaveLength(12)
    expect(covers[0].path).not.toBe(songs[2].path)
    expect(new Set(covers.map((song) => song.path)).size).toBe(12)
    expect(covers[0].path).toBe('C:/music/0.flac')
    expect(covers.some((song) => song.path === 'C:/music/1.flac')).toBe(false)
  })
})
