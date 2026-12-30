import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import { Activity } from 'react'
import { render, screen, fireEvent, waitFor, cleanup, configure, within } from '../../test/utils'
import SettingsView from '../SettingsView'
import { IS_PRO_EDITION } from '../../config/edition'
import { APP_CONFIG } from '../../config'
import { useThemeStore } from '../../stores/themeStore'
import { THEMES, DEFAULT_CUSTOM_COLOR } from '../../config/themes'
import { useBackgroundStore, DEFAULT_HIDDEN_FEATURES } from '../../stores/backgroundStore'
import { useOperationLogStore } from '../../stores/operationLogStore'
import { useUiStore } from '../../stores/uiStore'
import {
  resetSettingsViewCache,
  getSettingsViewCache,
  updateSettingsViewCache,
} from '../settingsViewCache'
import StandardHiddenFeatureSwitches from '../../components/settings/StandardHiddenFeatureSwitches'
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
}))

import { toast } from 'sonner'

const mockUpdateState = vi.hoisted(() => ({
  updateInfo: null as {
    hasUpdate: boolean
    latestVersion: string
    currentVersion: string
    releaseUrl?: string
    releaseNotes?: string
  } | null,
}))

const { mockApi, mockAgentApi } = vi.hoisted(() => ({
  mockAgentApi: {
    getAgentControlStatus: vi.fn().mockResolvedValue({ enabled: true, protocol_version: 1 }),
    getAgentCliInfo: vi.fn().mockResolvedValue({
      path: '/Applications/JlocalMusic.app/Contents/MacOS/jlocal-cli',
      in_path: true,
      path_entry: '/Users/jz/.local/bin/jlocal-cli',
    }),
    setAgentControlEnabled: vi.fn().mockResolvedValue(undefined),
  },
  mockApi: {
    getPrimaryMusicFolder: vi.fn(),
    getSecondaryFolders: vi.fn(),
    getDiagnosticsReport: vi.fn(),
    getCoverCacheStats: vi.fn(),
    selectFolder: vi.fn(),
    selectFolders: vi.fn(),
    addSecondaryFolder: vi.fn(),
    importDroppedPaths: vi.fn(),
    removeSecondaryFolder: vi.fn(),
    scanFolder: vi.fn(),
    setSetting: vi.fn(),
    clearPlayHistory: vi.fn(),
    getPlayCounts: vi.fn().mockResolvedValue({}),
    clearLikedSongs: vi.fn(),
    clearHiddenSongs: vi.fn(),
    // 新增：播放选项 / 系统集成 / 曲库维护
    getPlaybackSettings: vi.fn().mockResolvedValue({
      gapless: true,
      replay_gain_mode: 'off',
      output_device: null,
    }),
    setPlaybackOptions: vi.fn().mockResolvedValue(undefined),
    listOutputDevices: vi.fn().mockResolvedValue([]),
    setOutputDevice: vi.fn().mockResolvedValue(undefined),
    getSystemSettings: vi.fn().mockResolvedValue({ close_to_tray: false, autostart: false }),
    setCloseToTray: vi.fn().mockResolvedValue(undefined),
    setAutostart: vi.fn().mockResolvedValue(true),
    getFolderWatchEnabled: vi.fn().mockResolvedValue(false),
    setFolderWatchEnabled: vi.fn().mockResolvedValue(undefined),
    exportLibraryBackup: vi.fn().mockResolvedValue(null),
    importLibraryBackup: vi.fn().mockResolvedValue(null),
    pickLibraryBackupFile: vi.fn().mockResolvedValue(null),
    restoreLibraryBackupFromFile: vi.fn(),
    getDataProtectionStatus: vi.fn().mockResolvedValue({
      backup_dir: '/music/main/.jlocal/backups',
      auto_backup_enabled: true,
      keep_count: 8,
      backups: [
        {
          file_name: 'music-auto-v0.15.1-20261221-120000.db',
          path: '/music/main/.jlocal/backups/music-auto-v0.15.1-20261221-120000.db',
          created_at: '2026-12-21 12:00:00',
          size_bytes: 4096,
          is_auto: true,
        },
      ],
      last_run_app_version: '0.15.1',
      current_app_version: '0.15.1',
    }),
    backupDatabaseNow: vi.fn().mockResolvedValue({
      file_name: 'music-manual-v0.15.1-20261221-120500.db',
      path: '/music/main/.jlocal/backups/music-manual-v0.15.1-20261221-120500.db',
      created_at: '2026-12-21 12:05:00',
      size_bytes: 4096,
      is_auto: false,
    }),
    openDataBackupFolder: vi.fn().mockResolvedValue('/music/main/.jlocal/backups'),
    cancelScan: vi.fn().mockResolvedValue(undefined),
    getPlayLastPlayed: vi.fn().mockResolvedValue({}),
    fetchSongs: vi.fn(),
    getMissingSongs: vi.fn().mockResolvedValue([]),
    pickRelocationFolder: vi.fn().mockResolvedValue(null),
    relocateMissingSongs: vi.fn(),
    getAgentControlStatus: vi.fn().mockResolvedValue({ enabled: true, protocol_version: 1 }),
    getAgentCliInfo: vi.fn().mockResolvedValue({
      path: '/Applications/JlocalMusic.app/Contents/MacOS/jlocal-cli',
      in_path: true,
      path_entry: '/Users/jz/.local/bin/jlocal-cli',
    }),
    setAgentControlEnabled: vi.fn().mockResolvedValue(undefined),
  },
}))

vi.mock('../../api/modules', () => mockApi)
vi.mock('../../api/modules/agent', () => mockAgentApi)

vi.mock('../../hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../hooks')>()
  return {
    ...actual,
    useUpdateCheck: () => ({
      updateInfo: mockUpdateState.updateInfo,
      isChecking: false,
      error: null,
      checkUpdate: vi.fn(),
      clearUpdateInfo: vi.fn(),
    }),
    useScanProgress: () => ({ progressText: '', percent: 0, reset: vi.fn() }),
  }
})

const LOAD_TOLERANT_WAIT_MS = 3000

// 标签切换使用 AnimatePresence mode="wait"（约 160ms 退出动画）；并发验收高负载下
// 默认 1s 的异步等待会偶发超时。本文件统一放宽到 3s，并在结束后恢复默认值。
configure({ asyncUtilTimeout: LOAD_TOLERANT_WAIT_MS })
afterAll(() => configure({ asyncUtilTimeout: 1000 }))

async function goInterfaceTab() {
  fireEvent.click(screen.getByRole('button', { name: '界面' }))
  await screen.findByRole('group', { name: '界面主题设置' }, { timeout: LOAD_TOLERANT_WAIT_MS })
}

async function goPlaybackTab() {
  fireEvent.click(screen.getByRole('button', { name: '播放' }))
  await screen.findByRole('heading', { name: '播放设置' }, { timeout: LOAD_TOLERANT_WAIT_MS })
}

