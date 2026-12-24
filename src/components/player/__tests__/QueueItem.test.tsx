import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '../../../test/utils'
import { QueueItem, QUEUE_ROW_HEIGHT } from '../QueueItem'
import type { Song } from '../../../types'

const song: Song = {
  id: '1',
  title: 'Song 1',
  artist: 'Artist 1',
  album: 'Album',
  duration: 180,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

function makeProps(isCurrent = false) {
  return {
    song,
    index: 0,
    isCurrent,
    primaryColor: '#3b82f6',
    onPlay: vi.fn(),
    onRemove: vi.fn(),
    onAddToPlaylist: vi.fn(),
    onContextMenu: vi.fn(),
  }
}

describe('QueueItem', () => {
  it('导出固定行高常量 62', () => {
    expect(QUEUE_ROW_HEIGHT).toBe(62)
  })

  it('非当前曲：显示序号、歌名与歌手，点击行触发播放', () => {
    const props = makeProps(false)
    render(<QueueItem {...props} />)

    expect(screen.getByText('Song 1')).toBeInTheDocument()
    expect(screen.getByText('Artist 1')).toBeInTheDocument()
    expect(screen.getByText('1')).toBeInTheDocument()

    fireEvent.click(screen.getByText('Song 1').closest('div')!)
    expect(props.onPlay).toHaveBeenCalledTimes(1)
    expect(props.onPlay).toHaveBeenCalledWith(0)
  })

  it('当前曲：显示均衡器动画条，不显示序号', () => {
    const props = makeProps(true)
    render(<QueueItem {...props} />)

    expect(screen.getByText('Song 1')).toBeInTheDocument()
    expect(screen.queryByText('1')).toBeNull()
    expect(document.querySelectorAll('.eq-bar')).toHaveLength(3)
  })

  it('点击移除按钮触发 onRemove，且不冒泡到行的播放回调', () => {
    const props = makeProps()
    render(<QueueItem {...props} />)

    fireEvent.click(screen.getByRole('button', { name: '从队列移除' }))
    expect(props.onRemove).toHaveBeenCalledTimes(1)
    expect(props.onRemove).toHaveBeenCalledWith(0)
    expect(props.onPlay).not.toHaveBeenCalled()
  })

  it('点击加入歌单按钮回传歌曲与锚点元素', () => {
    const props = makeProps()
    render(<QueueItem {...props} />)

    const addBtn = screen.getByRole('button', { name: '把「Song 1」加入歌单' })
    fireEvent.click(addBtn)
    expect(props.onAddToPlaylist).toHaveBeenCalledTimes(1)
    const [calledSong, anchorEl] = props.onAddToPlaylist.mock.calls[0]
    expect(calledSong).toBe(song)
    expect(anchorEl).toBe(addBtn)
    expect(props.onPlay).not.toHaveBeenCalled()
  })

  it('右键触发 onContextMenu 并阻止默认菜单', () => {
    const props = makeProps()
    render(<QueueItem {...props} />)

    const row = screen.getByText('Song 1').closest('div')!
    fireEvent.contextMenu(row)
    expect(props.onContextMenu).toHaveBeenCalledTimes(1)
    const [calledSong, event] = props.onContextMenu.mock.calls[0]
    expect(calledSong).toBe(song)
    expect(event.defaultPrevented).toBe(true)
  })
})
