import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Song } from '../../types'

type BridgeModule = typeof import('../coverPlayerBridge')
type PathListener = (path: string | null) => void
let bridgeModule: BridgeModule

const makeSong = (path: string): Song => ({
  id: path,
  title: path,
  artist: '歌手',
  album: '专辑',
  duration: 200,
  path,
  created_at: '2026-01-01T00:00:00Z',
})

beforeEach(async () => {
  vi.resetModules()
  bridgeModule = await import('../coverPlayerBridge')
})

describe('coverPlayerBridge 无桥初始化防护', () => {
  it('桥注入前订阅：注入时已有当前歌曲会补发初始路径并自动接管后续变化', () => {
    const listener = vi.fn()
    const unsubscribe = bridgeModule.subscribeCoverPlayerCurrentSongPath(listener)
    const emitter: { current: PathListener | null } = { current: null }

    bridgeModule.bindCoverPlayerStore({
      getCurrentSong: () => makeSong('/music/already.mp3'),
      subscribeCurrentSongPath: (next: PathListener) => {
        emitter.current = next
        return () => {
          if (emitter.current === next) emitter.current = null
        }
      },
    })

    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith('/music/already.mp3')

    emitter.current?.('/music/next.mp3')
    expect(listener).toHaveBeenCalledTimes(2)
    expect(listener).toHaveBeenLastCalledWith('/music/next.mp3')

    unsubscribe()
    emitter.current?.('/music/after-unsubscribe.mp3')
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('桥注入前订阅且注入时无歌曲，后续切歌仍能收到通知', () => {
    const listener = vi.fn()
    const unsubscribe = bridgeModule.subscribeCoverPlayerCurrentSongPath(listener)
    const emitter: { current: PathListener | null } = { current: null }

    bridgeModule.bindCoverPlayerStore({
      getCurrentSong: () => null,
      subscribeCurrentSongPath: (next: PathListener) => {
        emitter.current = next
        return () => {
          if (emitter.current === next) emitter.current = null
        }
      },
    })

    expect(listener).not.toHaveBeenCalled()
    emitter.current?.('/music/later.mp3')
    expect(listener).toHaveBeenCalledWith('/music/later.mp3')
    unsubscribe()
  })

  it('桥已注入后订阅不会补发初始路径，退订后不再收到通知', () => {
    const emitter: { current: PathListener | null } = { current: null }
    bridgeModule.bindCoverPlayerStore({
      getCurrentSong: () => makeSong('/music/a.mp3'),
      subscribeCurrentSongPath: (next: PathListener) => {
        emitter.current = next
        return () => {
          if (emitter.current === next) emitter.current = null
        }
      },
    })

    const listener = vi.fn()
    const unsubscribe = bridgeModule.subscribeCoverPlayerCurrentSongPath(listener)
    expect(listener).not.toHaveBeenCalled()

    emitter.current?.('/music/b.mp3')
    expect(listener).toHaveBeenCalledWith('/music/b.mp3')

    unsubscribe()
    emitter.current?.('/music/c.mp3')
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
