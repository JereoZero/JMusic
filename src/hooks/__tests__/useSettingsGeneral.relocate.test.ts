import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useSettingsGeneral } from '../useSettingsGeneral'
import { useLibraryStore } from '../../stores/libraryStore'
import {
  getLyricOffsetMs,
  pruneLyricOffsets,
  pruneLyricOffsetsForLibrary,
  setLyricOffsetMs,
} from '../useLyricOffset'

const { mockApi, mockConfirm } = vi.hoisted(() => ({
  mockApi: {
    getPrimaryMusicFolder: vi.fn(),
    getSecondaryFolders: vi.fn(),
    pickRelocationFolder: vi.fn(),
    relocateMissingSongs: vi.fn(),
    getMissingSongs: vi.fn(),
  },
  mockConfirm: vi.fn(),
}))

vi.mock('../../api/modules', () => mockApi)

vi.mock('../../stores/dialogStore', () => ({
  confirmDialog: mockConfirm,
}))

vi.mock('../../stores/playlistStore', () => ({
  usePlaylistStore: {
    getState: () => ({ fetchPlaylists: vi.fn().mockResolvedValue(undefined) }),
  },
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

describe('useSettingsGeneral 重新定位缺失歌曲时迁移歌词偏移（S3-05）', () => {
  beforeEach(() => {
    localStorage.clear()
    pruneLyricOffsets(new Set())
    mockConfirm.mockReset()
    mockApi.getPrimaryMusicFolder.mockReset().mockResolvedValue('/music')
    mockApi.getSecondaryFolders.mockReset().mockResolvedValue([])
    mockApi.pickRelocationFolder.mockReset()
    mockApi.relocateMissingSongs.mockReset()
    mockApi.getMissingSongs.mockReset().mockResolvedValue([])
  })

  it('刷新曲库清理前先把旧路径偏移迁移到新路径，避免被 App prune 清理', async () => {
    setLyricOffsetMs('/music/old.mp3', 1000)
    mockApi.pickRelocationFolder.mockResolvedValue('/new-folder')
    mockApi.relocateMissingSongs.mockResolvedValue({
      relocated: [{ old_path: '/music/old.mp3', new_path: '/music/new.mp3' }],
      skipped: [],
    })
    // 模拟 App.tsx 的曲库刷新 effect：刷新完成后立即按新曲库路径清理偏移
    const fetchSongsAfterScan = vi.fn(async () => {
      pruneLyricOffsetsForLibrary([{ path: '/music/new.mp3' }])
    })
    useLibraryStore.setState({
      fetchSongsAfterScan,
      fetchLikedPaths: vi.fn().mockResolvedValue(undefined),
      fetchHiddenPaths: vi.fn().mockResolvedValue(undefined),
      fetchPlayCounts: vi.fn().mockResolvedValue(undefined),
    })

    const { result } = renderHook(() => useSettingsGeneral())
    await waitFor(() => expect(mockApi.getPrimaryMusicFolder).toHaveBeenCalled())

    await act(async () => {
      await result.current.tabProps.handleRelocateMissingSongs()
    })

    expect(mockApi.pickRelocationFolder).toHaveBeenCalledTimes(1)
    expect(mockApi.relocateMissingSongs).toHaveBeenCalledWith('/new-folder')
    expect(fetchSongsAfterScan).toHaveBeenCalledTimes(1)
    expect(getLyricOffsetMs('/music/old.mp3')).toBe(0)
    expect(getLyricOffsetMs('/music/new.mp3')).toBe(1000)
  })

  it('没有重定位任何歌曲时不改动已有偏移', async () => {
    setLyricOffsetMs('/music/a.mp3', -500)
    mockApi.pickRelocationFolder.mockResolvedValue('/new-folder')
    mockApi.relocateMissingSongs.mockResolvedValue({ relocated: [], skipped: [] })
    const fetchSongsAfterScan = vi.fn().mockResolvedValue(undefined)
    useLibraryStore.setState({
      fetchSongsAfterScan,
      fetchLikedPaths: vi.fn().mockResolvedValue(undefined),
      fetchHiddenPaths: vi.fn().mockResolvedValue(undefined),
      fetchPlayCounts: vi.fn().mockResolvedValue(undefined),
    })

    const { result } = renderHook(() => useSettingsGeneral())
    await waitFor(() => expect(mockApi.getPrimaryMusicFolder).toHaveBeenCalled())

    await act(async () => {
      await result.current.tabProps.handleRelocateMissingSongs()
    })

    expect(getLyricOffsetMs('/music/a.mp3')).toBe(-500)
  })
})
