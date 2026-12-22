import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '../../test/utils'
import SettingsView from '../SettingsView'
import { useThemeStore } from '../../stores/themeStore'
import { THEMES, DEFAULT_CUSTOM_COLOR } from '../../config/themes'
import { useBackgroundStore } from '../../stores/backgroundStore'

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    getPrimaryMusicFolder: vi.fn(),
    getSecondaryFolders: vi.fn(),
    getLogs: vi.fn(),
    getLogFilePath: vi.fn(),
    selectFolder: vi.fn(),
    addSecondaryFolder: vi.fn(),
    removeSecondaryFolder: vi.fn(),
    scanFolder: vi.fn(),
    setSetting: vi.fn(),
    clearPlayHistory: vi.fn(),
    getPlayCounts: vi.fn().mockResolvedValue({}),
    clearLikedSongs: vi.fn(),
    clearHiddenSongs: vi.fn(),
    clearLogs: vi.fn(),
    getLogsAsText: vi.fn(),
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

vi.mock('../../hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../hooks')>()
  return {
    ...actual,
    useUpdateCheck: () => ({
      updateInfo: null,
      isChecking: false,
      error: null,
      checkUpdate: vi.fn(),
      clearUpdateInfo: vi.fn(),
    }),
    useScanProgress: () => ({ progressText: '', percent: 0, reset: vi.fn() }),
  }
})

