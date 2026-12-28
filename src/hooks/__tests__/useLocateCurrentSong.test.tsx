import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Activity } from 'react'
import { render, act, cleanup } from '@testing-library/react'
import { useLocateCurrentSong } from '../useLocateCurrentSong'
import { LOCATE_CURRENT_EVENT } from '..'
import { usePlayerStore } from '../../stores/playerStore'
import type { SongListHandle } from '../../components/SongList'
import type { Song } from '../../types'

const toastMock = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast: toastMock }))

const CURRENT: Song = {
  id: 'cur',
  title: '正在播放',
  artist: '歌手',
  album: '专辑',
  duration: 200,
  path: '/music/current.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

function LocateProbe({
  label,
  onReady,
}: {
  label: string
  onReady: (label: string, handle: ReturnType<typeof useLocateCurrentSong>) => void
}) {
  const handle = useLocateCurrentSong(`${label} 不在列表`)
  onReady(label, handle)
  return null
}

function LocateActivities({
  localVisible,
  onReady,
}: {
  localVisible: boolean
  onReady: (label: string, handle: ReturnType<typeof useLocateCurrentSong>) => void
}) {
  return (
    <>
      <Activity mode={localVisible ? 'visible' : 'hidden'}>
        <LocateProbe label="local" onReady={onReady} />
      </Activity>
      <Activity mode={localVisible ? 'hidden' : 'visible'}>
        <LocateProbe label="liked" onReady={onReady} />
      </Activity>
    </>
  )
}

describe('useLocateCurrentSong 与 Activity 事件隔离', () => {
  beforeEach(() => {
    toastMock.mockClear()
    usePlayerStore.setState({ currentSong: CURRENT, isPlaying: false })
  })

  it('定位事件只作用于当前可见视图，隐藏视图不响应', () => {
    const handles: Record<string, ReturnType<typeof useLocateCurrentSong>> = {}
    const localScroll = vi.fn().mockReturnValue(true)
    const likedScroll = vi.fn().mockReturnValue(true)

    const { rerender } = render(
      <LocateActivities localVisible onReady={(label, handle) => (handles[label] = handle)} />
    )
    handles.local.listRef.current = {
      scrollToPath: localScroll,
    } as unknown as SongListHandle
    handles.liked.listRef.current = {
      scrollToPath: likedScroll,
    } as unknown as SongListHandle

    act(() => window.dispatchEvent(new Event(LOCATE_CURRENT_EVENT)))
    expect(localScroll).toHaveBeenCalledWith(CURRENT.path)
    expect(likedScroll).not.toHaveBeenCalled()

    rerender(
      <LocateActivities
        localVisible={false}
        onReady={(label, handle) => (handles[label] = handle)}
      />
    )
    act(() => window.dispatchEvent(new Event(LOCATE_CURRENT_EVENT)))
    expect(likedScroll).toHaveBeenCalledWith(CURRENT.path)
    expect(localScroll).toHaveBeenCalledTimes(1)
    expect(toastMock).not.toHaveBeenCalled()
  })

  it('列表未包含当前歌曲时给出当前视图的缺失提示', () => {
    const handles: Record<string, ReturnType<typeof useLocateCurrentSong>> = {}
    render(
      <LocateActivities
        localVisible={false}
        onReady={(label, handle) => (handles[label] = handle)}
      />
    )
    handles.liked.listRef.current = {
      scrollToPath: vi.fn().mockReturnValue(false),
    } as unknown as SongListHandle

    act(() => window.dispatchEvent(new Event(LOCATE_CURRENT_EVENT)))
    expect(toastMock).toHaveBeenCalledWith('liked 不在列表')
  })

  it('没有正在播放歌曲时提示且不调用列表滚动', () => {
    cleanup()
    usePlayerStore.setState({ currentSong: null, isPlaying: false })
    const handles: Record<string, ReturnType<typeof useLocateCurrentSong>> = {}
    render(<LocateActivities localVisible onReady={(label, handle) => (handles[label] = handle)} />)
    const scroll = vi.fn()
    handles.local.listRef.current = { scrollToPath: scroll } as unknown as SongListHandle

    act(() => window.dispatchEvent(new Event(LOCATE_CURRENT_EVENT)))
    expect(toastMock).toHaveBeenCalledWith('当前没有正在播放的歌曲')
    expect(scroll).not.toHaveBeenCalled()
  })
})
