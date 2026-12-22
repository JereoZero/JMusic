import { describe, it, expect, beforeEach } from 'vitest'
import { useMiniLyricsStore, MINI_LYRICS_STORAGE_KEY } from '../miniLyricsStore'
import { useMiniQueueStore, MINI_QUEUE_STORAGE_KEY } from '../miniQueueStore'
import {
  restoreMiniPanels,
  suspendMiniPanels,
  toggleMiniLyricsPanel,
  toggleMiniQueuePanel,
} from '../miniPanels'

describe('mini 底部面板记忆与互斥', () => {
  beforeEach(() => {
    localStorage.clear()
    useMiniLyricsStore.setState({ open: false })
    useMiniQueueStore.setState({ open: false })
  })

  it('歌词开关会写入记忆；退出只收起不覆盖记忆，再次进入能恢复', () => {
    toggleMiniLyricsPanel()
    expect(useMiniLyricsStore.getState().open).toBe(true)
    expect(localStorage.getItem(MINI_LYRICS_STORAGE_KEY)).toBe('true')

    suspendMiniPanels()
    expect(useMiniLyricsStore.getState().open).toBe(false)
    expect(localStorage.getItem(MINI_LYRICS_STORAGE_KEY)).toBe('true')

    restoreMiniPanels()
    expect(useMiniLyricsStore.getState().open).toBe(true)
  })

  it('正在播放列表同样持久化，并且与歌词互斥', () => {
    toggleMiniLyricsPanel()
    toggleMiniQueuePanel()
    expect(useMiniQueueStore.getState().open).toBe(true)
    expect(useMiniLyricsStore.getState().open).toBe(false)
    expect(localStorage.getItem(MINI_QUEUE_STORAGE_KEY)).toBe('true')
    expect(localStorage.getItem(MINI_LYRICS_STORAGE_KEY)).toBe('false')

    // 再切回歌词
    toggleMiniLyricsPanel()
    expect(useMiniLyricsStore.getState().open).toBe(true)
    expect(useMiniQueueStore.getState().open).toBe(false)
  })

  it('历史数据两个开关同时为 true 时，恢复只保留正在播放列表', () => {
    localStorage.setItem(MINI_LYRICS_STORAGE_KEY, 'true')
    localStorage.setItem(MINI_QUEUE_STORAGE_KEY, 'true')
    restoreMiniPanels()
    expect(useMiniQueueStore.getState().open).toBe(true)
    expect(useMiniLyricsStore.getState().open).toBe(false)
  })
})