describe('SettingsView · 音乐文件夹与主题色', () => {
  beforeEach(() => {
    cleanup()
    resetSettingsViewCache()
    mockUpdateState.updateInfo = null
    mockApi.getPrimaryMusicFolder.mockResolvedValue('/music/main')
    mockApi.getSecondaryFolders.mockResolvedValue([
      { name: 'link-a', target: '/music/extra-a' },
      { name: 'link-b', target: '/music/extra-b' },
    ])
    mockApi.getDiagnosticsReport.mockResolvedValue('=== JlocalMusic 诊断信息 ===\n测试诊断内容')
    mockApi.getCoverCacheStats.mockResolvedValue({ fileCount: 12, totalBytes: 3 * 1024 * 1024 })
    mockApi.getPlaybackSettings.mockResolvedValue({
      gapless: true,
      replay_gain_mode: 'off',
      output_device: null,
    })
    mockApi.listOutputDevices.mockResolvedValue([])
    mockApi.getSystemSettings.mockResolvedValue({ close_to_tray: false, autostart: false })
    mockApi.getFolderWatchEnabled.mockResolvedValue(false)
    mockAgentApi.getAgentControlStatus.mockResolvedValue({ enabled: true, protocol_version: 1 })
    mockAgentApi.getAgentCliInfo.mockResolvedValue({
      path: '/Applications/JlocalMusic.app/Contents/MacOS/jlocal-cli',
      in_path: true,
      path_entry: '/Users/jz/.local/bin/jlocal-cli',
    })
    mockAgentApi.setAgentControlEnabled.mockResolvedValue(undefined)
    mockApi.setPlaybackOptions.mockResolvedValue(undefined)
    mockApi.setCloseToTray.mockResolvedValue(undefined)
    mockApi.setAutostart.mockResolvedValue(true)
    mockApi.setFolderWatchEnabled.mockResolvedValue(undefined)
    mockApi.exportLibraryBackup.mockResolvedValue(null)
    mockApi.pickLibraryBackupFile.mockResolvedValue(null)
    mockApi.getDataProtectionStatus.mockResolvedValue({
      backup_dir: '/music/main/.jlocal/backups',
      auto_backup_enabled: true,
      keep_count: 8,
      backups: [
        {
          file_name: 'music-auto-v0.15.1-20261221-120000.db',
          path: '/music/main/.jlocal/backups/music-auto-v0.15.1-20261221-120000.db',
          created_at: '2026-12-21 12:00:00',
          size_bytes: 4096,
          is_auto: true,
        },
      ],
      last_run_app_version: '0.15.1',
      current_app_version: '0.15.1',
    })
    mockApi.backupDatabaseNow.mockResolvedValue({
      file_name: 'music-manual-v0.15.1-20261221-120500.db',
      path: '/music/main/.jlocal/backups/music-manual-v0.15.1-20261221-120500.db',
      created_at: '2026-12-21 12:05:00',
      size_bytes: 4096,
      is_auto: false,
    })
    mockApi.openDataBackupFolder.mockResolvedValue('/music/main/.jlocal/backups')
    mockApi.cancelScan.mockResolvedValue(undefined)
    mockApi.getMissingSongs.mockResolvedValue([])
    useThemeStore.setState({
      currentThemeId: 'adaptive',
      customColor: DEFAULT_CUSTOM_COLOR,
      adaptiveColor: null,
    })
    useBackgroundStore.setState({
      mode: 'gradient-1',
      glass: false,
      logoFollowTheme: true,
      hiddenFeatures: { ...DEFAULT_HIDDEN_FEATURES },
    })
    useUiStore.setState({ developerMode: false, advancedSwitch: true })
    useOperationLogStore.setState({ logs: [] })
  })

  it('副文件夹与主文件夹合并在同一个「音乐与曲库」卡片里', async () => {
    render(<SettingsView />)

    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    // 只有一张「音乐与曲库」卡片，没有独立的「副文件夹」卡片标题
    expect(screen.getAllByRole('heading', { name: '音乐与曲库' })).toHaveLength(1)
    expect(screen.queryByRole('heading', { name: '副文件夹' })).not.toBeInTheDocument()

    // 副文件夹条目直接列在主文件夹下面，行内不再放说明文字
    expect(screen.getByText('/music/extra-a')).toBeInTheDocument()
    expect(screen.getByText('/music/extra-b')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '删除副文件夹 /music/extra-a' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '删除副文件夹 /music/extra-b' })).toBeInTheDocument()
    expect(screen.queryByText('副文件夹 1')).toBeNull()
    expect(screen.queryByText('副文件夹 2')).toBeNull()

    // 添加入口也搬到了这张卡片
    expect(screen.getByRole('button', { name: /添加副文件夹/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /更改主文件夹/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /重新扫描/ })).toBeInTheDocument()
  })

  it('添加副文件夹支持多选批量导入，并只走导入链路刷新列表与曲库', async () => {
    mockApi.selectFolders.mockResolvedValue(['/music/new-a', '/music/new-b'])
    mockApi.importDroppedPaths.mockResolvedValue({
      added_secondary_folders: ['/music/new-a', '/music/new-b'],
      ignored_paths: [],
      summary: {
        normal: 2,
        encrypted: 0,
        skipped: 0,
        metadata_errors: 0,
        saved: 2,
        save_failed: 0,
        covers: 0,
        lyrics: 0,
        artist_avatars_changed: false,
        changed_cover_paths: [],
      },
    })
    mockApi.getSecondaryFolders
      .mockResolvedValueOnce([
        { name: 'link-a', target: '/music/extra-a' },
        { name: 'link-b', target: '/music/extra-b' },
      ])
      .mockResolvedValueOnce([
        { name: 'link-a', target: '/music/extra-a' },
        { name: 'link-b', target: '/music/extra-b' },
        { name: 'new-a', target: '/music/new-a' },
        { name: 'new-b', target: '/music/new-b' },
      ])

    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /添加副文件夹/ }))

    await waitFor(() =>
      expect(mockApi.importDroppedPaths).toHaveBeenCalledWith(['/music/new-a', '/music/new-b'])
    )
    expect(mockApi.selectFolders).toHaveBeenCalledTimes(1)
    expect(mockApi.scanFolder).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByText('/music/new-a')).toBeInTheDocument())
    expect(screen.getByText('/music/new-b')).toBeInTheDocument()
  })

  it('主题色：随专辑排首位，三个预设 + 自定义一行、无文字标签', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    await goInterfaceTab()

    const adaptive = screen.getByRole('button', { name: '随专辑变色' })
    expect(adaptive).toHaveAttribute('aria-pressed', 'true')
    const accentCard = adaptive.closest('[data-testid="appearance-card"]')!
    const colorLabels = ['随专辑变色', '蓝色', '橙色', '青绿', '自定义主题色', '自由选色主题色']
    const rowButtons = Array.from(accentCard.querySelectorAll('button')).filter((btn) =>
      colorLabels.includes(btn.getAttribute('aria-label') ?? '')
    )
    expect(rowButtons.map((btn) => btn.getAttribute('aria-label'))).toEqual(colorLabels)
    expect(rowButtons[0]).toBe(adaptive)

    for (const id of ['blue', 'orange', 'neonGreen'] as const) {
      const btn = screen.getByRole('button', { name: THEMES[id].name })
      expect(btn).toBeInTheDocument()
      // 按钮里不渲染文字标签
      expect(btn.textContent).toBe('')
    }

    // 自定义入口是一个按钮（点击后在按钮旁弹出内置色板，不再调用会跑到左下角的系统取色器）
    const customBtn = screen.getByRole('button', { name: '自定义主题色' })
    expect(customBtn).toHaveAttribute('aria-haspopup', 'dialog')
    expect(customBtn).toHaveAttribute('aria-expanded', 'false')
    const freeBtn = screen.getByRole('button', { name: '自由选色主题色' })
    expect(rowButtons[rowButtons.length - 2]).toBe(customBtn)
    expect(rowButtons[rowButtons.length - 1]).toBe(freeBtn)
    expect(freeBtn).toHaveAttribute('aria-haspopup', 'dialog')
    expect(freeBtn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText('选择自定义主题色')).toBeNull()
  })

  it('已移除主题色亮度调节卡片', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    await goInterfaceTab()

    expect(screen.queryByRole('group', { name: '主题色亮度' })).toBeNull()
    expect(screen.queryByText('主题色亮度')).toBeNull()
    expect(screen.queryByRole('button', { name: '主题色亮度 1 档' })).toBeNull()
  })

  it('点击预设主题切换主色', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    await goInterfaceTab()

    fireEvent.click(screen.getByRole('button', { name: '青绿' }))
    expect(useThemeStore.getState().currentThemeId).toBe('neonGreen')
  })

  it('随专辑：排在第一位，点击切到 adaptive', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    await goInterfaceTab()

    const adaptive = screen.getByRole('button', { name: '随专辑变色' })
    expect(adaptive).toBeInTheDocument()
    // 同样不渲染文字标签
    expect(adaptive.textContent).toBe('')

    fireEvent.click(screen.getByRole('button', { name: '蓝色' }))
    expect(useThemeStore.getState().currentThemeId).toBe('blue')
    fireEvent.click(adaptive)
    expect(useThemeStore.getState().currentThemeId).toBe('adaptive')
  })

  it('随专辑色块显示当前封面色，没有封面时显示默认蓝色', async () => {
    const { unmount } = render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    await goInterfaceTab()

    // 没有封面 → 回退默认蓝色
    expect(screen.getByRole('button', { name: '随专辑变色' })).toHaveStyle({
      backgroundColor: THEMES.blue.primary,
    })
    unmount()

    useThemeStore.setState({ adaptiveColor: '#ff3d81' })
    render(<SettingsView />)
    // 重新进入设置页会恢复上次停留的「界面」标签（S1-09），无需再等通用页
    await screen.findByRole('group', { name: '界面主题设置' })

    expect(screen.getByRole('button', { name: '随专辑变色' })).toHaveStyle({
      backgroundColor: '#ff3d81',
    })
  })

  it('主题色色块 hover 时有文字简介', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    await goInterfaceTab()

    const hints = screen.getAllByRole('tooltip').map((el) => el.textContent)
    expect(hints).toContain('蓝色 · 默认配色，清爽耐看')
    expect(hints).toContain('珊瑚橙 · 更柔和的热烈感，白字清晰')
    expect(hints).toContain('青绿 · 清爽通透，白字可读')
    expect(hints).toContain('自定义 · 点一下在按钮旁弹出配色盘，颜色随你选')
    expect(hints).toContain('随专辑 · 主色跟着当前歌曲封面的主色变，没封面时回退蓝色')
  })

  it('可推进更新只在设置内「关于与帮助」导航项显示红点，不在侧栏设置键显示', async () => {
    mockUpdateState.updateInfo = {
      hasUpdate: true,
      latestVersion: '9.9.9',
      currentVersion: '1.2.1',
      releaseUrl: 'https://github.com/JereoZero/JMusic/releases',
      releaseNotes: '',
    }
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    const aboutTab = screen.getByRole('button', { name: '关于与帮助' })
    expect(aboutTab.querySelector('[data-update-badge]')).not.toBeNull()
    expect(
      screen.getByRole('button', { name: '通用' }).querySelector('[data-update-badge]')
    ).toBeNull()
    expect(
      screen.getByRole('button', { name: '界面' }).querySelector('[data-update-badge]')
    ).toBeNull()
    expect(
      screen.getByRole('button', { name: '播放' }).querySelector('[data-update-badge]')
    ).toBeNull()
    expect(document.querySelector('[data-update-badge]')?.closest('button')).toBe(aboutTab)
    fireEvent.click(aboutTab)
    expect(await screen.findByRole('button', { name: '复制给 AI 更新' })).toBeInTheDocument()
  })

  it('S1 目录布局：上方通用/界面/播放，底部关于与帮助/调试自下而上排列；Agent 临时停用且标准版隐藏调试入口', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    const nav = screen.getByRole('navigation', { name: '设置导航' })
    expect(nav).toBeInTheDocument()
    const tabs = within(nav).getAllByRole('button')
    expect(tabs.map((tab) => tab.textContent)).toEqual(
      IS_PRO_EDITION
        ? ['通用', '界面', '播放', '调试', '关于与帮助']
        : ['通用', '界面', '播放', '关于与帮助']
    )
    // 左侧二级菜单按钮统一撑满同一列宽（由最长的「关于与帮助」决定），点击切换后长度不变
    expect(tabs.every((tab) => tab.classList.contains('w-full'))).toBe(true)
    // 底部入口按 DOM 顺序是调试在上、关于与帮助在下，即从下往上点：关于与帮助 → 调试
    const bottomNav = nav.querySelector('[data-settings-nav-group="bottom"]') as HTMLElement
    expect(
      within(bottomNav)
        .getAllByRole('button')
        .map((tab) => tab.textContent)
    ).toEqual(IS_PRO_EDITION ? ['调试', '关于与帮助'] : ['关于与帮助'])
    expect(screen.queryByRole('button', { name: '介绍' })).toBeNull()
    expect(screen.queryByRole('button', { name: '关闭设置' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Agent' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Agent 控制（调试中）' })).toBeNull()
    expect(screen.getByRole('button', { name: '通用' })).toHaveAttribute('aria-current', 'page')

    // 左下角版本信息迁到通用页顶部右侧，侧栏不再显示
    const versionLabel = `JlocalMusic${IS_PRO_EDITION ? ' Pro' : ''} v${APP_CONFIG.version}`
    const versionText = screen.getByText(versionLabel)
    expect(versionText.closest('aside')).toBeNull()
    expect(versionText.closest('[data-settings-nav-group]')).toBeNull()

    if (IS_PRO_EDITION) {
      expect(screen.getByRole('button', { name: '调试' })).toBeInTheDocument()
    } else {
      expect(screen.queryByRole('button', { name: '调试' })).toBeNull()
    }

    // 原「视听」拆成「界面」和「播放」两页：视觉设置与听歌设置互不混放
    fireEvent.click(screen.getByRole('button', { name: '界面' }))
    await screen.findByRole('heading', { name: '背景主题' })
    expect(screen.getByRole('heading', { name: '主题色与界面缩放' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '播放设置' })).toBeNull()
    expect(screen.queryByText('AutoMix 自动混音')).toBeNull()
    expect(screen.queryByText(versionLabel)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '播放' }))
    await screen.findByRole('heading', { name: '播放设置' })
    expect(screen.queryByRole('heading', { name: '背景主题' })).toBeNull()
    if (IS_PRO_EDITION) {
      const automixTitle = screen.getByText('AutoMix 自动混音')
      expect(automixTitle).toBeInTheDocument()
      // AutoMix 置顶：排在播放设置卡前面
      const playbackHeading = screen.getByRole('heading', { name: '播放设置' })
      expect(
        automixTitle.compareDocumentPosition(playbackHeading) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy()
    }

    // 关于与帮助页：常用提示词在关于前；软件更新、数据保护、版本历史并入帮助页；最后是使用指南
    fireEvent.click(screen.getByRole('button', { name: '关于与帮助' }))
    await screen.findByTestId('repository-section')
    expect(screen.getByRole('button', { name: '复制给 AI 更新' })).toBeInTheDocument()
    expect(screen.getByTestId('software-update-card')).toBeInTheDocument()
    expect(screen.getByTestId('data-protection-card')).toBeInTheDocument()
    const versionHistoryHead = screen.getByRole('heading', { name: '版本历史' })
    const softwareUpdateCard = screen.getByTestId('software-update-card')
    expect(
      softwareUpdateCard.compareDocumentPosition(versionHistoryHead) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    const guide = screen.getByTestId('settings-guide')
    const guideQueries = within(guide)
    expect(guideQueries.getByRole('tab', { name: '基础使用' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(guideQueries.getByRole('tab', { name: '特色功能' })).toBeInTheDocument()
    expect(guideQueries.getByText('把歌放进来')).toBeInTheDocument()
    expect(guideQueries.getByText('mini 模式')).toBeInTheDocument()
    expect(guideQueries.getByText(/240–800/)).toBeInTheDocument()
    expect(guideQueries.getByText('播放队列')).toBeInTheDocument()
    expect(guideQueries.queryByText('主题色随专辑变')).toBeNull()

    fireEvent.click(guideQueries.getByRole('tab', { name: '特色功能' }))
    expect(guideQueries.getByRole('tab', { name: '特色功能' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(guideQueries.getByText('主题色随专辑变')).toBeInTheDocument()
    expect(guideQueries.getByText('数据存在音乐文件夹里')).toBeInTheDocument()
    expect(guideQueries.getByText(/\.jlocal\/music\.db/)).toBeInTheDocument()
    expect(guideQueries.queryByText('AI 控制')).toBeNull()
    expect(guideQueries.queryByText(/代码层白名单/)).toBeNull()
    if (!IS_PRO_EDITION) {
      expect(guideQueries.queryByText(/Mac 液态玻璃/)).toBeNull()
    }
    expect(guideQueries.queryByText('整窗可拖')).toBeNull()
    expect(guideQueries.queryByText('封面按用途分三档清晰度')).toBeNull()

    // 初次使用提示词已从通用页迁到关于与帮助，并排在介绍（关于）卡前面
    const promptCard = document.querySelector('[data-library-management-card]') as HTMLElement
    expect(promptCard).not.toBeNull()
    expect(within(promptCard).getByText('初次使用')).toBeInTheDocument()
    expect(promptCard.textContent).toContain('修复曲库')
    expect(promptCard.textContent).toContain('了解软件功能')
    const aboutCard = screen.getByTestId('about-card')
    expect(
      promptCard.compareDocumentPosition(aboutCard) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it('AutoMix 卡片位于「播放」页，通用页不再出现且标准版不渲染', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    expect(screen.queryByText('AutoMix 自动混音')).toBeNull()

    await goPlaybackTab()
    if (IS_PRO_EDITION) {
      expect(screen.getByText('AutoMix 自动混音')).toBeInTheDocument()
      const familyGroup = screen.getByRole('group', { name: 'AutoMix 过渡家族' })
      expect(within(familyGroup).getByRole('button', { name: '关闭' })).toBeInTheDocument()
      expect(within(familyGroup).getByRole('button', { name: '淡出/叠合' })).toBeInTheDocument()
      expect(within(familyGroup).getByRole('button', { name: '拍点/乐句' })).toBeInTheDocument()
      expect(within(familyGroup).getByRole('button', { name: '低通扫频' })).toBeInTheDocument()
      expect(within(familyGroup).getByRole('button', { name: '直切/扫切' })).toBeInTheDocument()
    } else {
      expect(screen.queryByText('AutoMix 自动混音')).toBeNull()
      expect(screen.queryByRole('button', { name: '淡出/叠合' })).toBeNull()
      expect(screen.queryByRole('button', { name: '直切/扫切' })).toBeNull()
    }

    fireEvent.click(screen.getByRole('button', { name: '通用' }))
    await waitFor(() => expect(screen.queryByText('AutoMix 自动混音')).toBeNull())
  })

  it('Agent / CLI 临时停用：Pro 不显示 Agent 页签、不请求 Agent 状态且旧缓存回退通用页', async () => {
    if (!IS_PRO_EDITION) return
    resetSettingsViewCache()
    mockAgentApi.getAgentControlStatus.mockClear()
    mockAgentApi.getAgentCliInfo.mockClear()
    const first = render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Agent' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Agent 控制（调试中）' })).toBeNull()
    expect(mockAgentApi.getAgentControlStatus).not.toHaveBeenCalled()
    expect(mockAgentApi.getAgentCliInfo).not.toHaveBeenCalled()
    first.unmount()

    updateSettingsViewCache({ activeTab: 'agent' })
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    expect(getSettingsViewCache().activeTab).toBe('general')
  })

  it('旧缓存停留在已合并的软件更新页时回退到关于与帮助', async () => {
    updateSettingsViewCache({ activeTab: 'updates' })
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByTestId('repository-section')).toBeInTheDocument())
    expect(getSettingsViewCache().activeTab).toBe('about')
    expect(screen.getByRole('button', { name: '关于与帮助' })).toHaveAttribute(
      'aria-current',
      'page'
    )
  })

  it('初次使用提示词已迁到「关于与帮助」，通用页不再保留歌曲管理卡片，仍可复制修复与功能提示词', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    // 通用页不再展示歌曲管理 / 初次使用
    expect(screen.queryByText('歌曲管理')).toBeNull()
    expect(document.querySelector('[data-library-management-card]')).toBeNull()
    expect(screen.getByRole('heading', { name: '常规' })).toBeInTheDocument()

    // 进入关于与帮助页
    fireEvent.click(screen.getByRole('button', { name: '关于与帮助' }))
    await screen.findByTestId('repository-section')
    expect(screen.getByText('初次使用')).toBeInTheDocument()
    const card = document.querySelector('[data-library-management-card]') as HTMLElement
    expect(card).not.toBeNull()
    expect(card.textContent).toContain('修复曲库')
    expect(card.textContent).toContain('了解软件功能')
    // 栏位始终存在，不依赖是否首次启动
    expect(card.querySelector('[data-library-prompt-tab]')?.textContent).toBe('初次使用')
    // 两个提示词横向并排，修复曲库的复制按钮为主操作
    expect(card.querySelector('[data-library-prompt-grid]')).toHaveClass('grid-cols-2')
    expect(screen.getByRole('button', { name: '复制修复曲库提示词' })).toHaveClass('font-semibold')
    expect(screen.getByRole('button', { name: '复制修复曲库提示词' })).toHaveTextContent(
      '复制给 AI 修复'
    )
    expect(screen.getByRole('button', { name: '复制了解软件功能提示词' })).toHaveClass(
      'font-medium'
    )
    expect(screen.getByRole('button', { name: '复制了解软件功能提示词' })).toHaveTextContent(
      '复制给 AI 了解功能'
    )

    fireEvent.click(screen.getByRole('button', { name: '复制修复曲库提示词' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const repairPrompt = writeText.mock.calls[0][0] as string
    expect(repairPrompt).toContain('请帮我修复 JlocalMusic')
    expect(repairPrompt).toContain('先只读检查')
    expect(repairPrompt).toContain('等我明确同意后再执行')
    expect(repairPrompt).toContain('缺少歌词')
    expect(repairPrompt).toContain('缺少专辑封面')
    expect(repairPrompt).toContain('FixBox / JfixMusic')
    expect(repairPrompt).toContain('95%–98%')
    expect(repairPrompt).toContain('主音乐文件夹：/music/main')
    expect(repairPrompt).toContain('link-a → /music/extra-a')
    expect(repairPrompt).toContain('link-b → /music/extra-b')
    expect(repairPrompt).toContain('/music/main/JlocalData')
    expect(repairPrompt).toContain('JlocalData/{lyrics,album_covers,artist_avatars}')
    expect(repairPrompt).toContain('JlocalData/lyrics/<相对目录>/<音频名主干>.lrc')
    expect(repairPrompt).toContain('JlocalData/album_covers/<相对目录>/<音频名主干>.jpg')
    expect(repairPrompt).toContain('JlocalData/artist_avatars/<md5(归一化歌手名)>.jpg')
    expect(repairPrompt).toContain('offset.json')
    expect(repairPrompt).toContain('.cover-sync-state.json')
    expect(repairPrompt).toContain('缺少歌手头像')
    expect(repairPrompt).toContain('不要手动改 .jlocal/music.db')
    expect(repairPrompt).not.toContain('明确的修复直接执行')
    expect(repairPrompt).not.toContain('自动联网匹配')
    expect(repairPrompt).not.toContain('同目录的 cover.jpg')

    fireEvent.click(screen.getByRole('button', { name: '复制了解软件功能提示词' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2))
    const featuresPrompt = writeText.mock.calls[1][0] as string
    expect(featuresPrompt).toContain('JlocalMusic')
    expect(featuresPrompt).not.toContain('1.8.0.8')
    expect(featuresPrompt).not.toContain('当前 1.8 的')
    expect(featuresPrompt).toContain('支持的功能')
    expect(featuresPrompt).toContain('明确不支持或有限制的功能')
    expect(featuresPrompt).toContain('没有在线音乐流媒体曲库')
    expect(featuresPrompt).toContain('统一的播放队列')
    expect(featuresPrompt).not.toContain('设置 → Agent')
    expect(featuresPrompt).not.toContain('AI 控制（Agent）')
    if (IS_PRO_EDITION) {
      expect(featuresPrompt).toContain('Mac 液态玻璃')
    } else {
      expect(featuresPrompt).not.toContain('Mac 液态玻璃')
    }
    expect(featuresPrompt).toContain('240–800')
    expect(featuresPrompt).toContain('NCM 支持内置解密')
    expect(featuresPrompt).toContain('专辑、歌手详情页的封面、信息头与左侧列表支持右键菜单')
    expect(featuresPrompt).toContain(
      '封面、信息头与左侧列表支持右键基础操作（不含前移 / 后移一位）'
    )
    expect(featuresPrompt).toContain('.jlocal/music.db')
    expect(featuresPrompt).toContain('JlocalData/{lyrics,album_covers,artist_avatars}')
    expect(featuresPrompt).toContain('FixBox / JfixMusic')
    expect(featuresPrompt).toContain('普通版与 Pro 版')
    expect(featuresPrompt).toContain('冷启动默认直接进入 Mini')
    expect(featuresPrompt).not.toContain('不同界面各自独立的播放队列')
  })

  it('播放设置：无缝播放常开不提供开关，ReplayGain 收在高级里并调用后端保存', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(mockApi.getPlaybackSettings).toHaveBeenCalled())
    await goPlaybackTab()

    expect(screen.queryByRole('switch', { name: '无缝播放' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '按曲目' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '高级' }))
    fireEvent.click(screen.getByRole('button', { name: '按曲目' }))
    await waitFor(() => expect(mockApi.setPlaybackOptions).toHaveBeenCalledWith(true, 'track'))
  })

  it('系统集成与曲库维护按钮调用对应命令', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(mockApi.getSystemSettings).toHaveBeenCalled())

    fireEvent.click(screen.getByRole('switch', { name: '关闭到托盘' }))
    await waitFor(() => expect(mockApi.setCloseToTray).toHaveBeenCalledWith(true))

    fireEvent.click(screen.getByRole('switch', { name: '开机自启' }))
    await waitFor(() => expect(mockApi.setAutostart).toHaveBeenCalledWith(true))

    // S1 内容重组后备份恢复/缺失重定位/清空历史收进「高级维护」折叠
    fireEvent.click(screen.getByRole('button', { name: /高级维护/ }))
    expect(screen.getByTestId('settings-advanced-maintenance')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /导出备份/ }))
    await waitFor(() => expect(mockApi.exportLibraryBackup).toHaveBeenCalled())

    fireEvent.click(screen.getByRole('button', { name: '检查' }))
    await waitFor(() => expect(mockApi.getMissingSongs).toHaveBeenCalled())
  })

  it('界面缩放使用与主题色同尺寸的紧凑圆形按钮', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    await goInterfaceTab()

    const scaleButtons = screen.getAllByRole('button', { name: /^界面缩放 / })
    expect(scaleButtons).toHaveLength(9)
    for (const btn of scaleButtons) {
      expect(btn).toHaveClass('w-10', 'h-10', 'rounded-full')
    }
    expect(screen.getByRole('button', { name: '界面缩放 最小' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '界面缩放 最大' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '界面缩放 标准' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })

  it('数据管理收在通用页最下方的高级维护折叠，音乐与曲库里不再有自动监听与维护项', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    expect(screen.queryByRole('heading', { name: '数据管理' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '曲库维护' })).not.toBeInTheDocument()
    const libraryCard = screen.getByTestId('settings-library-card')
    const commonCard = screen.getByTestId('settings-general-common-card')
    const maintenanceCard = screen.getByTestId('settings-advanced-maintenance-card')
    expect(libraryCard).not.toHaveTextContent('高级维护')
    expect(libraryCard).not.toHaveTextContent('自动监听音乐文件夹')
    // 高级维护独立成卡片，排在常规卡片之后（通用页最下方）
    expect(
      commonCard.compareDocumentPosition(maintenanceCard) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    const advancedToggle = screen.getByRole('button', { name: /高级维护/ })
    expect(advancedToggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('settings-advanced-maintenance')).toBeNull()
    expect(screen.queryByRole('switch', { name: '自动监听音乐文件夹' })).toBeNull()

    fireEvent.click(advancedToggle)
    expect(advancedToggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('settings-advanced-maintenance')).toBeInTheDocument()
    // 自动监听移入高级维护，作为第一项
    expect(screen.getByRole('switch', { name: '自动监听音乐文件夹' })).toBeInTheDocument()
    expect(screen.getByText('每 30 分钟检查一次变化')).toBeInTheDocument()
    expect(screen.getByText('清空所有播放记录')).toBeInTheDocument()
    expect(screen.getByText('恢复所有隐藏的歌曲')).toBeInTheDocument()
  })

  it('恢复备份先展示预览，可手动重选主文件夹与副文件夹', async () => {
    mockApi.pickLibraryBackupFile.mockResolvedValue({
      file_path: '/backup/jlocal.json',
      app_version: '0.11.1',
      exported_at: '2026-12-20T00:00:00Z',
      music_folder: 'E:\\Music',
      secondary_folders: [{ name: 'extra', target: 'D:\\Extra' }],
      total_songs: 100,
      playlist_count: 3,
      liked_count: 12,
      current_primary_music_folder: '/music/main',
      current_secondary_folders: [{ name: 'extra', target: '/music/extra-a' }],
    })
    mockApi.selectFolder.mockResolvedValue('/music/new-main')
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /高级维护/ }))
    fireEvent.click(screen.getByRole('button', { name: /恢复备份/ }))
    await waitFor(() => expect(screen.getByTestId('backup-restore-panel')).toBeInTheDocument())
    expect(screen.getByText('恢复备份 v0.11.1')).toBeInTheDocument()
    expect(
      screen.getByText('100 首歌曲 · 歌单 3 个 · 喜欢 12 首', { exact: false })
    ).toBeInTheDocument()
    // 当前库里有同名副文件夹时自动预填
    expect(screen.getAllByText('/music/extra-a').length).toBeGreaterThanOrEqual(2)

    fireEvent.click(screen.getByRole('button', { name: /手动选择/ }))
    await waitFor(() => expect(screen.getByText('/music/new-main')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: '开始恢复' })).not.toBeDisabled()
  })

  it('点自定义立刻切到 custom，色板浮层贴在按钮旁，选色或输入十六进制都会写入自定义色', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    await goInterfaceTab()

    const customBtn = screen.getByRole('button', { name: '自定义主题色' })
    // 模拟按钮位于设置页中部：取色浮层应出现在按钮正下方并水平居中，而不是窗口左下角
    customBtn.getBoundingClientRect = () =>
      ({
        x: 220,
        y: 300,
        left: 220,
        top: 300,
        right: 256,
        bottom: 336,
        width: 36,
        height: 36,
        toJSON: () => ({}),
      }) as DOMRect
    fireEvent.click(customBtn)
    expect(useThemeStore.getState().currentThemeId).toBe('custom')
    expect(customBtn).toHaveAttribute('aria-expanded', 'true')

    const dialog = screen.getByRole('dialog', { name: '自定义主题色取色' })
    // 264 宽面板以按钮中心 238 居中 → left = 106，top = 按钮底部 336 + 10
    expect(dialog.style.left).toBe('106px')
    expect(dialog.style.top).toBe('346px')

    // 备选色块
    fireEvent.click(screen.getByRole('button', { name: '玫红 #EC4899' }))
    expect(useThemeStore.getState().customColor).toBe('#ec4899')
    expect(useThemeStore.getState().currentThemeId).toBe('custom')

    // 任意十六进制颜色
    const hexInput = screen.getByLabelText('自定义主题色十六进制值') as HTMLInputElement
    fireEvent.change(hexInput, { target: { value: '#ff0055' } })
    fireEvent.click(screen.getByRole('button', { name: '应用' }))
    expect(useThemeStore.getState().customColor).toBe('#ff0055')
    expect(useThemeStore.getState().currentThemeId).toBe('custom')

    // 非法值禁用应用
    fireEvent.change(hexInput, { target: { value: '#zzzzzz' } })
    expect(screen.getByRole('button', { name: '应用' })).toBeDisabled()

    // Esc 关闭浮层
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: '自定义主题色取色' })).toHaveAttribute(
      'data-state',
      'closing'
    )
    expect(customBtn).toHaveAttribute('aria-expanded', 'false')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '自定义主题色取色' })).toBeNull()
    })

    // 再打开后点击外部也会关闭
    fireEvent.click(customBtn)
    expect(screen.getByRole('dialog', { name: '自定义主题色取色' })).toBeInTheDocument()
    fireEvent.pointerDown(document.body)
    expect(screen.getByRole('dialog', { name: '自定义主题色取色' })).toHaveAttribute(
      'data-state',
      'closing'
    )
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '自定义主题色取色' })).toBeNull()
    })
  })

  it('第 6 个选项自由选色：拖动色盘或色相实时应用并自动显示色号', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    await goInterfaceTab()

    const freeBtn = screen.getByRole('button', { name: '自由选色主题色' })
    fireEvent.click(freeBtn)
    expect(useThemeStore.getState().currentThemeId).toBe('custom')
    expect(freeBtn).toHaveAttribute('aria-expanded', 'true')

    const dialog = screen.getByRole('dialog', { name: '自由选色主题色取色' })
    expect(dialog).toBeInTheDocument()
    const hexInput = screen.getByLabelText('自由选色色号') as HTMLInputElement
    const initialHex = useThemeStore.getState().customColor.toUpperCase()
    expect(hexInput.value).toBe(initialHex)

    // 调整色相：实时写入主题色并刷新色号显示
    const hue = screen.getByLabelText('自由选色色相') as HTMLInputElement
    fireEvent.change(hue, { target: { value: '120' } })
    const afterHue = useThemeStore.getState().customColor
    expect(hexInput.value).toBe(afterHue.toUpperCase())

    // 在色盘右上角按下（饱和度 100% / 明度 100%）→ 与 120° 色相得到 #00FF00
    const area = screen.getByLabelText('自由选色饱和度与明度')
    // jsdom 没有 PointerEvent，用继承 MouseEvent 的临时实现保留 clientX / clientY
    const prevPointerEvent = window.PointerEvent
    window.PointerEvent = class extends MouseEvent {} as unknown as typeof PointerEvent
    try {
      fireEvent.pointerDown(area, { clientX: 224, clientY: 0, pointerId: 1 })
      // 拖动期间只做预览，松手才提交到 store
      expect(hexInput.value).toBe('#00FF00')
      expect(useThemeStore.getState().customColor).not.toBe('#00ff00')
      fireEvent.pointerUp(area, { clientX: 224, clientY: 0, pointerId: 1 })
    } finally {
      window.PointerEvent = prevPointerEvent
    }
    expect(hexInput.value).toBe('#00FF00')
    expect(useThemeStore.getState().customColor).toBe('#00ff00')
    expect(useThemeStore.getState().currentThemeId).toBe('custom')

    // Esc 关闭浮层
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: '自由选色主题色取色' })).toHaveAttribute(
      'data-state',
      'closing'
    )
    expect(freeBtn).toHaveAttribute('aria-expanded', 'false')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '自由选色主题色取色' })).toBeNull()
    })
  })

  it('日志与诊断卡片只保留复制日志按钮，不再展示日志列表与筛选控件', async () => {
    if (!IS_PRO_EDITION) return
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '调试' }))
    const logsHeading = await screen.findByRole('heading', { name: '日志与诊断' })
    expect(logsHeading).toBeInTheDocument()
    const logsCard = screen.getByTestId('logs-card')
    const buttons = Array.from(logsCard.querySelectorAll('button'))
    expect(buttons.map((btn) => btn.textContent?.trim())).toEqual(['复制日志'])
    for (const cls of [
      'inline-flex',
      'items-center',
      'gap-2',
      'whitespace-nowrap',
      'shrink-0',
      'h-8',
    ]) {
      expect(buttons[0]).toHaveClass(cls)
    }
    expect(screen.queryByTestId('unified-log-timeline')).toBeNull()
    expect(screen.queryByTestId('persistent-log-panel')).toBeNull()
    expect(screen.queryByRole('searchbox', { name: '搜索日志' })).toBeNull()
    expect(screen.queryByRole('button', { name: '导出诊断' })).toBeNull()
    expect(screen.queryByRole('button', { name: '历史日志' })).toBeNull()
    expect(screen.queryByRole('button', { name: '刷新' })).toBeNull()
    expect(screen.queryByRole('button', { name: '清空' })).toBeNull()
    expect(mockApi.getDiagnosticsReport).not.toHaveBeenCalled()
  })

  it('调试页展示封面原图缓存占用（文件数与空间）', async () => {
    if (!IS_PRO_EDITION) return
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '调试' }))
    expect(await screen.findByRole('heading', { name: '封面原图缓存' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('3.00 MB')).toBeInTheDocument())
    expect(screen.getByText('12 个文件')).toBeInTheDocument()
    expect(mockApi.getCoverCacheStats).toHaveBeenCalled()
  })

  it('关于与帮助页展示数据保护状态，可立即备份并打开备份目录', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: '关于与帮助' }))
    await waitFor(() => expect(screen.getByTestId('data-protection-card')).toBeInTheDocument())

    expect(screen.getByText(/升级前自动备份已开启/)).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByText(/music-auto-v0\.15\.1-20261221-120000\.db/)).toBeInTheDocument()
    )

    fireEvent.click(screen.getByRole('button', { name: /立即备份/ }))
    await waitFor(() => expect(mockApi.backupDatabaseNow).toHaveBeenCalled())

    fireEvent.click(screen.getByRole('button', { name: /打开备份目录/ }))
    await waitFor(() => expect(mockApi.openDataBackupFolder).toHaveBeenCalled())
  })

  it('通用页提供中文 / English 切换按钮，点击后切换并记住语言', async () => {
    localStorage.removeItem('jlocal-language')
    const { useLanguageStore } = await import('../../stores/languageStore')
    useLanguageStore.setState({ language: 'zh' })
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    const zhBtn = screen.getByRole('button', { name: '中文' })
    const enBtn = screen.getByRole('button', { name: 'English' })
    expect(zhBtn).toHaveAttribute('aria-pressed', 'true')
    expect(enBtn).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(enBtn)
    expect(useLanguageStore.getState().language).toBe('en')
    expect(enBtn).toHaveAttribute('aria-pressed', 'true')
    expect(localStorage.getItem('jlocal-language')).toBe('en')

    fireEvent.click(zhBtn)
    expect(useLanguageStore.getState().language).toBe('zh')
    expect(localStorage.getItem('jlocal-language')).toBe('zh')
  })

  it('关于与帮助页提供快捷键入口，通用页不再显示，点击后打开快捷键帮助', async () => {
    const onShowShortcuts = vi.fn()
    render(<SettingsView onShowShortcuts={onShowShortcuts} />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: '查看快捷键' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '关于与帮助' }))
    const btn = await screen.findByRole('button', { name: '查看快捷键' })
    fireEvent.click(btn)
    expect(onShowShortcuts).toHaveBeenCalledTimes(1)
  })

  it('界面页主题卡片按版本区分：标准版 4 个基础主题，Pro 版额外含 Mac 液态玻璃与独立液态玻璃开关', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    await goInterfaceTab()

    expect(screen.getByRole('heading', { name: '背景主题' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '背景设置' })).toBeNull()
    const group = screen.getByRole('group', { name: '界面主题设置' })
    const themeButtons = group.querySelectorAll('button[aria-label^="主题："]')
    expect(themeButtons).toHaveLength(IS_PRO_EDITION ? 5 : 4)
    // 分组小标题（平面 / 渐变 / 模糊）已去掉，但每个卡片内的选项名称仍保留
    expect(screen.queryByText('渐变')).toBeNull()
    expect(screen.queryByText('模糊')).toBeNull()
    expect(screen.getByRole('button', { name: '主题：渐变 · 渐变 1' })).toHaveTextContent(
      '渐变 1（Beta）'
    )
    if (IS_PRO_EDITION) {
      const macGlassTheme = screen.getByRole('button', { name: '主题：液态玻璃 · Mac 液态玻璃' })
      expect(macGlassTheme).toHaveTextContent('Mac 液态玻璃（Pre-Alpha）')
      expect(macGlassTheme).not.toHaveAttribute('aria-pressed', 'true')
    } else {
      expect(screen.queryByRole('button', { name: '主题：液态玻璃 · Mac 液态玻璃' })).toBeNull()
      expect(screen.queryByRole('switch', { name: '液态玻璃质感' })).toBeNull()
    }
    expect(screen.queryByRole('button', { name: '主题：平面 · 平面 1' })).toBeNull()
    expect(screen.queryByRole('button', { name: '主题：平面 · 平面 2' })).toBeNull()
    expect(screen.getByRole('button', { name: '主题：渐变 · 渐变 1' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: '主题：模糊 · 模糊 1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '主题：渐变 · 渐变 2' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '主题：模糊 · 模糊 2' })).toBeInTheDocument()

    // 渐变 / 模糊卡片与液态玻璃开关不再展示说明介绍文字
    expect(screen.queryByText('左上近黑，右下极淡专辑色')).toBeNull()
    expect(screen.queryByText('左上暗，右下透出专辑色')).toBeNull()
    expect(screen.queryByText('重模糊封面，暗调偏深')).toBeNull()
    expect(screen.queryByText('深模糊封面，暗调柔和')).toBeNull()
    expect(screen.queryByText(/开启后按钮、侧栏、底栏与设置卡片使用半透明玻璃高光/)).toBeNull()

    const gradient2 = screen.getByRole('button', { name: '主题：渐变 · 渐变 2' })
    fireEvent.click(gradient2)
    expect(useBackgroundStore.getState().mode).toBe('gradient-2')
    await waitFor(() => expect(gradient2).toHaveAttribute('aria-pressed', 'true'))

    const blur1 = screen.getByRole('button', { name: '主题：模糊 · 模糊 1' })
    fireEvent.click(blur1)
    expect(useBackgroundStore.getState().mode).toBe('blur-2')
    await waitFor(() => expect(blur1).toHaveAttribute('aria-pressed', 'true'))

    if (IS_PRO_EDITION) {
      const macGlassTheme = screen.getByRole('button', {
        name: '主题：液态玻璃 · Mac 液态玻璃',
      })
      fireEvent.click(macGlassTheme)
      expect(useBackgroundStore.getState().mode).toBe('liquid-glass')
      await waitFor(() => expect(macGlassTheme).toHaveAttribute('aria-pressed', 'true'))

      // 液态玻璃质感开关只控制控件光感，与整屏「Mac 液态玻璃」主题互不影响
      const glassSwitch = screen.getByRole('switch', { name: '液态玻璃质感' })
      expect(glassSwitch).toHaveAttribute('aria-checked', 'false')
      fireEvent.click(glassSwitch)
      expect(useBackgroundStore.getState().glass).toBe(true)
      await waitFor(() => expect(glassSwitch).toHaveAttribute('aria-checked', 'true'))
      expect(useBackgroundStore.getState().mode).toBe('liquid-glass')
    }

    // Logo 跟随主题变色已从主题设置卡片移到主题色卡片
    const logoSwitch = screen.getByRole('switch', { name: 'Logo 跟随主题变色' })
    expect(group.contains(logoSwitch)).toBe(false)
    expect(logoSwitch).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(logoSwitch)
    expect(useBackgroundStore.getState().logoFollowTheme).toBe(false)
    await waitFor(() => expect(logoSwitch).toHaveAttribute('aria-checked', 'false'))

    const tip = screen.getAllByRole('tooltip').find((el) => el.textContent?.includes('开发者推荐'))
    expect(tip).toBeTruthy()
    expect(tip!).toHaveTextContent('开发者推荐')
    expect(tip!.className).toContain('opacity-0')
    fireEvent.mouseOver(blur1)
    await waitFor(() => expect(tip!.className).toContain('opacity-100'))
  })

  it('标准版隐藏 Agent / 调试页入口，旧缓存停留在隐藏标签时回退通用页', async () => {
    if (IS_PRO_EDITION) return
    updateSettingsViewCache({ activeTab: 'agent' })
    const first = render(<SettingsView />)
    // 旧缓存停在 Agent 标签时，标准版回退到通用页，而不是渲染空页
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    expect(screen.queryByRole('heading', { name: 'Agent 控制（调试中）' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Agent' })).toBeNull()
    expect(screen.queryByRole('button', { name: '调试' })).toBeNull()
    expect(screen.queryByRole('button', { name: '介绍' })).toBeNull()
    expect(getSettingsViewCache().activeTab).toBe('general')
    first.unmount()

    updateSettingsViewCache({ activeTab: 'debug' })
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    expect(screen.queryByRole('heading', { name: '日志与诊断' })).toBeNull()
    expect(screen.queryByRole('button', { name: '调试' })).toBeNull()
    expect(getSettingsViewCache().activeTab).toBe('general')
    expect(mockApi.getDiagnosticsReport).not.toHaveBeenCalled()
  })

  it('标准版保留旧状态过渡开关，可在无调试页入口时关闭已隐藏的液态玻璃状态', async () => {
    if (IS_PRO_EDITION) return
    useBackgroundStore.setState({ mode: 'liquid-glass', glass: true })
    const view = render(<StandardHiddenFeatureSwitches advancedSwitch primaryColor="#3b82f6" />)
    expect(screen.queryByRole('switch', { name: 'Agent 控制' })).toBeNull()

    const glassThemeSwitch = screen.getByRole('switch', { name: 'Mac 液态玻璃主题' })
    expect(glassThemeSwitch).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(glassThemeSwitch)
    expect(useBackgroundStore.getState().mode).toBe('gradient-1')
    await waitFor(() => expect(glassThemeSwitch).toHaveAttribute('aria-checked', 'false'))

    const glassControlSwitch = screen.getByRole('switch', { name: '液态玻璃质感' })
    expect(glassControlSwitch).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(glassControlSwitch)
    expect(useBackgroundStore.getState().glass).toBe(false)
    await waitFor(() => expect(glassControlSwitch).toHaveAttribute('aria-checked', 'false'))

    // 高级开关锁定时，过渡开关与已有隐藏开关一样只读
    view.rerender(<StandardHiddenFeatureSwitches advancedSwitch={false} primaryColor="#3b82f6" />)
    expect(screen.getByRole('switch', { name: 'Mac 液态玻璃主题' })).toBeDisabled()
    expect(screen.getByRole('switch', { name: '液态玻璃质感' })).toBeDisabled()
  })

  it('开发者模式只作为显示门，高级开关锁定子开关且不改状态与生效', async () => {
    if (!IS_PRO_EDITION) return
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '调试' }))
    const devSwitch = await screen.findByRole('switch', { name: '开发者模式' })
    expect(devSwitch).toHaveAttribute('aria-checked', 'false')
    expect(useUiStore.getState().developerMode).toBe(false)
    expect(useUiStore.getState().advancedSwitch).toBe(true)
    expect(screen.queryByRole('switch', { name: '高级开关' })).toBeNull()
    expect(screen.queryByRole('switch', { name: '平面 1 主题' })).toBeNull()

    fireEvent.click(devSwitch)
    await waitFor(() => {
      expect(screen.getByRole('switch', { name: '开发者模式' })).toHaveAttribute(
        'aria-checked',
        'true'
      )
      expect(useUiStore.getState().developerMode).toBe(true)
    })
    const advancedSwitch = screen.getByRole('switch', { name: '高级开关' })
    expect(advancedSwitch).toHaveAttribute('aria-checked', 'true')
    const plane1Switch = screen.getByRole('switch', { name: '平面 1 主题' })
    const plane2Switch = screen.getByRole('switch', { name: '平面 2 主题' })
    expect(plane1Switch).toHaveAttribute('aria-checked', 'false')
    expect(plane2Switch).toHaveAttribute('aria-checked', 'false')
    expect(plane1Switch).not.toBeDisabled()

    // 打开两个隐藏功能子开关：界面页在默认主题外追加平面 1 / 2（标准版 4+2，Pro 版 5+2）
    fireEvent.click(plane1Switch)
    fireEvent.click(plane2Switch)
    await goInterfaceTab()
    let group = screen.getByRole('group', { name: '界面主题设置' })
    expect(group.querySelectorAll('button[aria-label^="主题："]')).toHaveLength(
      IS_PRO_EDITION ? 7 : 6
    )
    const plane2 = screen.getByRole('button', { name: '主题：平面 · 平面 2' })
    fireEvent.click(plane2)
    expect(useBackgroundStore.getState().mode).toBe('plane-2')

    // 关闭开发者模式：只隐藏开关，子开关状态与平面 2 主题效果保持不变，不自动回退
    fireEvent.click(screen.getByRole('button', { name: '调试' }))
    fireEvent.click(await screen.findByRole('switch', { name: '开发者模式' }))
    await waitFor(() => {
      expect(useUiStore.getState().developerMode).toBe(false)
      expect(screen.queryByRole('switch', { name: '平面 1 主题' })).toBeNull()
    })
    expect(useUiStore.getState().advancedSwitch).toBe(true)
    expect(useBackgroundStore.getState().mode).toBe('plane-2')
    expect(useBackgroundStore.getState().hiddenFeatures['plane-1']).toBe(true)
    expect(useBackgroundStore.getState().hiddenFeatures['plane-2']).toBe(true)
    await goInterfaceTab()
    group = screen.getByRole('group', { name: '界面主题设置' })
    expect(group.querySelectorAll('button[aria-label^="主题："]')).toHaveLength(
      IS_PRO_EDITION ? 7 : 6
    )
    expect(screen.getByRole('button', { name: '主题：平面 · 平面 2' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )

    // 重新打开开发者模式：高级开关默认开启；关闭后只锁定子开关，不改子开关状态与主题效果
    fireEvent.click(screen.getByRole('button', { name: '调试' }))
    fireEvent.click(await screen.findByRole('switch', { name: '开发者模式' }))
    const advancedAgain = await screen.findByRole('switch', { name: '高级开关' })
    expect(advancedAgain).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(advancedAgain)
    expect(useUiStore.getState().advancedSwitch).toBe(false)
    expect(advancedAgain).toHaveAttribute('aria-checked', 'false')
    const lockedPlane1 = screen.getByRole('switch', { name: '平面 1 主题' })
    const lockedPlane2 = screen.getByRole('switch', { name: '平面 2 主题' })
    expect(lockedPlane1).toBeDisabled()
    expect(lockedPlane2).toBeDisabled()
    fireEvent.click(lockedPlane2)
    expect(useBackgroundStore.getState().hiddenFeatures['plane-2']).toBe(true)
    expect(useBackgroundStore.getState().mode).toBe('plane-2')

    // 关闭开发者模式再打开：被隐藏过的开关状态与高级开关锁定态都保持不变
    fireEvent.click(screen.getByRole('switch', { name: '开发者模式' }))
    await waitFor(() => expect(useUiStore.getState().developerMode).toBe(false))
    expect(useUiStore.getState().advancedSwitch).toBe(false)
    fireEvent.click(await screen.findByRole('switch', { name: '开发者模式' }))
    await waitFor(() => expect(useUiStore.getState().developerMode).toBe(true))
    expect(screen.getByRole('switch', { name: '高级开关' })).toHaveAttribute(
      'aria-checked',
      'false'
    )
    expect(screen.getByRole('switch', { name: '平面 2 主题' })).toBeDisabled()

    // 重新解锁高级开关后可正常调节；关闭当前平面 2 子开关：主题立即隐藏并回退渐变 1
    fireEvent.click(screen.getByRole('switch', { name: '高级开关' }))
    const unlockedPlane2 = screen.getByRole('switch', { name: '平面 2 主题' })
    expect(unlockedPlane2).not.toBeDisabled()
    fireEvent.click(unlockedPlane2)
    expect(useBackgroundStore.getState().hiddenFeatures['plane-2']).toBe(false)
    expect(useBackgroundStore.getState().mode).toBe('gradient-1')
    await goInterfaceTab()
    expect(screen.queryByRole('button', { name: '主题：平面 · 平面 2' })).toBeNull()
    expect(screen.getByRole('button', { name: '主题：平面 · 平面 1' })).toBeInTheDocument()
    expect(
      screen
        .getByRole('group', { name: '界面主题设置' })
        .querySelectorAll('button[aria-label^="主题："]')
    ).toHaveLength(IS_PRO_EDITION ? 6 : 5)
  }, 15_000)

  it('macOS 原生 Mini 开关双端可见：非 macOS 默认开启但禁用并标注 Windows 端不可用', async () => {
    if (!IS_PRO_EDITION) return
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '调试' }))
    fireEvent.click(await screen.findByRole('switch', { name: '开发者模式' }))
    const nativeMiniSwitch = await screen.findByRole('switch', {
      name: 'macOS 原生 Mini 播放器（SwiftUI）',
    })
    // 测试环境不是 macOS：开关可见、保持默认开启，但禁用并带平台不可用标记
    expect(nativeMiniSwitch).toHaveAttribute('aria-checked', 'true')
    expect(nativeMiniSwitch).toBeDisabled()
    expect(screen.getByText('Windows 端不可用')).toBeInTheDocument()
    expect(useBackgroundStore.getState().hiddenFeatures['native-mini']).toBe(true)

    fireEvent.click(nativeMiniSwitch)
    expect(useBackgroundStore.getState().hiddenFeatures['native-mini']).toBe(true)

    // 解锁高级开关也不能让非 macOS 端点击它
    const advanced = screen.getByRole('switch', { name: '高级开关' })
    fireEvent.click(advanced)
    fireEvent.click(advanced)
    expect(screen.getByRole('switch', { name: 'macOS 原生 Mini 播放器（SwiftUI）' })).toBeDisabled()
  }, 15_000)

  it('调试页只在首次进入拉取封面缓存统计，切走再返回复用 TTL 缓存', async () => {
    if (!IS_PRO_EDITION) return
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '调试' }))
    expect(await screen.findByRole('heading', { name: '日志与诊断' })).toBeInTheDocument()
    await waitFor(() => expect(mockApi.getCoverCacheStats).toHaveBeenCalledTimes(1))
    expect(mockApi.getDiagnosticsReport).not.toHaveBeenCalled()

    await goInterfaceTab()
    fireEvent.click(screen.getByRole('button', { name: '调试' }))
    expect(await screen.findByText('3.00 MB')).toBeInTheDocument()
    expect(mockApi.getCoverCacheStats).toHaveBeenCalledTimes(1)
    expect(mockApi.getDiagnosticsReport).not.toHaveBeenCalled()
  }, 15_000)

  it('离开设置页再返回时恢复上次调试标签与封面缓存，不重新请求', async () => {
    if (!IS_PRO_EDITION) return
    const first = render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '调试' }))
    expect(await screen.findByRole('heading', { name: '日志与诊断' })).toBeInTheDocument()
    await waitFor(() => expect(mockApi.getCoverCacheStats).toHaveBeenCalledTimes(1))
    first.unmount()

    render(<SettingsView />)
    expect(await screen.findByRole('heading', { name: '日志与诊断' })).toBeInTheDocument()
    expect(screen.getByText('3.00 MB')).toBeInTheDocument()
    expect(mockApi.getCoverCacheStats).toHaveBeenCalledTimes(1)
    expect(mockApi.getDiagnosticsReport).not.toHaveBeenCalled()
  }, 15_000)

  it('点击复制日志会把完整诊断文本写入剪贴板，并附带前端操作日志', async () => {
    if (!IS_PRO_EDITION) return
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    const diagnostics = '=== JlocalMusic 诊断信息 ===\n=== 当前会话内存日志 ===\n系统日志示例'
    mockApi.getDiagnosticsReport.mockResolvedValueOnce(diagnostics)
    useOperationLogStore.setState({
      logs: [
        {
          id: 'op-copy-1',
          createdAt: '2026-12-26T04:01:00.000Z',
          level: 'info',
          action: '播放歌曲',
          detail: '起风了',
        },
      ],
    })
    vi.mocked(toast.success).mockClear()
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '调试' }))
    expect(await screen.findByRole('heading', { name: '日志与诊断' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '复制日志' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText).toHaveBeenCalledWith(diagnostics)
    expect(mockApi.getDiagnosticsReport).toHaveBeenCalledTimes(1)
    const operationLogs = mockApi.getDiagnosticsReport.mock.calls[0][0] as string[]
    expect(operationLogs).toHaveLength(1)
    expect(operationLogs[0]).toContain('[操作] [INFO] [播放歌曲] 起风了')
    expect(operationLogs[0]).toMatch(/\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}\]/)
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('日志已复制到剪贴板'))
  }, 15_000)

  it('复制日志失败时提示失败且不写剪贴板', async () => {
    if (!IS_PRO_EDITION) return
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    mockApi.getDiagnosticsReport.mockRejectedValueOnce(new Error('后端读取失败'))
    vi.mocked(toast.error).mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '调试' }))
    const copyBtn = await screen.findByRole('button', { name: '复制日志' })
    fireEvent.click(copyBtn)

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('复制失败：后端读取失败'))
    expect(writeText).not.toHaveBeenCalled()
  }, 15_000)
  it('设置整页进入时聚焦标题并标注 region 语义（S1-05）', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    const heading = screen.getByRole('heading', { name: '设置' })
    expect(heading).toHaveFocus()
    const region = screen.getByRole('region', { name: '设置' })
    expect(region).toBeInTheDocument()
    expect(region).not.toHaveAttribute('aria-modal')
  })

  it('Activity 隐藏再恢复设置页时标题重新获得焦点', async () => {
    function SettingsHost({ visible }: { visible: boolean }) {
      return (
        <Activity mode={visible ? 'visible' : 'hidden'}>
          <SettingsView />
        </Activity>
      )
    }

    const { rerender } = render(<SettingsHost visible />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    expect(screen.getByRole('heading', { name: '设置' })).toHaveFocus()

    rerender(<SettingsHost visible={false} />)
    rerender(<SettingsHost visible />)

    expect(screen.getByRole('heading', { name: '设置' })).toHaveFocus()
  })

  it('调试页封面缓存超过 TTL 后重新进入会重新拉取，不触发诊断日志复制', async () => {
    if (!IS_PRO_EDITION) return
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '调试' }))
    expect(await screen.findByRole('heading', { name: '日志与诊断' })).toBeInTheDocument()
    await waitFor(() => expect(mockApi.getCoverCacheStats).toHaveBeenCalledTimes(1))

    updateSettingsViewCache({ coverCacheStatsCachedAt: 0 })
    await goInterfaceTab()
    fireEvent.click(screen.getByRole('button', { name: '调试' }))

    await waitFor(() => expect(mockApi.getCoverCacheStats).toHaveBeenCalledTimes(2))
    expect(mockApi.getDiagnosticsReport).not.toHaveBeenCalled()
  }, 15_000)
})
