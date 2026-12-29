import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '../../test/utils'
import LyricsView from '../LyricsView'
import { resetLyricsCacheForTests } from '../../utils/lyricsCache'
import { resetParsedLyricsCacheForTests } from '../../utils/lyricsParser'
import type { Song } from '../../types'
import { IS_PRO_EDITION } from '../../config/edition'

const { mockSong, mockSeek, LYRIC_CONTENT } = vi.hoisted(() => ({
  mockSeek: vi.fn(),
  LYRIC_CONTENT: Array.from(
    { length: 20 },
    (_, i) => `[00:${String(i).padStart(2, '0')}.00]第 ${i + 1} 句歌词`
  ).join('\n'),
  mockSong: {
    id: '1',
    title: 'Test Song',
    artist: 'Test Artist',
    album: 'Test Album',
    duration: 180,
    path: '/test/song.mp3',
    created_at: '2024-01-01T00:00:00Z',
  } as Song,
}))

vi.mock('../../stores/playerStore', () => {
  const storeState = {
    currentSong: mockSong,
    currentTime: 0,
    isPlaying: true,
    seek: mockSeek,
    togglePlay: vi.fn(),
  }
  const usePlayerStore = Object.assign(
    vi.fn((selector?: (s: typeof storeState) => unknown) => {
      return selector ? selector(storeState) : storeState
    }),
    {
      subscribe: vi.fn(() => vi.fn()),
      getState: () => storeState,
      setState: vi.fn(),
    }
  )
  return { usePlayerStore }
})

vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
}))

vi.mock('../../api', () => ({
  default: {
    getLyrics: () => Promise.resolve({ type: 'embedded' as const, content: LYRIC_CONTENT }),
  },
}))

function heroRow(): HTMLElement | null {
  const hero = document.querySelector('.lyrics-style2-hero-line')
  return hero?.closest('[data-line-index]') as HTMLElement | null
}

describe('Pro 版样式 2/3/4 浏览焦点与点击定位', () => {
  beforeEach(() => {
    resetLyricsCacheForTests()
    resetParsedLyricsCacheForTests()
    mockSeek.mockImplementation((time: number) => Promise.resolve(time))
    localStorage.removeItem('jlocal:lyrics-immersive-style')
  })

  it.runIf(IS_PRO_EDITION)(
    '样式 3（Windows 适配版）：远处歌词可渲染到达；点击远处行后焦点锁定在该行，归位后回到播放行',
    async () => {
      render(<LyricsView onClose={() => {}} agentStyleRequest={{ style: 'windows', seq: 1 }} />)

      await waitFor(() =>
        expect(document.querySelector('[data-lyrics-style="windows"]')).toBeInTheDocument()
      )
      await screen.findByText('第 16 句歌词')

      // 20 行全部参与渲染：滚轮可浏览到当前播放行之外（不会只渲染附近有限几行）
      await waitFor(() => expect(document.querySelectorAll('[data-line-index]')).toHaveLength(20))

      // 播放行 0 为初始 hero
      await waitFor(() => expect(heroRow()?.dataset.lineIndex).toBe('0'))

      // 点击第 16 句（index 15）：seek 到该行时间，焦点/选中行锁定在该行
      const targetRow = document.querySelector('[data-line-index="15"]') as HTMLElement
      fireEvent.click(targetRow)

      await waitFor(() => expect(mockSeek).toHaveBeenCalledTimes(1))
      expect(mockSeek).toHaveBeenCalledWith(15)
      await waitFor(() => expect(heroRow()?.dataset.lineIndex).toBe('15'))

      // 锁定期间「回到当前播放」按钮出现；点击后焦点回到播放行 0
      const resumeBtn = await screen.findByRole('button', { name: '回到当前播放' })
      fireEvent.click(resumeBtn)
      // 归位后焦点回到播放行 0；退出动画的卸载由 AnimatePresence 处理（与普通歌词页行为一致）
      await waitFor(() => {
        expect(heroRow()?.dataset.lineIndex).toBe('0')
      })
      await waitFor(
        () => expect(screen.queryByRole('button', { name: '回到当前播放' })).toBeNull(),
        {
          timeout: 3000,
        }
      )
    }
  )

  it.runIf(IS_PRO_EDITION)(
    '样式 2（flat-fx）：点击远处行后 hero 锁定在被点击行，不回弹到播放行',
    async () => {
      render(<LyricsView onClose={() => {}} agentStyleRequest={{ style: 'flat-fx', seq: 1 }} />)
      await waitFor(() =>
        expect(document.querySelector('[data-lyrics-style="flat-fx"]')).toBeInTheDocument()
      )
      await screen.findByText('第 16 句歌词')
      expect(document.querySelectorAll('[data-line-index]')).toHaveLength(20)

      const targetRow = document.querySelector('[data-line-index="15"]') as HTMLElement
      fireEvent.click(targetRow)
      await waitFor(() => expect(mockSeek).toHaveBeenCalledTimes(1))
      expect(mockSeek).toHaveBeenCalledWith(15)

      const hero = document
        .querySelector('.lyrics-fx-hero-line')
        ?.closest('[data-line-index]') as HTMLElement | null
      await waitFor(() => expect(hero?.dataset.lineIndex).toBe('15'))
    }
  )

  it.runIf(IS_PRO_EDITION)('样式 4（wild）：点击远处行后 hero 锁定在被点击行', async () => {
    render(<LyricsView onClose={() => {}} agentStyleRequest={{ style: 'wild', seq: 1 }} />)
    await waitFor(() =>
      expect(document.querySelector('[data-lyrics-style="wild"]')).toBeInTheDocument()
    )
    await screen.findByText('第 16 句歌词')
    expect(document.querySelectorAll('[data-line-index]')).toHaveLength(20)

    const targetRow = document.querySelector('[data-line-index="15"]') as HTMLElement
    fireEvent.click(targetRow)
    await waitFor(() => expect(mockSeek).toHaveBeenCalledTimes(1))

    const hero = document
      .querySelector('.lyrics-wild-hero-line')
      ?.closest('[data-line-index]') as HTMLElement | null
    await waitFor(() => expect(hero?.dataset.lineIndex).toBe('15'))
  })

  it.runIf(IS_PRO_EDITION)(
    '滚轮浏览进入手动态：远处行可到达，「回到当前播放」按钮可归位',
    async () => {
      render(<LyricsView onClose={() => {}} agentStyleRequest={{ style: 'windows', seq: 1 }} />)
      await waitFor(() =>
        expect(document.querySelector('[data-lyrics-style="windows"]')).toBeInTheDocument()
      )
      await screen.findByText('第 16 句歌词')

      const scrollArea = document.querySelector('[data-lyrics-scroll]') as HTMLElement
      fireEvent.wheel(scrollArea, { deltaY: -120 })
      const resumeBtn = await screen.findByRole('button', { name: '回到当前播放' })
      fireEvent.click(resumeBtn)
      await waitFor(() => expect(screen.queryByRole('button', { name: '回到当前播放' })).toBeNull())
    }
  )
})
