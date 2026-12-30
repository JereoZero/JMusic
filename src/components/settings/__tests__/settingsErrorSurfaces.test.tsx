import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, renderHook, screen, fireEvent, waitFor, act } from '../../../test/utils'

const { mockApi, mockAgentApi, mockToast } = vi.hoisted(() => ({
  mockToast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
  mockAgentApi: {
    getAgentControlStatus: vi.fn(),
    getAgentCliInfo: vi.fn(),
    setAgentControlEnabled: vi.fn(),
  },
  mockApi: {
    getPlaybackSettings: vi.fn(),
    listOutputDevices: vi.fn(),
    setPlaybackOptions: vi.fn(),
    setOutputDevice: vi.fn(),
    getSystemSettings: vi.fn(),
    getFolderWatchEnabled: vi.fn(),
    setCloseToTray: vi.fn(),
    setAutostart: vi.fn(),
    setFolderWatchEnabled: vi.fn(),
    getDataProtectionStatus: vi.fn(),
    backupDatabaseNow: vi.fn(),
    openDataBackupFolder: vi.fn(),
  },
}))

vi.mock('sonner', () => ({ toast: mockToast }))
vi.mock('../../../api/modules', () => mockApi)
vi.mock('../../../api/modules/agent', () => mockAgentApi)

import SettingsAgentTab from '../SettingsAgentTab'
import { useSettingsPlayback } from '../../../hooks/useSettingsPlayback'
import { useSettingsSystem } from '../../../hooks/useSettingsSystem'
import { useSettingsDataProtection } from '../../../hooks/useSettingsDataProtection'

const DATA_STATUS = {
  backup_dir: '/music/.jlocal/backups',
  auto_backup_enabled: true,
  keep_count: 8,
  backups: [],
  last_run_app_version: '1.8.2',
  current_app_version: '1.8.2',
}

describe('设置页失败入口只弹一条错误 toast（S1-18）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockAgentApi.getAgentControlStatus.mockResolvedValue({ enabled: true, protocol_version: 1 })
    mockAgentApi.getAgentCliInfo.mockResolvedValue({
      path: '/x/jlocal-cli',
      in_path: true,
      path_entry: null,
    })
    mockApi.getPlaybackSettings.mockResolvedValue({
      gapless: true,
      replay_gain_mode: 'off',
      output_device: null,
    })
    mockApi.listOutputDevices.mockResolvedValue([])
    mockApi.getSystemSettings.mockResolvedValue({ close_to_tray: true, autostart: false })
    mockApi.getFolderWatchEnabled.mockResolvedValue(false)
    mockApi.getDataProtectionStatus.mockResolvedValue(DATA_STATUS)
  })

  it('SettingsAgentTab：切换 Agent 控制失败只弹一条含详情的提示', async () => {
    mockAgentApi.setAgentControlEnabled.mockRejectedValueOnce(new Error('权限被拒绝'))
    render(<SettingsAgentTab primaryColor="#ff8800" />)
    await waitFor(() => expect(mockAgentApi.getAgentControlStatus).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('switch', { name: '允许本机 Agent 控制' }))
    await waitFor(() =>
      expect(mockToast.error).toHaveBeenCalledWith('切换 Agent 控制失败：权限被拒绝')
    )
    expect(mockToast.error).toHaveBeenCalledTimes(1)
  })

  it('useSettingsPlayback：保存播放设置失败只弹一条提示', async () => {
    mockApi.setPlaybackOptions.mockRejectedValueOnce(new Error('写入失败'))
    const { result } = renderHook(() => useSettingsPlayback())
    await waitFor(() => expect(mockApi.getPlaybackSettings).toHaveBeenCalled())
    await act(async () => {
      result.current.handleChangeReplayGain('track')
    })
    await waitFor(() => expect(mockToast.error).toHaveBeenCalledWith('保存播放设置失败：写入失败'))
    expect(mockToast.error).toHaveBeenCalledTimes(1)
  })

  it('useSettingsSystem：保存托盘设置失败只弹一条提示', async () => {
    mockApi.setCloseToTray.mockRejectedValueOnce(new Error('托盘失败'))
    const { result } = renderHook(() => useSettingsSystem())
    await waitFor(() => expect(mockApi.getSystemSettings).toHaveBeenCalled())
    await act(async () => {
      await result.current.handleToggleCloseToTray()
    })
    await waitFor(() => expect(mockToast.error).toHaveBeenCalledWith('保存托盘设置失败：托盘失败'))
    expect(mockToast.error).toHaveBeenCalledTimes(1)
  })

  it('useSettingsDataProtection：备份数据库失败只弹一条提示', async () => {
    mockApi.backupDatabaseNow.mockRejectedValueOnce(new Error('磁盘已满'))
    const { result } = renderHook(() => useSettingsDataProtection())
    await waitFor(() => expect(mockApi.getDataProtectionStatus).toHaveBeenCalled())
    await act(async () => {
      await result.current.handleBackupDatabaseNow()
    })
    await waitFor(() => expect(mockToast.error).toHaveBeenCalledWith('备份数据库失败：磁盘已满'))
    expect(mockToast.error).toHaveBeenCalledTimes(1)
  })
})
