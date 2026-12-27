import { describe, it, expect, beforeEach } from 'vitest'
import { useMiniLyricsStore, MINI_LYRICS_STORAGE_KEY } from '../miniLyricsStore'
import { useMiniQueueStore } from '../miniQueueStore'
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

  it('正在播放列表在当前 mini 内可与歌词互斥切换，但退出再进入仍默认收起', () => {
    toggleMiniLyricsPanel()
    toggleMiniQueuePanel()
    expect(useMiniQueueStore.getState().open).toBe(true)
    expect(useMiniLyricsStore.getState().open).toBe(false)
    expect(localStorage.getItem('jlocal:mini-queue-open')).toBeNull()

    // 再切回歌词
    toggleMiniLyricsPanel()
    expect(useMiniLyricsStore.getState().open).toBe(true)
    expect(useMiniQueueStore.getState().open).toBe(false)

    // 打开列表后返回主界面再进入 mini：列表不应恢复，始终默认收起
    toggleMiniQueuePanel()
    expect(useMiniQueueStore.getState().open).toBe(true)
    suspendMiniPanels()
    restoreMiniPanels()
    expect(useMiniQueueStore.getState().open).toBe(false)
  })

  it('旧版本残留的队列打开记忆会被忽略，进入 mini 不会自动展开播放列表', () => {
    localStorage.setItem('jlocal:mini-queue-open', 'true')
    localStorage.setItem(MINI_LYRICS_STORAGE_KEY, 'true')
    restoreMiniPanels()
    expect(useMiniQueueStore.getState().open).toBe(false)
    expect(useMiniLyricsStore.getState().open).toBe(true)
  })
})
