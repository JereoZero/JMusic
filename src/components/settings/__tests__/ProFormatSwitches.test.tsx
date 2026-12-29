import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '../../../test/utils'

const {
  mockToast,
  mockGetProFormatSwitches,
  mockSetProFormatSwitch,
  mockGetPrimaryMusicFolder,
  mockFetchSupportedFormats,
  mockRefreshAll,
  mockStop,
  playerState,
} = vi.hoisted(() => ({
  mockToast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
  mockGetProFormatSwitches: vi.fn(),
  mockSetProFormatSwitch: vi.fn(),
  mockGetPrimaryMusicFolder: vi.fn(),
  mockFetchSupportedFormats: vi.fn(),
  mockRefreshAll: vi.fn(),
  mockStop: vi.fn(),
  playerState: { currentSong: null as null | { path: string } },
}))

vi.mock('sonner', () => ({ toast: mockToast }))
vi.mock('../../../api/modules', () => ({
  getProFormatSwitches: mockGetProFormatSwitches,
  setProFormatSwitch: mockSetProFormatSwitch,
  getPrimaryMusicFolder: mockGetPrimaryMusicFolder,
}))
vi.mock('../../../stores/libraryStore', () => ({
  useLibraryStore: {
    getState: () => ({
      fetchSupportedFormats: mockFetchSupportedFormats,
      refreshAll: mockRefreshAll,
    }),
  },
}))
vi.mock('../../../stores/playerStore', () => ({
  usePlayerStore: {
    getState: () => ({
      currentSong: playerState.currentSong,
      stop: mockStop,
    }),
  },
}))

import ProFormatSwitches from '../ProFormatSwitches'
import { PRO_FORMAT_SWITCH_OPTIONS } from '../proFormatSwitchOptions'

function makeSwitches(overrides: Record<string, boolean> = {}) {
  const defaultOff = new Set(['mka', 'ac3', 'eac3', 'dts', 'dtshd'])
  return PRO_FORMAT_SWITCH_OPTIONS.map((option) => ({
    format: option.id,
    enabled: !defaultOff.has(option.id),
    ...(option.id in overrides ? { enabled: overrides[option.id] } : {}),
  }))
}

function mockLoadedSwitches(overrides: Record<string, boolean> = {}) {
  const switches = makeSwitches(overrides)
  mockGetProFormatSwitches.mockResolvedValue({ pro_formats: true, switches })
  mockSetProFormatSwitch.mockImplementation(async (formatId: string, enabled: boolean) => ({
    pro_formats: true,
    switches: switches.map((item) =>
      item.format === formatId ? { ...item, enabled } : { ...item }
    ),
  }))
}

