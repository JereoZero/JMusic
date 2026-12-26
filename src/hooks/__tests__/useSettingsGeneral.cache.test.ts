import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useSettingsGeneral } from '../useSettingsGeneral'
import { useLibraryStore } from '../../stores/libraryStore'
import {
  getCachedPlayHistory,
  resetPlayHistoryCache,
  writePlayHistoryCache,
} from '../../utils/playHistoryCache'
import type { PlayHistory } from '../../api'
import { InvokeTimeoutError } from '../../api/modules/types'

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  }),
}))

import { toast } from 'sonner'

const { mockApi, mockConfirm } = vi.hoisted(() => ({
  mockApi: {
    getPrimaryMusicFolder: vi.fn(),
    getSecondaryFolders: vi.fn(),
    clearPlayHistory: vi.fn(),
    clearLikedSongs: vi.fn(),
    clearHiddenSongs: vi.fn(),
    scanFolder: vi.fn(),
    exportLibraryBackup: vi.fn(),
  },
  mockConfirm: vi.fn(),
}))

vi.mock('../../api/modules', () => mockApi)

vi.mock('../../stores/dialogStore', () => ({
  confirmDialog: mockConfirm,
}))

vi.mock('../../hooks', () => ({
  useUpdateCheck: () => ({
    updateInfo: null,
    isChecking: false,
    error: null,
    checkUpdate: vi.fn().mockResolvedValue(undefined),
    clearUpdateInfo: vi.fn(),
  }),
  useScanProgress: () => ({ progressText: '', percent: 0, reset: vi.fn() }),
}))

vi.mock('../useSettingsPlayback', () => ({
  useSettingsPlayback: () => ({
    gaplessEnabled: true,
    replayGainMode: 'off',
    outputDevice: null,
    outputDevices: [],
    playbackBusy: false,
    handleToggleGapless: vi.fn(),
    handleChangeReplayGain: vi.fn(),
    handleChangeOutputDevice: vi.fn(),
    handleRefreshOutputDevices: vi.fn(),
  }),
}))

vi.mock('../useSettingsSystem', () => ({
  useSettingsSystem: () => ({
    closeToTray: false,
    autostart: false,
    systemBusy: false,
    folderWatch: false,
    handleToggleCloseToTray: vi.fn(),
    handleToggleAutostart: vi.fn(),
    handleToggleFolderWatch: vi.fn(),
  }),
}))

vi.mock('../useSettingsDataProtection', () => ({
  useSettingsDataProtection: () => ({
    dataStatus: null,
    latestDataBackup: null,
    dataBackupBusy: false,
    dataFolderBusy: false,
    handleBackupDatabaseNow: vi.fn(),
    handleOpenBackupFolder: vi.fn(),
  }),
}))

const HISTORY: PlayHistory[] = [
  {
    id: 1,
    path: '/music/old.mp3',
    played_at: '2026-12-20T00:00:00Z',
    duration: 180,
    completed: 1,
    title: '旧歌',
    artist: '歌手甲',
    album: '专辑甲',
  },
]

describe('useSettingsGeneral 清空历史的播放历史缓存失效', () => {
  beforeEach(() => {
    resetPlayHistoryCache()
    mockConfirm.mockReset()
    mockApi.getPrimaryMusicFolder.mockReset().mockResolvedValue('/music')
    mockApi.getSecondaryFolders.mockReset().mockResolvedValue([])
    mockApi.clearPlayHistory.mockReset().mockResolvedValue(undefined)
    useLibraryStore.setState({
      fetchPlayCounts: vi.fn().mockResolvedValue(undefined),
    })
  })

  it('确认清空播放历史后重置 HistoryView 缓存', async () => {
    writePlayHistoryCache(HISTORY)
    mockConfirm.mockResolvedValue(true)
    const { result } = renderHook(() => useSettingsGeneral())
    await waitFor(() => expect(mockApi.getPrimaryMusicFolder).toHaveBeenCalled())

    await act(async () => {
      await result.current.handleClearPlayHistory()
    })

    expect(mockApi.clearPlayHistory).toHaveBeenCalledTimes(1)
    expect(getCachedPlayHistory()).toBeNull()
  })

  it('清空历史失败时只弹一条带动作文案的错误提示（S1-18）', async () => {
    mockConfirm.mockResolvedValue(true)
    mockApi.clearPlayHistory.mockRejectedValueOnce(new Error('磁盘只读'))
    vi.mocked(toast.error).mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { result } = renderHook(() => useSettingsGeneral())
    await waitFor(() => expect(mockApi.getPrimaryMusicFolder).toHaveBeenCalled())

    await act(async () => {
      await result.current.handleClearPlayHistory()
    })

    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledWith('清空失败：磁盘只读')
  })

  it('导出曲库备份写超时结果未知时提示检查保存位置（S1-17）', async () => {
    mockApi.exportLibraryBackup.mockRejectedValueOnce(
      new InvokeTimeoutError('export_library_backup', 20_000, 'write')
    )
    vi.mocked(toast.warning).mockClear()
    vi.mocked(toast.error).mockClear()
    const { result } = renderHook(() => useSettingsGeneral())
    await waitFor(() => expect(mockApi.getPrimaryMusicFolder).toHaveBeenCalled())

    await act(async () => {
      await result.current.tabProps.handleExportBackup()
    })

    expect(toast.warning).toHaveBeenCalledWith('导出曲库备份结果未确认', {
      description: '操作可能已生效，请检查所选保存位置是否已生成备份文件，不要立即重复导出。',
      duration: 7000,
    })
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('取消确认时不清空历史也不重置缓存', async () => {
    writePlayHistoryCache(HISTORY)
    mockConfirm.mockResolvedValue(false)

    const { result } = renderHook(() => useSettingsGeneral())
    await waitFor(() => expect(mockApi.getPrimaryMusicFolder).toHaveBeenCalled())

    await act(async () => {
      await result.current.handleClearPlayHistory()
    })

    expect(mockApi.clearPlayHistory).not.toHaveBeenCalled()
    expect(getCachedPlayHistory()).toEqual(HISTORY)
  })
})
