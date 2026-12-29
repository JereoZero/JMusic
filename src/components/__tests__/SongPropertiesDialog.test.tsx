import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '../../test/utils'
import SongPropertiesDialog from '../SongPropertiesDialog'
import type { Song } from '../../types'

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    getSongFileInfo: vi.fn(),
    revealSongInFolder: vi.fn(),
  },
}))

vi.mock('../../api', () => ({ default: mockApi }))

const SONG: Song = {
  id: '1',
  title: '七里香',
  artist: '周杰伦',
  album: '七里香',
  duration: 299,
  path: '/music/qilixiang.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

describe('SongPropertiesDialog', () => {
  it('打开带遮罩/面板入场类，关闭先生效退场标记再卸载', async () => {
    mockApi.getSongFileInfo.mockResolvedValue({
      title: '七里香',
      artist: '周杰伦',
      album: '七里香',
      duration: 299,
      extension: 'mp3',
      bitrate_kbps: 320,
      sample_rate_hz: 44100,
      channels: 2,
      bit_depth: 16,
      file_size: 1024,
      modified_at_ms: null,
      path: SONG.path,
    })
    const onClose = vi.fn()
    const { rerender } = render(<SongPropertiesDialog song={SONG} onClose={onClose} />)
    const dialog = screen.getByRole('dialog', { name: '歌曲属性：七里香' })
    expect(dialog).toHaveClass('overlay-dialog-in')
    expect(dialog.parentElement).toHaveClass('overlay-dialog-scrim-in')
    expect(dialog.parentElement).toHaveAttribute('data-state', 'open')
    await waitFor(() => {
      expect(mockApi.getSongFileInfo).toHaveBeenCalledWith(SONG.path)
      expect(screen.getByText('320 kbps')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: '关闭歌曲属性' }))
    expect(onClose).toHaveBeenCalled()

    rerender(<SongPropertiesDialog song={null} onClose={onClose} />)
    const closing = screen.getByRole('dialog', { name: '歌曲属性：七里香' })
    expect(closing.parentElement).toHaveAttribute('data-state', 'closing')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '歌曲属性：七里香' })).toBeNull()
    })
  })
})
