import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '../../../test/utils'
import { useUiStore } from '../../../stores/uiStore'
import { IS_PRO_EDITION } from '../../../config/edition'

const { mockGetProFormatSwitches, mockSetProFormatSwitch, mockGetPrimaryMusicFolder } = vi.hoisted(
  () => ({
    mockGetProFormatSwitches: vi.fn(),
    mockSetProFormatSwitch: vi.fn(),
    mockGetPrimaryMusicFolder: vi.fn(),
  })
)

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))
vi.mock('../../../api/modules', () => ({
  getProFormatSwitches: mockGetProFormatSwitches,
  setProFormatSwitch: mockSetProFormatSwitch,
  getPrimaryMusicFolder: mockGetPrimaryMusicFolder,
}))
vi.mock('../../../stores/libraryStore', () => ({
  useLibraryStore: {
    getState: () => ({
      fetchSupportedFormats: vi.fn(),
      refreshAll: vi.fn(),
    }),
  },
}))
vi.mock('../../../stores/playerStore', () => ({
  usePlayerStore: { getState: () => ({ currentSong: null, stop: vi.fn() }) },
}))
vi.mock('../index', () => ({
  SettingCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SettingRow: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

import SettingsDebugTab from '../SettingsDebugTab'

const baseProps = {
  loading: false,
  primaryColor: '#ff8800',
  coverCacheStats: null,
  coverCacheStatsError: false,
  onCopyLogs: vi.fn(),
  onClearAllData: vi.fn(),
  onClearPlayHistory: vi.fn(),
}

describe('SettingsDebugTab Pro 扩展格式入口', () => {
  beforeEach(() => {
    useUiStore.setState({ developerMode: true, advancedSwitch: true })
    mockGetProFormatSwitches.mockResolvedValue({
      pro_formats: true,
      switches: [
        { format: 'wma', enabled: true },
        { format: 'ape', enabled: true },
        { format: 'tak', enabled: true },
        { format: 'mpc', enabled: true },
        { format: 'wv', enabled: true },
        { format: 'tta', enabled: true },
        { format: 'mka', enabled: false },
        { format: 'ac3', enabled: false },
        { format: 'eac3', enabled: false },
        { format: 'dts', enabled: false },
        { format: 'dtshd', enabled: false },
      ],
    })
    mockGetPrimaryMusicFolder.mockResolvedValue('')
  })

  afterEach(() => {
    useUiStore.setState({ developerMode: false, advancedSwitch: true })
  })

  it('Pro 版在开发者选项内紧邻隐藏功能开关下方渲染，关闭开发者模式时隐藏', async () => {
    const { container, unmount } = render(<SettingsDebugTab {...baseProps} />)
    const options = container.querySelector('[data-developer-options]')
    expect(options).not.toBeNull()
    if (IS_PRO_EDITION) {
      await waitFor(() =>
        expect(container.querySelector('[data-pro-format-switches]')).not.toBeNull()
      )
      const hiddenSwitches = options!.querySelector('[data-hidden-feature-switches]')!
      const proSwitches = options!.querySelector('[data-pro-format-switches]')!
      expect(options!.children).toContain(proSwitches)
      expect(
        hiddenSwitches.compareDocumentPosition(proSwitches) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy()
      expect(screen.getByText('Pro 扩展格式')).toBeInTheDocument()
    } else {
      expect(container.querySelector('[data-pro-format-switches]')).toBeNull()
    }
    unmount()

    useUiStore.setState({ developerMode: false })
    const locked = render(<SettingsDebugTab {...baseProps} />)
    expect(locked.container.querySelector('[data-developer-options]')).toBeNull()
    expect(locked.container.querySelector('[data-pro-format-switches]')).toBeNull()
    expect(screen.queryByText('Pro 扩展格式')).toBeNull()
  })
})
