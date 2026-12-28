import { describe, it, expect } from 'vitest'
import type { RefreshSummary } from '../../api/modules/types'
import {
  buildRefreshAllFeedback,
  buildRefreshEmptyFeedback,
  buildRefreshSongPathsFeedback,
  buildRefreshLogSummary,
} from '../refreshFeedback'

const labels = { zh: '「我喜欢」', en: 'Liked Songs' }

const summary = (overrides: Partial<RefreshSummary> = {}): RefreshSummary => ({
  requested: 2,
  refreshed: 2,
  failed: 0,
  covers: 1,
  lyrics: 1,
  external_covers_changed: false,
  artist_avatars_changed: false,
  ...overrides,
})

describe('buildRefreshAllFeedback · 全库刷新反馈', () => {
  it('中文：新增 1 / 更新 1 与封面歌词总数拼接', () => {
    expect(
      buildRefreshAllFeedback({
        addedCount: 1,
        updatedCount: 1,
        covers: 2,
        lyrics: 1,
        totalCount: 2,
        lang: 'zh',
      })
    ).toEqual({
      title: '已刷新本地曲库',
      description: '新增 1 首歌曲 · 更新 1 首歌曲 · 封面 2 张 · 歌词 1 份 · 曲库共 2 首',
      duration: 6000,
    })
  })

  it('中文：无新增无更新时给出兜底文案', () => {
    expect(
      buildRefreshAllFeedback({
        addedCount: 0,
        updatedCount: 0,
        covers: 0,
        lyrics: 0,
        totalCount: 1,
        lang: 'zh',
      })
    ).toEqual({
      title: '已刷新本地曲库',
      description: '未发现新增或更新 · 封面 0 张 · 歌词 0 份 · 曲库共 1 首',
      duration: 6000,
    })
  })

  it('中文：多数量仍为固定文案（不做英文复数变形）', () => {
    expect(
      buildRefreshAllFeedback({
        addedCount: 3,
        updatedCount: 2,
        covers: 5,
        lyrics: 4,
        totalCount: 10,
        lang: 'zh',
      })
    ).toEqual({
      title: '已刷新本地曲库',
      description: '新增 3 首歌曲 · 更新 2 首歌曲 · 封面 5 张 · 歌词 4 份 · 曲库共 10 首',
      duration: 6000,
    })
  })

  it('英文：1 个时使用单数 song/cover/lyric set', () => {
    expect(
      buildRefreshAllFeedback({
        addedCount: 1,
        updatedCount: 1,
        covers: 1,
        lyrics: 1,
        totalCount: 1,
        lang: 'en',
      })
    ).toEqual({
      title: 'Local library refreshed',
      description: 'Added 1 song · Updated 1 song · 1 cover · 1 lyric set · 1 songs in library',
      duration: 6000,
    })
  })

  it('英文：多数量使用复数 songs/covers/lyric sets', () => {
    expect(
      buildRefreshAllFeedback({
        addedCount: 3,
        updatedCount: 2,
        covers: 5,
        lyrics: 4,
        totalCount: 10,
        lang: 'en',
      })
    ).toEqual({
      title: 'Local library refreshed',
      description:
        'Added 3 songs · Updated 2 songs · 5 covers · 4 lyric sets · 10 songs in library',
      duration: 6000,
    })
  })

  it('英文：无新增无更新时使用兜底文案', () => {
    expect(
      buildRefreshAllFeedback({
        addedCount: 0,
        updatedCount: 0,
        covers: 0,
        lyrics: 0,
        totalCount: 1,
        lang: 'en',
      })
    ).toEqual({
      title: 'Local library refreshed',
      description: 'No new or updated songs · 0 covers · 0 lyric sets · 1 songs in library',
      duration: 6000,
    })
  })
})

describe('buildRefreshEmptyFeedback · 空列表反馈', () => {
  it('英文：标题带范围标签，描述为无可刷新歌曲', () => {
    expect(buildRefreshEmptyFeedback(labels, 'en')).toEqual({
      title: 'Refreshed Liked Songs',
      description: 'No songs to refresh in this view',
      duration: 4000,
    })
  })

  it('中文：标题带范围标签，描述为无可刷新歌曲', () => {
    expect(buildRefreshEmptyFeedback(labels, 'zh')).toEqual({
      title: '已刷新「我喜欢」',
      description: '当前列表没有可刷新的歌曲',
      duration: 4000,
    })
  })
})

describe('buildRefreshSongPathsFeedback · 子集刷新反馈', () => {
  it('英文：多数量复数，无失败项', () => {
    expect(
      buildRefreshSongPathsFeedback(summary({ refreshed: 2, covers: 1, lyrics: 1 }), labels, 'en')
    ).toEqual({
      title: 'Refreshed Liked Songs',
      description: 'Refreshed 2 songs · 1 cover · 1 lyric set',
      duration: 6000,
    })
  })

  it('英文：1 个时使用单数', () => {
    expect(
      buildRefreshSongPathsFeedback(summary({ refreshed: 1, covers: 1, lyrics: 1 }), labels, 'en')
    ).toEqual({
      title: 'Refreshed Liked Songs',
      description: 'Refreshed 1 song · 1 cover · 1 lyric set',
      duration: 6000,
    })
  })

  it('英文：存在失败项时追加 failed 描述', () => {
    expect(
      buildRefreshSongPathsFeedback(
        summary({ refreshed: 2, failed: 3, covers: 1, lyrics: 1 }),
        labels,
        'en'
      )
    ).toEqual({
      title: 'Refreshed Liked Songs',
      description: 'Refreshed 2 songs · 1 cover · 1 lyric set · 3 failed',
      duration: 6000,
    })
  })

  it('中文：多数量固定文案，无失败项', () => {
    expect(
      buildRefreshSongPathsFeedback(summary({ refreshed: 2, covers: 1, lyrics: 1 }), labels, 'zh')
    ).toEqual({
      title: '已刷新「我喜欢」',
      description: '刷新 2 首歌曲 · 封面 1 张 · 歌词 1 份',
      duration: 6000,
    })
  })

  it('中文：存在失败项时追加失败描述', () => {
    expect(
      buildRefreshSongPathsFeedback(
        summary({ refreshed: 2, failed: 3, covers: 1, lyrics: 1 }),
        labels,
        'zh'
      )
    ).toEqual({
      title: '已刷新「我喜欢」',
      description: '刷新 2 首歌曲 · 封面 1 张 · 歌词 1 份 · 3 首失败',
      duration: 6000,
    })
  })
})

describe('buildRefreshLogSummary · 操作日志摘要行', () => {
  it('拼接刷新数量 / 封面 / 歌词统计', () => {
    expect(buildRefreshLogSummary(labels, summary({ refreshed: 2, covers: 1, lyrics: 1 }))).toBe(
      '「我喜欢」：刷新 2 首，封面 1，歌词 1'
    )
  })
})
