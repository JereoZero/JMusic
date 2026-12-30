import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '../../../test/utils'
import SettingsAboutSection from '../SettingsAboutSection'
import { UPDATE_PROMPT } from '../../../config/updatePrompt'
import { EDITION_PROFILE } from '@edition-profile'
import { copyTextToClipboard } from '../../../utils/clipboard'
import { toast } from 'sonner'
import { APP_CONFIG } from '../../../config'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('../../../utils/clipboard', () => ({
  copyTextToClipboard: vi.fn(),
}))

const copyMock = vi.mocked(copyTextToClipboard)
const toastSuccessMock = vi.mocked(toast.success)
const toastErrorMock = vi.mocked(toast.error)

function makeProps(
  updateInfo: {
    hasUpdate: boolean
    latestVersion: string
    currentVersion: string
    releaseUrl?: string
    releaseNotes?: string
  } | null,
  overrides: Partial<React.ComponentProps<typeof SettingsAboutSection>> = {}
) {
  return {
    primaryColor: '#3b82f6',
    language: 'zh' as const,
    updateInfo,
    isChecking: false,
    updateError: null,
    checkUpdate: vi.fn(),
    dataStatus: null,
    latestDataBackup: null,
    dataBackupBusy: false,
    dataFolderBusy: false,
    handleBackupDatabaseNow: vi.fn(),
    handleOpenBackupFolder: vi.fn(),
    ...overrides,
  }
}

describe('SettingsAboutSection 更新入口', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('发现新版本时展示软件更新区、版本提示与复制按钮，不展示下载链接和更新日志', () => {
    render(
      <SettingsAboutSection
        {...makeProps({
          hasUpdate: true,
          latestVersion: '1.15.0',
          currentVersion: '1.14.4',
          releaseUrl: 'https://github.com/JereoZero/JMusic/releases/tag/v1.15.0',
          releaseNotes: '不应展示的更新日志',
        })}
      />
    )

    expect(screen.getByText(EDITION_PROFILE.displayName)).toBeInTheDocument()
    const updateCard = within(screen.getByTestId('software-update-card'))
    expect(updateCard.getByRole('heading', { name: '软件更新' })).toBeInTheDocument()
    expect(updateCard.getByText(`当前版本 v${APP_CONFIG.version}`)).toBeInTheDocument()
    expect(updateCard.getByText('让 AI 检查最新版本并帮你更新')).toBeInTheDocument()
    expect(updateCard.getByRole('button', { name: '复制给 AI 更新' })).toBeInTheDocument()
    expect(updateCard.getByText(/最新有匹配安装包的版本/)).toBeInTheDocument()
    expect(updateCard.getByText(/系统与架构/)).toBeInTheDocument()
    expect(updateCard.getByText('发现新版本 v1.15.0')).toBeInTheDocument()
    expect(updateCard.getByText('(当前 v1.14.4)')).toBeInTheDocument()
    expect(updateCard.getByRole('button', { name: '重新检查' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /前往下载|1.15.0/ })).not.toBeInTheDocument()
    expect(screen.queryByText('前往下载')).not.toBeInTheDocument()
    expect(screen.queryByText('不应展示的更新日志')).not.toBeInTheDocument()
  })

  it('点击复制给 AI 更新会写入更新提示词并提示成功', async () => {
    copyMock.mockResolvedValue(true)
    render(
      <SettingsAboutSection
        {...makeProps({ hasUpdate: true, latestVersion: '1.15.0', currentVersion: '1.14.4' })}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: '复制给 AI 更新' }))

    await waitFor(() => {
      expect(copyMock).toHaveBeenCalledWith(UPDATE_PROMPT)
      expect(toastSuccessMock).toHaveBeenCalledWith('已复制更新指令，请粘贴给 AI')
    })
  })

  it('复制失败时提示失败，不误报成功', async () => {
    copyMock.mockResolvedValue(false)
    render(
      <SettingsAboutSection
        {...makeProps({ hasUpdate: true, latestVersion: '1.15.0', currentVersion: '1.14.4' })}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: '复制给 AI 更新' }))

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith('复制失败')
    })
    expect(toastSuccessMock).not.toHaveBeenCalled()
  })

  it('没有新版本时也始终显示复制给 AI 更新按钮', async () => {
    copyMock.mockResolvedValue(true)
    render(
      <SettingsAboutSection
        {...makeProps({ hasUpdate: false, latestVersion: '1.14.4', currentVersion: '1.14.4' })}
      />
    )

    expect(screen.getByText('已是最新版本 v1.14.4')).toBeInTheDocument()
    const copyButton = screen.getByRole('button', { name: '复制给 AI 更新' })
    expect(copyButton).toBeInTheDocument()
    fireEvent.click(copyButton)
    await waitFor(() => expect(copyMock).toHaveBeenCalledWith(UPDATE_PROMPT))
  })

  it('检查更新失败时仍显示复制按钮，只给出可操作提示而不暴露技术错误', () => {
    render(
      <SettingsAboutSection
        {...makeProps(null, { updateError: 'Releases: Load failed; Tags: Load failed' })}
      />
    )

    expect(screen.getByRole('button', { name: '复制给 AI 更新' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '检查更新' })).toBeInTheDocument()
    expect(screen.getByText('暂时无法联网检查更新，可直接用上面的 AI 更新。')).toBeInTheDocument()
    expect(screen.queryByText(/Releases: Load failed/)).not.toBeInTheDocument()
  })

  it('项目地址只提供复制按钮，并明确提示复制后自行到浏览器打开', async () => {
    copyMock.mockResolvedValue(true)
    render(<SettingsAboutSection {...makeProps(null)} />)

    const repository = within(screen.getByTestId('repository-section'))
    expect(repository.getByText(APP_CONFIG.repository)).toBeInTheDocument()
    fireEvent.click(repository.getByRole('button', { name: '复制项目地址' }))

    await waitFor(() => {
      expect(copyMock).toHaveBeenCalledWith(APP_CONFIG.repository)
      expect(toastSuccessMock).toHaveBeenCalledWith('已复制项目地址，请粘贴到浏览器打开')
    })
  })
})
