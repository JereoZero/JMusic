import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '../../../test/utils'
import { IS_PRO_EDITION } from '../../../config/edition'
import AutoMixSettingsCard from '@automix-settings'

const { mockToast, mockSetAutoMixMode, mockSetProducerMode, mockGetPlaybackSettings } = vi.hoisted(
  () => ({
    mockToast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
    mockSetAutoMixMode: vi.fn(),
    mockSetProducerMode: vi.fn(),
    mockGetPlaybackSettings: vi.fn(),
  })
)

vi.mock('sonner', () => ({ toast: mockToast }))
vi.mock('../../../api/modules/automix', () => ({ setAutoMixMode: mockSetAutoMixMode }))
vi.mock('../../../api/modules', () => ({
  getPlaybackSettings: mockGetPlaybackSettings,
  setProducerMode: mockSetProducerMode,
  prepareNextSong: vi.fn().mockResolvedValue(true),
}))

import { usePlayerStore } from '../../../stores/playerStore'

describe('AutoMix 设置卡片（edition 隔离）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSetAutoMixMode.mockResolvedValue(undefined)
    mockSetProducerMode.mockResolvedValue(undefined)
    usePlayerStore.setState({ automixMode: 'smooth', producerMode: false, isPlaying: false })
    mockGetPlaybackSettings.mockImplementation(async () => ({
      gapless: true,
      replay_gain_mode: 'off',
      output_device: null,
      automix_mode: usePlayerStore.getState().automixMode,
      producer_mode: usePlayerStore.getState().producerMode,
    }))
  })

  it('标准版不渲染 AutoMix 入口，Pro 版渲染直白命名的家族与细分档位', () => {
    const { container } = render(<AutoMixSettingsCard primaryColor="#ff8800" />)

    if (!IS_PRO_EDITION) {
      expect(container).toBeEmptyDOMElement()
      expect(screen.queryByText('AutoMix 自动混音')).not.toBeInTheDocument()
      expect(screen.queryByText('BETA')).not.toBeInTheDocument()
      return
    }

    expect(screen.getByText('AutoMix 自动混音')).toBeInTheDocument()
    expect(screen.getByText('PRO')).toBeInTheDocument()
    expect(screen.getByText('BETA')).toBeInTheDocument()
    expect(
      screen.getByText(/档位名直接写时长、手法和关键频率；适合风格放在说明里/)
    ).toBeInTheDocument()
    for (const family of ['关闭', '淡出/叠合', '拍点/乐句', '低通扫频', '直切/扫切']) {
      expect(screen.getByRole('button', { name: family })).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: '淡出/叠合' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: '拍点/乐句' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(screen.getByRole('button', { name: '1-1 2.4s淡出' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: '1-2 1.4s淡出' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(screen.getByRole('button', { name: '1-3 0.7s淡出' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '1-4 12s叠合' })).toBeInTheDocument()
    expect(screen.getByText('淡出/叠合 · 1-1 2.4s淡出')).toBeInTheDocument()
    expect(screen.getByText(/旧曲全频 2\.4s 淡出到静音/)).toBeInTheDocument()
    expect(screen.getByText('适合风格：抒情慢歌、流行人声、通用兜底')).toBeInTheDocument()
    expect(screen.getByText('2.4s 全频淡出')).toBeInTheDocument()
    expect(screen.getByText('0s 重叠')).toBeInTheDocument()
  })

  it('Pro 版可在淡出/叠合家族内切换 1.4s/0.7s/12s 档位', async () => {
    if (!IS_PRO_EDITION) return
    render(<AutoMixSettingsCard primaryColor="#ff8800" />)

    fireEvent.click(screen.getByRole('button', { name: '1-2 1.4s淡出' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('smooth_short'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('smooth_short'))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '1-2 1.4s淡出' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
    )
    expect(screen.getByText('淡出/叠合 · 1-2 1.4s淡出')).toBeInTheDocument()
    expect(screen.getByText(/旧曲全频 1\.4s 淡出到静音/)).toBeInTheDocument()
    expect(mockToast.success).toHaveBeenCalledWith('AutoMix 设置已保存')

    fireEvent.click(screen.getByRole('button', { name: '1-3 0.7s淡出' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('smooth_natural'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('smooth_natural'))
    expect(screen.getByText('淡出/叠合 · 1-3 0.7s淡出')).toBeInTheDocument()
    expect(screen.getByText(/旧曲全频 0\.7s 淡出到静音/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '1-4 12s叠合' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('smooth_long'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('smooth_long'))
    expect(screen.getByText('淡出/叠合 · 1-4 12s叠合')).toBeInTheDocument()
    expect(screen.getByText(/12s 等功率叠合，拍点\/乐句对齐/)).toBeInTheDocument()
    expect(screen.getByText('锁调 ±6%')).toBeInTheDocument()
  })

  it('切换拍点/乐句、低通扫频、直切/扫切家族时刷新带秒数和频率的档位名', async () => {
    if (!IS_PRO_EDITION) return
    render(<AutoMixSettingsCard primaryColor="#ff8800" />)

    fireEvent.click(screen.getByRole('button', { name: '拍点/乐句' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('beat'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('beat'))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '2-1 8s拍点叠合' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
    )
    expect(screen.getByRole('button', { name: '2-2 3s拍点叠合' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '2-3 8s乐句叠合' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '2-4 3s强拍叠合' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '1-1 2.4s淡出' })).not.toBeInTheDocument()
    expect(screen.getByText('拍点/乐句 · 2-1 8s拍点叠合')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '2-2 3s拍点叠合' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('beat_quick'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('beat_quick'))
    expect(screen.getByText('拍点/乐句 · 2-2 3s拍点叠合')).toBeInTheDocument()
    expect(screen.getByText(/目标 3s 等功率叠合/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '2-3 8s乐句叠合' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('beat_phrase'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('beat_phrase'))
    expect(screen.getByText('拍点/乐句 · 2-3 8s乐句叠合')).toBeInTheDocument()
    expect(screen.getByText(/四小节乐句边界/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '2-4 3s强拍叠合' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('beat_phrase_quick'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('beat_phrase_quick'))
    expect(screen.getByText('拍点/乐句 · 2-4 3s强拍叠合')).toBeInTheDocument()
    expect(screen.getByText(/曲尾强拍切出/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '低通扫频' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('filter'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('filter'))
    expect(screen.getByRole('button', { name: '3-1 7.4s扫频→520Hz' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    fireEvent.click(screen.getByRole('button', { name: '3-2 2.4s扫频→700Hz' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('filter_fast'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('filter_fast'))
    expect(screen.getByText('低通扫频 · 3-2 2.4s扫频→700Hz')).toBeInTheDocument()
    expect(screen.getByText(/总约 2\.4s/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '3-3 12s扫频→560Hz' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '3-3 12s扫频→560Hz' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('filter_light'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('filter_light'))
    expect(screen.getByText('低通扫频 · 3-3 12s扫频→560Hz')).toBeInTheDocument()
    expect(screen.getByText(/总 12s：旧曲 20kHz→560Hz 浅扫频约 9\.6s/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '直切/扫切' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('cut_beat'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('cut_beat'))
    expect(screen.getByRole('button', { name: '4-1 0.3s直切' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: '直切/扫切' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByText('直切/扫切 · 4-1 0.3s直切')).toBeInTheDocument()
    expect(screen.getByText(/0\.3s 极短等功率交叉/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '4-2 1.5s扫切→720Hz' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '4-2 1.5s扫切→720Hz' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('cut_sweep'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('cut_sweep'))
    expect(screen.getByText('直切/扫切 · 4-2 1.5s扫切→720Hz')).toBeInTheDocument()
    expect(screen.getByText(/拍点前总约 1\.5s/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('off'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('off'))
    expect(screen.queryByRole('button', { name: '4-1 0.3s直切' })).not.toBeInTheDocument()
  })

  it('Pro 版保存失败时保持原档位并只弹一条错误提示', async () => {
    if (!IS_PRO_EDITION) return
    mockSetAutoMixMode.mockRejectedValueOnce(new Error('写入失败'))
    render(<AutoMixSettingsCard primaryColor="#ff8800" />)

    fireEvent.click(screen.getByRole('button', { name: '低通扫频' }))
    await waitFor(() => expect(mockToast.error).toHaveBeenCalledTimes(1))
    expect(mockToast.error.mock.calls[0][0]).toContain('写入失败')
    expect(usePlayerStore.getState().automixMode).toBe('smooth')
    expect(screen.getByRole('button', { name: '淡出/叠合' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: '1-1 2.4s淡出' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })

  it('Pro 版关闭状态不显示细分档位与说明，禁用时按钮不可点击', () => {
    if (!IS_PRO_EDITION) return
    usePlayerStore.setState({ automixMode: 'off' })
    const { rerender } = render(<AutoMixSettingsCard primaryColor="#ff8800" />)
    expect(screen.queryByText(/等功率叠合/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '1-1 2.4s淡出' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '关闭' })).toHaveAttribute('aria-pressed', 'true')
    const button = screen.getByRole('button', { name: '淡出/叠合' })
    rerender(<AutoMixSettingsCard primaryColor="#ff8800" disabled />)
    expect(button).toBeDisabled()
  })

  it('Pro 版制作人模式开关独立于 AutoMix 档位，可持久化开关并同步 store', async () => {
    if (!IS_PRO_EDITION) return
    usePlayerStore.setState({ automixMode: 'off' })
    render(<AutoMixSettingsCard primaryColor="#ff8800" />)
    const toggle = screen.getByRole('switch', { name: '制作人模式' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(
      screen.getByText(/仅随机热播生效：按当前曲 BPM 与和声兼容挑选下一首/)
    ).toBeInTheDocument()

    fireEvent.click(toggle)
    await waitFor(() => expect(mockSetProducerMode).toHaveBeenCalledWith(true))
    await waitFor(() => expect(usePlayerStore.getState().producerMode).toBe(true))
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(usePlayerStore.getState().automixMode).toBe('off')
    expect(mockToast.success).toHaveBeenCalledWith('制作人模式已开启')

    fireEvent.click(toggle)
    await waitFor(() => expect(mockSetProducerMode).toHaveBeenCalledWith(false))
    await waitFor(() => expect(usePlayerStore.getState().producerMode).toBe(false))
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(mockToast.success).toHaveBeenCalledWith('制作人模式已关闭')
  })

  it('Pro 版制作人模式保存失败时保持原状态并只弹一条错误提示', async () => {
    if (!IS_PRO_EDITION) return
    mockSetProducerMode.mockRejectedValueOnce(new Error('写入失败'))
    render(<AutoMixSettingsCard primaryColor="#ff8800" />)
    const toggle = screen.getByRole('switch', { name: '制作人模式' })

    fireEvent.click(toggle)
    await waitFor(() => expect(mockToast.error).toHaveBeenCalledTimes(1))
    expect(mockToast.error.mock.calls[0][0]).toContain('写入失败')
    expect(usePlayerStore.getState().producerMode).toBe(false)
    expect(toggle).toHaveAttribute('aria-checked', 'false')
  })

  it('Pro 版制作人模式开关在禁用时不可点击', () => {
    if (!IS_PRO_EDITION) return
    render(<AutoMixSettingsCard primaryColor="#ff8800" disabled />)
    expect(screen.getByRole('switch', { name: '制作人模式' })).toBeDisabled()
  })
})
