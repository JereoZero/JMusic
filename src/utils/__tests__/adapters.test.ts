// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { playHistoryToSong } from '../adapters'
import type { PlayHistory } from '../../api'

const baseHistory: PlayHistory = {
  id: 123,
  path: '/music/test.mp3',
  played_at: '2025-02-12T10:00:00Z',
  duration: 245,
  completed: 1,
  title: 'Test Song',
  artist: 'Test Artist',
  album: 'Test Album',
}

describe('playHistoryToSong', () => {
  it('映射历史记录字段并转换 id 类型', () => {
    const song = playHistoryToSong(baseHistory)

    expect(song).toMatchObject({
      id: '123',
      title: 'Test Song',
      artist: 'Test Artist',
      album: 'Test Album',
      duration: 245,
      path: '/music/test.mp3',
      created_at: '2025-02-12T10:00:00Z',
    })
  })

  it('缺失的可选字段使用兜底文案与 0 时长', () => {
    const song = playHistoryToSong({
      ...baseHistory,
      duration: null,
      title: null,
      artist: null,
      album: null,
    })

    expect(song.title).toBe('未知标题')
    expect(song.artist).toBe('未知歌手')
    expect(song.album).toBe('未知专辑')
    expect(song.duration).toBe(0)
  })
})
