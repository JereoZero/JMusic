import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '../../../test/utils'
import { IS_PRO_EDITION } from '../../../config/edition'
import AutoMixSettingsCard from '@automix-settings'

const { mockToast, mockSetAutoMixMode, mockGetPlaybackSettings } = vi.hoisted(() => ({
  mockToast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
  mockSetAutoMixMode: vi.fn(),
  mockGetPlaybackSettings: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: mockToast }))
vi.mock('../../../api/modules/automix', () => ({ setAutoMixMode: mockSetAutoMixMode }))
vi.mock('../../../api/modules', () => ({
  getPlaybackSettings: mockGetPlaybackSettings,
}))

import { usePlayerStore } from '../../../stores/playerStore'

describe('AutoMix 设置卡片（edition 隔离）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSetAutoMixMode.mockResolvedValue(undefined)
    usePlayerStore.setState({ automixMode: 'smooth' })
    mockGetPlaybackSettings.mockImplementation(async () => ({
      gapless: true,
      replay_gain_mode: 'off',
      output_device: null,
      automix_mode: usePlayerStore.getState().automixMode,
    }))
  })

  it('标准版不渲染 AutoMix 入口，Pro 版渲染家族与细分档位', async () => {
    const { container } = render(<AutoMixSettingsCard primaryColor="#ff8800" />)

    if (!IS_PRO_EDITION) {
      expect(container).toBeEmptyDOMElement()
      expect(screen.queryByText('AutoMix 自动混音')).not.toBeInTheDocument()
      expect(screen.queryByText('PRE-ALPHA')).not.toBeInTheDocument()
      return
    }

    expect(screen.getByText('AutoMix 自动混音')).toBeInTheDocument()
    expect(screen.getByText('PRO')).toBeInTheDocument()
    expect(screen.getByText('PRE-ALPHA')).toBeInTheDocument()
    for (const family of ['关闭', '柔滑', '节拍', '滤波', '切点']) {
      expect(screen.getByRole('button', { name: family })).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: '柔滑' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '节拍' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: '1-1 标准' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '1-2 短叠' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(screen.getByRole('button', { name: '1-3 自然' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '1-4 长融' })).toBeInTheDocument()
    expect(screen.getByText('柔滑 · 1-1 标准')).toBeInTheDocument()
    expect(screen.getByText(/约 2\.4 秒平滑收束/)).toBeInTheDocument()
    expect(screen.getByText('更适合：抒情慢歌、流行人声、通用兜底')).toBeInTheDocument()
  })

  it('Pro 版可在柔滑家族内切换短叠/自然细分档位', async () => {
    if (!IS_PRO_EDITION) return
    render(<AutoMixSettingsCard primaryColor="#ff8800" />)

    fireEvent.click(screen.getByRole('button', { name: '1-2 短叠' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('smooth_short'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('smooth_short'))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '1-2 短叠' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
    )
    expect(screen.getByText('柔滑 · 1-2 短叠')).toBeInTheDocument()
    expect(screen.getByText(/约 1\.4 秒快速收束/)).toBeInTheDocument()
    expect(mockToast.success).toHaveBeenCalledWith('AutoMix 设置已保存')

    fireEvent.click(screen.getByRole('button', { name: '1-3 自然' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('smooth_natural'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('smooth_natural'))
    expect(screen.getByText('柔滑 · 1-3 自然')).toBeInTheDocument()
    expect(screen.getByText(/约 0\.7 秒轻微收束/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '1-4 长融' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('smooth_long'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('smooth_long'))
    expect(screen.getByText('柔滑 · 1-4 长融')).toBeInTheDocument()
    expect(screen.getByText(/拍点\/乐句对齐的约 12 秒等功率长融/)).toBeInTheDocument()
  })

  it('切换到节拍/滤波/切点家族时选中默认档位并刷新细分按钮', async () => {
    if (!IS_PRO_EDITION) return
    render(<AutoMixSettingsCard primaryColor="#ff8800" />)

    fireEvent.click(screen.getByRole('button', { name: '节拍' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('beat'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('beat'))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '2-1 贴拍' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
    )
    expect(screen.getByRole('button', { name: '2-2 快接' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '2-3 乐句长混' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '2-4 乐句快接' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '1-1 标准' })).not.toBeInTheDocument()
    expect(screen.getByText('节拍 · 2-1 贴拍')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '2-2 快接' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('beat_quick'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('beat_quick'))
    expect(screen.getByText('节拍 · 2-2 快接')).toBeInTheDocument()
    expect(screen.getByText(/约 3 秒内完成交接/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '2-3 乐句长混' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('beat_phrase'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('beat_phrase'))
    expect(screen.getByText('节拍 · 2-3 乐句长混')).toBeInTheDocument()
    expect(screen.getByText(/四小节乐句边界/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '2-4 乐句快接' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('beat_phrase_quick'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('beat_phrase_quick'))
    expect(screen.getByText('节拍 · 2-4 乐句快接')).toBeInTheDocument()
    expect(screen.getByText(/曲尾强拍切入/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '滤波' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('filter'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('filter'))
    expect(screen.getByRole('button', { name: '3-1 标准' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: '3-2 快切' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('filter_fast'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('filter_fast'))
    expect(screen.getByText('滤波 · 3-2 快切')).toBeInTheDocument()
    expect(screen.getByText(/约 2.4 秒快速低通扫频/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '3-3 轻量长扫' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '3-3 轻量长扫' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('filter_light'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('filter_light'))
    expect(screen.getByText('滤波 · 3-3 轻量长扫')).toBeInTheDocument()
    expect(screen.getByText(/约 12 秒轻量低通长扫/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '切点' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('cut_beat'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('cut_beat'))
    expect(screen.getByRole('button', { name: '4-1 直切' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '切点' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('切点 · 4-1 直切')).toBeInTheDocument()
    expect(screen.getByText(/约 0.3 秒极短交叉/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '4-2 短扫切' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '4-2 短扫切' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('cut_sweep'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('cut_sweep'))
    expect(screen.getByText('切点 · 4-2 短扫切')).toBeInTheDocument()
    expect(screen.getByText(/短低通扫频/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('off'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('off'))
    expect(screen.queryByRole('button', { name: '4-1 直切' })).not.toBeInTheDocument()
  })

  it('Pro 版保存失败时保持原档位并只弹一条错误提示', async () => {
    if (!IS_PRO_EDITION) return
    mockSetAutoMixMode.mockRejectedValueOnce(new Error('写入失败'))
    render(<AutoMixSettingsCard primaryColor="#ff8800" />)

    fireEvent.click(screen.getByRole('button', { name: '滤波' }))
    await waitFor(() => expect(mockToast.error).toHaveBeenCalledTimes(1))
    expect(mockToast.error.mock.calls[0][0]).toContain('写入失败')
    expect(usePlayerStore.getState().automixMode).toBe('smooth')
    expect(screen.getByRole('button', { name: '柔滑' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '1-1 标准' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('Pro 版关闭状态不显示细分档位与说明，禁用时按钮不可点击', () => {
    if (!IS_PRO_EDITION) return
    usePlayerStore.setState({ automixMode: 'off' })
    const { rerender } = render(<AutoMixSettingsCard primaryColor="#ff8800" />)
    expect(screen.queryByText(/等功率长交叉/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '1-1 标准' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '关闭' })).toHaveAttribute('aria-pressed', 'true')
    const button = screen.getByRole('button', { name: '柔滑' })
    rerender(<AutoMixSettingsCard primaryColor="#ff8800" disabled />)
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(mockSetAutoMixMode).not.toHaveBeenCalled()
  })
})