describe('SettingsView · 音乐文件夹与主题色', () => {
  beforeEach(() => {
    cleanup()
    mockApi.getPrimaryMusicFolder.mockResolvedValue('/music/main')
    mockApi.getSecondaryFolders.mockResolvedValue([
      { name: 'link-a', target: '/music/extra-a' },
      { name: 'link-b', target: '/music/extra-b' },
    ])
    mockApi.getLogs.mockResolvedValue([])
    mockApi.getLogFilePath.mockResolvedValue('/tmp/jlocal.log')
    mockApi.getPlaybackSettings.mockResolvedValue({
      gapless: true,
      replay_gain_mode: 'off',
      output_device: null,
    })
    mockApi.listOutputDevices.mockResolvedValue([])
    mockApi.getSystemSettings.mockResolvedValue({ close_to_tray: false, autostart: false })
    mockApi.getFolderWatchEnabled.mockResolvedValue(false)
    mockApi.getAgentControlStatus.mockResolvedValue({ enabled: true, protocol_version: 1 })
    mockApi.getAgentCliInfo.mockResolvedValue({
      path: '/Applications/JlocalMusic.app/Contents/MacOS/jlocal-cli',
      in_path: true,
      path_entry: '/Users/jz/.local/bin/jlocal-cli',
    })
    mockApi.setAgentControlEnabled.mockResolvedValue(undefined)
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
      currentThemeId: 'blue',
      customColor: DEFAULT_CUSTOM_COLOR,
      adaptiveColor: null,
    })
    useBackgroundStore.setState({ mode: 'default' })
  })

  it('副文件夹与主文件夹合并在同一个「音乐文件夹」卡片里', async () => {
    render(<SettingsView />)

    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    // 只有一个「音乐文件夹」标题，没有独立的「副文件夹」卡片标题
    expect(screen.getAllByText('音乐文件夹')).toHaveLength(1)
    expect(screen.queryByRole('heading', { name: '副文件夹' })).not.toBeInTheDocument()

    // 副文件夹条目直接列在主文件夹下面
    expect(screen.getByText('/music/extra-a')).toBeInTheDocument()
    expect(screen.getByText('/music/extra-b')).toBeInTheDocument()
    expect(screen.getByText('副文件夹 1')).toBeInTheDocument()
    expect(screen.getByText('副文件夹 2')).toBeInTheDocument()

    // 添加入口也搬到了这张卡片
    expect(screen.getByRole('button', { name: /添加副文件夹/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /更改主文件夹/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /重新扫描/ })).toBeInTheDocument()
  })

  it('主题色：三个预设 + 自定义，一行、无文字标签', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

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
    expect(screen.queryByLabelText('选择自定义主题色')).toBeNull()
  })

  it('点击预设主题切换主色', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '荧光绿' }))
    expect(useThemeStore.getState().currentThemeId).toBe('neonGreen')
  })

  it('随专辑：排在自定义右边，点击切到 adaptive', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    const adaptive = screen.getByRole('button', { name: '随专辑变色' })
    expect(adaptive).toBeInTheDocument()
    // 同样不渲染文字标签
    expect(adaptive.textContent).toBe('')

    fireEvent.click(adaptive)
    expect(useThemeStore.getState().currentThemeId).toBe('adaptive')
  })

  it('随专辑色块显示当前封面色，没有封面时显示默认蓝色', async () => {
    const { unmount } = render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    // 没有封面 → 回退默认蓝色
    expect(screen.getByRole('button', { name: '随专辑变色' })).toHaveStyle({
      backgroundColor: THEMES.blue.primary,
    })
    unmount()

    useThemeStore.setState({ adaptiveColor: '#ff3d81' })
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    expect(screen.getByRole('button', { name: '随专辑变色' })).toHaveStyle({
      backgroundColor: '#ff3d81',
    })
  })

  it('主题色色块 hover 时有文字简介', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    const hints = screen.getAllByRole('tooltip').map((el) => el.textContent)
    expect(hints).toContain('蓝色 · 默认配色，清爽耐看')
    expect(hints).toContain('橙色 · 暖一点，长时间听不刺眼')
    expect(hints).toContain('荧光绿 · 对比最强，晚上很跳')
    expect(hints).toContain('自定义 · 点一下在按钮旁弹出配色盘，颜色随你选')
    expect(hints).toContain('随专辑 · 主色跟着当前歌曲封面的主色变，没封面时回退蓝色')
  })

  it('「介绍」页展示基础使用与特色功能，标签按 通用 / Agent / 介绍 / 日志 / 调试 排列', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())
    // 「通用」页的关于区块显示当前版本号
    expect(document.body.textContent).toContain('v1.2.1')

    const tabs = screen.getAllByRole('button', { name: /^(通用|日志|调试|介绍|Agent)$/ })
    expect(tabs.map((tab) => tab.textContent)).toEqual(['通用', 'Agent', '介绍', '日志', '调试'])
    expect(screen.queryByRole('button', { name: '关闭设置' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '介绍' }))

    await waitFor(() => expect(screen.getByText('基础使用')).toBeInTheDocument())
    expect(screen.getByText('特色功能')).toBeInTheDocument()
    expect(screen.getByText('把歌放进来')).toBeInTheDocument()
    expect(screen.getByText('mini 模式')).toBeInTheDocument()
    expect(screen.getByText(/窗口最大 800×800/)).toBeInTheDocument()
    expect(screen.getByText('主题色随专辑变')).toBeInTheDocument()
    expect(screen.getByText('数据存在音乐文件夹里')).toBeInTheDocument()
    expect(screen.getByText('AI 控制')).toBeInTheDocument()
    expect(screen.getByText(/代码层白名单/)).toBeInTheDocument()
    expect(screen.queryByText('整窗可拖')).toBeNull()
    expect(screen.queryByText('封面按用途分三档清晰度')).toBeNull()
  })

  it('Agent 页展示 Skill 权限边界，一键复制包含禁止删除约束的 Skill 文本', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Agent' }))

    await waitFor(() => expect(screen.getByText('Agent 控制')).toBeInTheDocument())
    await waitFor(() => expect(mockApi.getAgentCliInfo).toHaveBeenCalled())
    const preview = document.querySelector('[data-agent-skill-preview]') as HTMLElement
    expect(preview).not.toBeNull()
    expect(preview.textContent).toContain('/Applications/JlocalMusic.app/Contents/MacOS/jlocal-cli')
    expect(preview.textContent).toContain(
      '/Applications/JlocalMusic.app/Contents/MacOS/jlocal-cli help'
    )
    expect(preview.textContent).toContain('完整路径')
    expect(document.querySelector('[data-agent-cli-path]')?.textContent).toBe(
      '/Applications/JlocalMusic.app/Contents/MacOS/jlocal-cli'
    )
    expect(screen.getByText('已注册到 PATH')).toBeInTheDocument()
    expect(preview.textContent).toContain('查看歌单列表')
    expect(preview.textContent).toContain('打开「全屏歌词界面」并切到样式 1 / 2 / 3 / 4')
    expect(preview.textContent).toContain('回复风格')
    expect(preview.textContent).toContain('不要复述系统信息')
    expect(preview.textContent).toContain('禁止任何删除')
    expect(preview.textContent).toContain('禁止读写代码')
    expect(preview.textContent).toContain('forward [秒]')
    expect(preview.textContent).toContain('mode set <list|loop|shuffle|hot>')
    expect(preview.textContent).toContain('jlocal-cli play artist')
    expect(preview.textContent).toContain('jlocal-cli play album')
    expect(preview.textContent).toContain('jlocal-cli view')
    expect(preview.textContent).toContain('jlocal-cli sidebar collapse')
    expect(preview.textContent).toContain('jlocal-cli queue open')
    expect(preview.textContent).toContain('jlocal-cli locate')
    expect(preview.textContent).toContain('jlocal-cli volume mute')
    expect(preview.textContent).toContain('ui.sidebar_collapsed')
    expect(screen.getByText('禁止删除与写入')).toBeInTheDocument()
    expect(screen.getByText('代码层白名单')).toBeInTheDocument()
    expect(screen.getByText('侧栏 / 队列 / 静音 / 定位')).toBeInTheDocument()

    await waitFor(() => expect(mockApi.getAgentControlStatus).toHaveBeenCalled())
    expect(screen.getByText('已开启')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch', { name: '允许本机 Agent 控制' }))
    await waitFor(() => expect(mockApi.setAgentControlEnabled).toHaveBeenCalledWith(false))
    expect(screen.getByText('已关闭')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '复制 Agent Skill' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const copied = writeText.mock.calls[0][0] as string
    expect(copied).toContain('禁止任何删除')
    expect(copied).toContain('搜索歌曲、歌手、专辑')
    expect(copied).toContain('jlocal-cli mode set')
    expect(copied).toContain('jlocal-cli play playlist liked')
    expect(copied).toContain('jlocal-cli mini lyrics on')
    expect(copied).toContain('mini_lyrics_open')
    expect(copied).toContain('/Applications/JlocalMusic.app/Contents/MacOS/jlocal-cli')
    expect(copied).toContain('/Applications/JlocalMusic.app/Contents/MacOS/jlocal-cli help')
    expect(copied).toContain('jlocal-cli play artist')
    expect(copied).toContain('jlocal-cli play album')
    expect(copied).toContain(
      'jlocal-cli view <liked|history|local|albums|artists|playlists|hidden|settings>'
    )
    expect(copied).toContain('jlocal-cli artists list')
    expect(copied).toContain('jlocal-cli albums open')
    expect(copied).toContain('jlocal-cli playlists open')
    expect(copied).toContain('jlocal-cli app open')
    expect(copied).toContain('jlocal-cli sidebar collapse')
    expect(copied).toContain('jlocal-cli queue open')
    expect(copied).toContain('jlocal-cli locate')
    expect(copied).toContain('jlocal-cli volume mute')
    expect(copied).toContain('ui.sidebar_collapsed')
    expect(copied).toContain('ui.queue_open')
    expect(copied).toContain('自动唤起 JlocalMusic')
    expect(copied).toContain('不是模拟鼠标点击')
    expect(screen.getByText('自动唤起应用')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '复制 Agent Skill' })).toHaveTextContent('已复制')
  })

  it('播放设置：切换 Gapless 与 ReplayGain 调用后端保存', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(mockApi.getPlaybackSettings).toHaveBeenCalled())

    fireEvent.click(screen.getByRole('switch', { name: '无缝播放' }))
    await waitFor(() => expect(mockApi.setPlaybackOptions).toHaveBeenCalledWith(false, 'off'))

    fireEvent.click(screen.getByRole('button', { name: '按曲目' }))
    await waitFor(() => expect(mockApi.setPlaybackOptions).toHaveBeenCalledWith(false, 'track'))
  })

  it('系统集成与曲库维护按钮调用对应命令', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(mockApi.getSystemSettings).toHaveBeenCalled())

    fireEvent.click(screen.getByRole('switch', { name: '关闭到托盘' }))
    await waitFor(() => expect(mockApi.setCloseToTray).toHaveBeenCalledWith(true))

    fireEvent.click(screen.getByRole('switch', { name: '开机自启' }))
    await waitFor(() => expect(mockApi.setAutostart).toHaveBeenCalledWith(true))

    fireEvent.click(screen.getByRole('button', { name: /导出备份/ }))
    await waitFor(() => expect(mockApi.exportLibraryBackup).toHaveBeenCalled())

    fireEvent.click(screen.getByRole('button', { name: '检查' }))
    await waitFor(() => expect(mockApi.getMissingSongs).toHaveBeenCalled())
  })

  it('界面缩放使用与主题色同尺寸的紧凑圆形按钮', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    const scaleButtons = screen.getAllByRole('button', { name: /^界面缩放 / })
    expect(scaleButtons).toHaveLength(5)
    for (const btn of scaleButtons) {
      expect(btn).toHaveClass('w-9', 'h-9', 'rounded-full')
    }
    expect(screen.getByRole('button', { name: '界面缩放 较小' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '界面缩放 较大' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '界面缩放 标准' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })

  it('数据管理已整合进曲库维护，不再单独成卡片', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    expect(screen.queryByRole('heading', { name: '数据管理' })).not.toBeInTheDocument()
    expect(screen.getByText('曲库维护')).toBeInTheDocument()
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
    expect(screen.queryByRole('dialog', { name: '自定义主题色取色' })).toBeNull()
    expect(customBtn).toHaveAttribute('aria-expanded', 'false')

    // 再打开后点击外部也会关闭
    fireEvent.click(customBtn)
    expect(screen.getByRole('dialog', { name: '自定义主题色取色' })).toBeInTheDocument()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('dialog', { name: '自定义主题色取色' })).toBeNull()
  })

  it('日志页「清空」按钮与其它操作按钮保持横向图标 + 文字布局，不被挤压换行', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '日志' }))
    // 标签页切换带退出动画：等通用页的「清空」按钮（播放历史 / 隐藏列表）卸载后再取日志页按钮
    await waitFor(() => expect(screen.queryAllByRole('button', { name: '清空' })).toHaveLength(1))
    const clearBtn = screen.getByRole('button', { name: '清空' })
    // 与「导出诊断 / 复制 / 刷新」一致的横向 flex 盒模型，不收缩、不换行
    for (const cls of [
      'flex',
      'items-center',
      'gap-2',
      'whitespace-nowrap',
      'flex-shrink-0',
      'h-10',
    ]) {
      expect(clearBtn).toHaveClass(cls)
    }
    const exportBtn = screen.getByRole('button', { name: /导出诊断/ })
    expect(exportBtn).toHaveClass('flex-shrink-0')
    expect(exportBtn).toHaveClass('whitespace-nowrap')
  })

  it('关于页展示数据保护状态，可立即备份并打开备份目录', async () => {
    render(<SettingsView />)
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

  it('通用页提供英语模式占位按钮，并在按钮附近停留后提示', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    const btn = screen.getByRole('button', { name: '英语模式（暂未开放）' })
    expect(btn).toBeInTheDocument()
    expect(btn).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText('English')).toBeInTheDocument()
    expect(screen.getByText('即将推出')).toBeInTheDocument()
    expect(screen.getByText('这么装 你也要学English？')).toBeInTheDocument()
  })

  it('通用页提供背景设置：默认 + 5 档渐变 + 5 档模糊封面，点击后切换并记住档位', async () => {
    render(<SettingsView />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    expect(screen.getByRole('heading', { name: '背景设置' })).toBeInTheDocument()
    const group = screen.getByRole('group', { name: '主界面背景设置' })
    expect(group.querySelectorAll('button')).toHaveLength(11)
    expect(screen.getByRole('button', { name: '背景：当前模式 · 默认' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    const gradient5 = screen.getByRole('button', { name: '背景：专辑色渐变 · 渐变 5' })
    fireEvent.click(gradient5)
    expect(useBackgroundStore.getState().mode).toBe('gradient-5')
    expect(gradient5).toHaveAttribute('aria-pressed', 'true')

    const blur5 = screen.getByRole('button', { name: '背景：放大模糊专辑图 · 封面 5' })
    fireEvent.click(blur5)
    expect(useBackgroundStore.getState().mode).toBe('blur-5')
    expect(blur5).toHaveAttribute('aria-pressed', 'true')
  })
})
