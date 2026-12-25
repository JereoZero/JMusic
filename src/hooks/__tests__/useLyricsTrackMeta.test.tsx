import { describe, it, expect } from 'vitest'
import { render } from '../../test/utils'
import { useLyricsTrackMeta } from '../useLyricsTrackMeta'
import type { Song } from '../../types'

function makeSong(overrides: Partial<Song>): Song {
  return {
    id: '1',
    title: '',
    artist: '',
    album: '',
    duration: 180,
    path: '/test/song.mp3',
    created_at: '2024-01-01T00:00:00Z',
    ...overrides,
  }
}

function probe(
  currentSong: Song | null | undefined,
  capture: (r: ReturnType<typeof useLyricsTrackMeta>) => void
) {
  function Probe() {
    capture(useLyricsTrackMeta(currentSong))
    return null
  }
  return <Probe />
}

describe('useLyricsTrackMeta', () => {
  it('归一化标题 / 专辑 / 歌手，多歌手按「 / 」拼接', () => {
    let result: ReturnType<typeof useLyricsTrackMeta> | undefined
    render(
      probe(makeSong({ title: ' 夜曲 ', artist: '周杰伦', album: ' 仍在旅行中 ' }), (r) => {
        result = r
      })
    )
    expect(result?.title).toBe(' 夜曲 ')
    expect(result?.album).toBe('仍在旅行中')
    expect(result?.albumRaw).toBe('仍在旅行中')
    expect(result?.artist).toBe('周杰伦')
    expect(result?.artistNames).toEqual(['周杰伦'])
  })

  it('多歌手拆分为名单并拼接展示名', () => {
    let result: ReturnType<typeof useLyricsTrackMeta> | undefined
    render(
      probe(makeSong({ artist: 'A ＆ B', album: 'X' }), (r) => {
        result = r
      })
    )
    expect(result?.artistNames.length).toBeGreaterThan(1)
    expect(result?.artist).toContain(' / ')
  })

  it('缺省字段回退到中文占位名', () => {
    let result: ReturnType<typeof useLyricsTrackMeta> | undefined
    render(
      probe(makeSong({ title: '', artist: '', album: '' }), (r) => {
        result = r
      })
    )
    expect(result?.title).toBe('未知歌曲')
    expect(result?.album).toBe('未知专辑')
    expect(result?.albumRaw).toBe('')
    expect(result?.artist).toBe('未知歌手')
    expect(result?.artistNames).toEqual(['未知歌手'])
  })

  it('currentSong 为 null 时全部走占位名', () => {
    let result: ReturnType<typeof useLyricsTrackMeta> | undefined
    render(
      probe(null, (r) => {
        result = r
      })
    )
    expect(result?.title).toBe('未知歌曲')
    expect(result?.album).toBe('未知专辑')
    expect(result?.artist).toBe('未知歌手')
  })
})