describe('ProFormatSwitches', () => {
  beforeEach(() => {
    mockToast.success.mockReset()
    mockToast.error.mockReset()
    mockGetProFormatSwitches.mockReset()
    mockSetProFormatSwitch.mockReset()
    mockGetPrimaryMusicFolder.mockReset().mockResolvedValue('E:\\Music')
    mockFetchSupportedFormats.mockReset().mockResolvedValue(undefined)
    mockRefreshAll.mockReset().mockResolvedValue(undefined)
    mockStop.mockReset().mockResolvedValue(undefined)
    playerState.currentSong = null
    mockLoadedSwitches()
  })

  it('渲染 11 个固定顺序的开关，高级开关锁定且新增格式默认关闭并标注实验性', async () => {
    const { container } = render(
      <ProFormatSwitches advancedSwitch={false} primaryColor="#ff8800" />
    )
    await screen.findByText('WMA')
    const group = container.querySelector('[data-pro-format-switches]') as HTMLElement
    const rows = Array.from(group.querySelectorAll('[data-hidden-feature]')).map((row) =>
      row.getAttribute('data-hidden-feature')
    )
    expect(rows).toEqual([
      'pro-format-wma',
      'pro-format-ape',
      'pro-format-tak',
      'pro-format-mpc',
      'pro-format-wv',
      'pro-format-tta',
      'pro-format-mka',
      'pro-format-ac3',
      'pro-format-eac3',
      'pro-format-dts',
      'pro-format-dtshd',
    ])
    const switches = within(group).getAllByRole('switch')
    expect(switches).toHaveLength(11)
    switches.forEach((button) => expect(button).toBeDisabled())
    for (const id of ['mka', 'ac3', 'eac3', 'dts', 'dtshd']) {
      const row = group.querySelector(`[data-hidden-feature="pro-format-${id}"]`) as HTMLElement
      expect(within(row).getByRole('switch')).toHaveAttribute('aria-checked', 'false')
      expect(within(row).getByText('实验性')).toBeInTheDocument()
    }
    const mkaRow = group.querySelector('[data-hidden-feature="pro-format-mka"]') as HTMLElement
    expect(within(mkaRow).getByText(/seek 从头解码/)).toBeInTheDocument()
    expect(screen.getByText(/仅接管 \.wv 文件/)).toBeInTheDocument()
    expect(screen.getByText(/DTSHDHDR 头部/)).toBeInTheDocument()

    fireEvent.click(switches[6])
    expect(mockSetProFormatSwitch).not.toHaveBeenCalled()
  })

  it('开启 MKA 后刷新 supportedFormats 并自动重新扫描曲库', async () => {
    const { container } = render(<ProFormatSwitches advancedSwitch={true} primaryColor="#ff8800" />)
    await screen.findByText('MKA')
    const mkaRow = container.querySelector('[data-hidden-feature="pro-format-mka"]') as HTMLElement
    const mkaSwitch = within(mkaRow).getByRole('switch')
    expect(mkaSwitch).toHaveAttribute('aria-checked', 'false')

    fireEvent.click(mkaSwitch)

    await waitFor(() => expect(mockSetProFormatSwitch).toHaveBeenCalledWith('mka', true))
    await waitFor(() => expect(mockFetchSupportedFormats).toHaveBeenCalled())
    await waitFor(() => expect(mockRefreshAll).toHaveBeenCalled())
    expect(mockStop).not.toHaveBeenCalled()
    expect(mkaSwitch).toHaveAttribute('aria-checked', 'true')
  })

  it('关闭当前播放歌曲的格式时停止播放并重扫', async () => {
    mockLoadedSwitches({ mka: true })
    playerState.currentSong = { path: 'E:/Music/Long Name.MKA' }
    const { container } = render(<ProFormatSwitches advancedSwitch={true} primaryColor="#ff8800" />)
    await screen.findByText('MKA')
    const mkaRow = container.querySelector('[data-hidden-feature="pro-format-mka"]') as HTMLElement
    const mkaSwitch = within(mkaRow).getByRole('switch')
    expect(mkaSwitch).toHaveAttribute('aria-checked', 'true')

    fireEvent.click(mkaSwitch)

    await waitFor(() => expect(mockSetProFormatSwitch).toHaveBeenCalledWith('mka', false))
    await waitFor(() => expect(mockStop).toHaveBeenCalled())
    await waitFor(() => expect(mockFetchSupportedFormats).toHaveBeenCalled())
    await waitFor(() => expect(mockRefreshAll).toHaveBeenCalled())
    expect(mkaSwitch).toHaveAttribute('aria-checked', 'false')
  })

  it('关闭其他格式的开关不影响当前播放的 MKA 歌曲', async () => {
    mockLoadedSwitches({ mka: true })
    playerState.currentSong = { path: 'E:/Music/song.mka' }
    const { container } = render(<ProFormatSwitches advancedSwitch={true} primaryColor="#ff8800" />)
    await screen.findByText('WMA')
    const wmaRow = container.querySelector('[data-hidden-feature="pro-format-wma"]') as HTMLElement
    fireEvent.click(within(wmaRow).getByRole('switch'))

    await waitFor(() => expect(mockSetProFormatSwitch).toHaveBeenCalledWith('wma', false))
    await waitFor(() => expect(mockRefreshAll).toHaveBeenCalled())
    expect(mockStop).not.toHaveBeenCalled()
  })

  it('尚未设置音乐文件夹时只保存开关并提示，不触发重扫', async () => {
    mockGetPrimaryMusicFolder.mockResolvedValue('   ')
    const { container } = render(<ProFormatSwitches advancedSwitch={true} primaryColor="#ff8800" />)
    await screen.findByText('MKA')
    const mkaRow = container.querySelector('[data-hidden-feature="pro-format-mka"]') as HTMLElement
    fireEvent.click(within(mkaRow).getByRole('switch'))

    await waitFor(() => expect(mockSetProFormatSwitch).toHaveBeenCalledWith('mka', true))
    await waitFor(() => expect(mockFetchSupportedFormats).toHaveBeenCalled())
    await waitFor(() =>
      expect(mockToast.success).toHaveBeenCalledWith(
        '已开启 MKA',
        expect.objectContaining({
          description: expect.stringContaining('未自动重新扫描曲库'),
        })
      )
    )
    expect(mockRefreshAll).not.toHaveBeenCalled()
  })

  it('保存失败时回滚开关并提示错误，不刷新与重扫', async () => {
    mockSetProFormatSwitch.mockRejectedValue(new Error('保存失败'))
    const { container } = render(<ProFormatSwitches advancedSwitch={true} primaryColor="#ff8800" />)
    await screen.findByText('MKA')
    const mkaRow = container.querySelector('[data-hidden-feature="pro-format-mka"]') as HTMLElement
    const mkaSwitch = within(mkaRow).getByRole('switch')

    fireEvent.click(mkaSwitch)
    await waitFor(() =>
      expect(mockToast.error).toHaveBeenCalledWith(expect.stringContaining('保存失败'))
    )
    await waitFor(() => expect(mkaSwitch).toHaveAttribute('aria-checked', 'false'))
    expect(mockFetchSupportedFormats).not.toHaveBeenCalled()
    expect(mockRefreshAll).not.toHaveBeenCalled()
  })

  it('后端报告非 Pro 构建时不展示开关组', async () => {
    mockGetProFormatSwitches.mockResolvedValue({ pro_formats: false, switches: [] })
    const { container } = render(<ProFormatSwitches advancedSwitch={true} primaryColor="#ff8800" />)
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })

  it('开启 AC-3 裸流开关后刷新 supportedFormats 并自动重新扫描', async () => {
    const { container } = render(<ProFormatSwitches advancedSwitch={true} primaryColor="#ff8800" />)
    await screen.findByText('AC-3（.ac3）')
    const ac3Row = container.querySelector('[data-hidden-feature="pro-format-ac3"]') as HTMLElement
    const ac3Switch = within(ac3Row).getByRole('switch')
    expect(ac3Switch).toHaveAttribute('aria-checked', 'false')

    fireEvent.click(ac3Switch)

    await waitFor(() => expect(mockSetProFormatSwitch).toHaveBeenCalledWith('ac3', true))
    await waitFor(() => expect(mockFetchSupportedFormats).toHaveBeenCalled())
    await waitFor(() => expect(mockRefreshAll).toHaveBeenCalled())
    expect(mockStop).not.toHaveBeenCalled()
    expect(ac3Switch).toHaveAttribute('aria-checked', 'true')
  })

  it('关闭当前播放的 .dtshd 歌曲会停止播放并重扫', async () => {
    mockLoadedSwitches({ dtshd: true })
    playerState.currentSong = { path: 'E:/Music/Movie Audio.DTSHD' }
    const { container } = render(<ProFormatSwitches advancedSwitch={true} primaryColor="#ff8800" />)
    await screen.findByText('DTS-HD（.dtshd）')
    const dtshdRow = container.querySelector(
      '[data-hidden-feature="pro-format-dtshd"]'
    ) as HTMLElement
    fireEvent.click(within(dtshdRow).getByRole('switch'))

    await waitFor(() => expect(mockSetProFormatSwitch).toHaveBeenCalledWith('dtshd', false))
    await waitFor(() => expect(mockStop).toHaveBeenCalled())
    await waitFor(() => expect(mockRefreshAll).toHaveBeenCalled())
  })
})
