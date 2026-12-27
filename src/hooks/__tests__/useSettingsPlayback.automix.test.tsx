import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '../../test/utils'

const { mockApi, mockToast } = vi.hoisted(() => ({
  mockToast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
  mockApi: {
    getPlaybackSettings: vi.fn(),
    setPlaybackOptions: vi.fn(),
    setAutoMixMode: vi.fn(),
    listOutputDevices: vi.fn(),
    setOutputDevice: vi.fn(),
  },
}))

vi.mock('sonner', () => ({ toast: mockToast }))
vi.mock('../../api/modules', () => mockApi)

import { useSettingsPlayback } from '../useSettingsPlayback'

describe('useSettingsPlayback AutoMix', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockApi.getPlaybackSettings.mockResolvedValue({
      gapless: true,
      replay_gain_mode: 'off',
      output_device: null,
      automix_mode: 'beat',
    })
    mockApi.listOutputDevices.mockResolvedValue([])
    mockApi.setAutoMixMode.mockResolvedValue(undefined)
  })

  it('读取持久化 AutoMix 档位并切换保存', async () => {
    const { result } = renderHook(() => useSettingsPlayback())
    await waitFor(() => expect(result.current.automixMode).toBe('beat'))

    await act(async () => {
      await result.current.handleChangeAutoMix('filter')
    })

    expect(mockApi.setAutoMixMode).toHaveBeenCalledWith('filter')
    expect(result.current.automixMode).toBe('filter')
    expect(mockToast.success).toHaveBeenCalledWith('AutoMix 设置已保存')
  })

  it('保存失败回滚 UI 状态并只弹一条错误提示', async () => {
    mockApi.setAutoMixMode.mockRejectedValueOnce(new Error('写入失败'))
    const { result } = renderHook(() => useSettingsPlayback())
    await waitFor(() => expect(result.current.automixMode).toBe('beat'))

    await act(async () => {
      await result.current.handleChangeAutoMix('smooth')
    })

    expect(result.current.automixMode).toBe('beat')
    await waitFor(() => expect(mockToast.error).toHaveBeenCalledTimes(1))
    expect(mockToast.error.mock.calls[0][0]).toContain('写入失败')
  })

  it('标准版后端省略 automix_mode 时保持 off', async () => {
    mockApi.getPlaybackSettings.mockResolvedValue({
      gapless: true,
      replay_gain_mode: 'off',
      output_device: null,
    })
    const { result } = renderHook(() => useSettingsPlayback())
    await waitFor(() => expect(mockApi.getPlaybackSettings).toHaveBeenCalled())
    await waitFor(() => expect(result.current.automixMode).toBe('off'))
  })
})
