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

  it('标准版不渲染 AutoMix 入口，Pro 版渲染三档与关闭并可切换', async () => {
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
    expect(screen.getByRole('button', { name: '关闭' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '柔滑渐变' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '节拍融合' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(screen.getByRole('button', { name: '滤波冲切' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(screen.getByText(/约 8 秒等功率长交叉/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '节拍融合' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('beat'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('beat'))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '节拍融合' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
    )
    expect(mockToast.success).toHaveBeenCalledWith('AutoMix 设置已保存')

    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    await waitFor(() => expect(mockSetAutoMixMode).toHaveBeenCalledWith('off'))
    await waitFor(() => expect(usePlayerStore.getState().automixMode).toBe('off'))
  })

  it('Pro 版保存失败时保持原档位并只弹一条错误提示', async () => {
    if (!IS_PRO_EDITION) return
    mockSetAutoMixMode.mockRejectedValueOnce(new Error('写入失败'))
    render(<AutoMixSettingsCard primaryColor="#ff8800" />)

    fireEvent.click(screen.getByRole('button', { name: '滤波冲切' }))
    await waitFor(() => expect(mockToast.error).toHaveBeenCalledTimes(1))
    expect(mockToast.error.mock.calls[0][0]).toContain('写入失败')
    expect(usePlayerStore.getState().automixMode).toBe('smooth')
    expect(screen.getByRole('button', { name: '柔滑渐变' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('Pro 版禁用时按钮不可点击，关闭状态不显示档位说明', () => {
    if (!IS_PRO_EDITION) return
    usePlayerStore.setState({ automixMode: 'off' })
    const { rerender } = render(<AutoMixSettingsCard primaryColor="#ff8800" />)
    expect(screen.queryByText(/等功率长交叉/)).not.toBeInTheDocument()
    const button = screen.getByRole('button', { name: '柔滑渐变' })
    rerender(<AutoMixSettingsCard primaryColor="#ff8800" disabled />)
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(mockSetAutoMixMode).not.toHaveBeenCalled()
  })
})
