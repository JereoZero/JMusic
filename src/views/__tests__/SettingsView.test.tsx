import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '../../test/utils'
import SettingsView from '../SettingsView'
import { useThemeStore } from '../../stores/themeStore'
import { THEMES, DEFAULT_CUSTOM_COLOR } from '../../config/themes'

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    getPrimaryMusicFolder: vi.fn(),
    getSecondaryFolders: vi.fn(),
    getLogs: vi.fn(),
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
    mockApi.getPrimaryMusicFolder.mockResolvedValue('/music/main')
    mockApi.getSecondaryFolders.mockResolvedValue([
      { name: 'link-a', target: '/music/extra-a' },
      { name: 'link-b', target: '/music/extra-b' },
    ])
    mockApi.getLogs.mockResolvedValue([])
    useThemeStore.setState({
      currentThemeId: 'blue',
      customColor: DEFAULT_CUSTOM_COLOR,
      adaptiveColor: null,
    })
  })

  it('副文件夹与主文件夹合并在同一个「音乐文件夹」卡片里', async () => {
    render(<SettingsView onClose={vi.fn()} />)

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
    render(<SettingsView onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    for (const id of ['blue', 'orange', 'neonGreen'] as const) {
      const btn = screen.getByRole('button', { name: THEMES[id].name })
      expect(btn).toBeInTheDocument()
      // 按钮里不渲染文字标签
      expect(btn.textContent).toBe('')
    }

    // 自定义入口是一个 label + 隐藏的取色器
    const colorInput = screen.getByLabelText('选择自定义主题色') as HTMLInputElement
    expect(colorInput).toHaveAttribute('type', 'color')
    expect(colorInput.value).toBe(DEFAULT_CUSTOM_COLOR)
  })

  it('点击预设主题切换主色', async () => {
    render(<SettingsView onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '荧光绿' }))
    expect(useThemeStore.getState().currentThemeId).toBe('neonGreen')
  })

  it('随专辑：排在自定义右边，点击切到 adaptive', async () => {
    render(<SettingsView onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    const adaptive = screen.getByRole('button', { name: '随专辑变色' })
    expect(adaptive).toBeInTheDocument()
    // 同样不渲染文字标签
    expect(adaptive.textContent).toBe('')

    fireEvent.click(adaptive)
    expect(useThemeStore.getState().currentThemeId).toBe('adaptive')
  })

  it('随专辑色块显示当前封面色，没有封面时显示默认蓝色', async () => {
    const { unmount } = render(<SettingsView onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    // 没有封面 → 回退默认蓝色
    expect(screen.getByRole('button', { name: '随专辑变色' })).toHaveStyle({
      backgroundColor: THEMES.blue.primary,
    })
    unmount()

    useThemeStore.setState({ adaptiveColor: '#ff3d81' })
    render(<SettingsView onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    expect(screen.getByRole('button', { name: '随专辑变色' })).toHaveStyle({
      backgroundColor: '#ff3d81',
    })
  })

  it('主题色色块 hover 时有文字简介', async () => {
    render(<SettingsView onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    const hints = screen.getAllByRole('tooltip').map((el) => el.textContent)
    expect(hints).toContain('蓝色 · 默认配色，清爽耐看')
    expect(hints).toContain('橙色 · 暖一点，长时间听不刺眼')
    expect(hints).toContain('荧光绿 · 对比最强，晚上很跳')
    expect(hints).toContain('自定义 · 点一下弹出取色器，颜色随你选')
    expect(hints).toContain('随专辑 · 主色跟着当前歌曲封面的主色变，没封面时回退蓝色')
  })

  it('「介绍」页在设置最右侧，展示基础使用与特色功能', async () => {
    render(<SettingsView onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    const tabs = screen.getAllByRole('button', { name: /^(通用|日志|调试|介绍)$/ })
    // 介绍排在最后（最右侧）
    expect(tabs[tabs.length - 1]).toHaveTextContent('介绍')

    fireEvent.click(screen.getByRole('button', { name: '介绍' }))

    await waitFor(() => expect(screen.getByText('基础使用')).toBeInTheDocument())
    expect(screen.getByText('特色功能')).toBeInTheDocument()
    expect(screen.getByText('把歌放进来')).toBeInTheDocument()
    expect(screen.getByText('mini 模式')).toBeInTheDocument()
    expect(screen.getByText('主题色随专辑变')).toBeInTheDocument()
    expect(screen.getByText('数据存在音乐文件夹里')).toBeInTheDocument()
  })

  it('点自定义立刻切到 custom，取色后写入自定义色', async () => {
    render(<SettingsView onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('/music/main')).toBeInTheDocument())

    const colorInput = screen.getByLabelText('选择自定义主题色') as HTMLInputElement
    fireEvent.click(colorInput)
    expect(useThemeStore.getState().currentThemeId).toBe('custom')

    fireEvent.change(colorInput, { target: { value: '#ff0055' } })
    expect(useThemeStore.getState().customColor).toBe('#ff0055')
    expect(useThemeStore.getState().currentThemeId).toBe('custom')
  })
})
