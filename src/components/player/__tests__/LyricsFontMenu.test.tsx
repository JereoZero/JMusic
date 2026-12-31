import { createRef } from 'react'
import type { CSSProperties } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '../../../test/utils'
import LyricsFontMenu from '../LyricsFontMenu'
import { IS_PRO_EDITION } from '../../../config/edition'
import { usePlayerStore } from '../../../stores/playerStore'

const mockToast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: mockToast }))

function renderMenu(overrides: Partial<Parameters<typeof LyricsFontMenu>[0]> = {}) {
  const menuRef = createRef<HTMLDivElement>()
  return render(
    <LyricsFontMenu
      menu={{ x: 64, y: 64 }}
      menuRef={menuRef}
      isImmersive={false}
      immersiveStyle="apple-css"
      styleVars={{} as CSSProperties}
      useFlatBg={false}
      playerBarSurface="#111111"
      lyricFontSize={40}
      lyricOffsetMs={0}
      songPath="/music/song.flac"
      onClose={vi.fn()}
      onExitImmersive={vi.fn()}
      onEnterImmersive={vi.fn()}
      onChangeStyle={vi.fn()}
      onChangeFontSize={vi.fn()}
      {...overrides}
    />
  )
}

describe('LyricsFontMenu 制作人模式入口', () => {
  const originalSetProducerMode = usePlayerStore.getState().setProducerMode

  beforeEach(() => {
    mockToast.success.mockReset()
    mockToast.error.mockReset()
    usePlayerStore.setState({ producerMode: false })
  })

  afterEach(() => {
    usePlayerStore.setState({
      producerMode: false,
      setProducerMode: originalSetProducerMode,
    })
  })

  it.runIf(!IS_PRO_EDITION)('标准版歌词右键菜单不显示制作人模式入口', () => {
    renderMenu()

    const dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
    expect(dialog.textContent).not.toContain('制作人模式')
    expect(dialog.querySelector('[role="switch"]')).toBeNull()
  })

  it.runIf(IS_PRO_EDITION)(
    'Pro 歌词右键菜单最底部显示「制作人模式（beta）」开关并同步切换状态',
    async () => {
      const setProducerMode = vi.fn(async (enabled: boolean) => {
        usePlayerStore.setState({ producerMode: enabled })
      })
      usePlayerStore.setState({ setProducerMode })

      renderMenu()

      const dialog = screen.getByRole('dialog', { name: '歌词字号与偏移调整' })
      const switchButton = screen.getByRole('switch', { name: '制作人模式（beta）' })
      expect(switchButton).toHaveAttribute('aria-checked', 'false')
      expect(dialog.textContent).toContain('制作人模式（beta）')
      // 入口位于菜单内容最底部。
      expect(dialog.lastElementChild?.lastElementChild?.textContent).toContain('制作人模式（beta）')

      fireEvent.click(switchButton)
      await waitFor(() => expect(setProducerMode).toHaveBeenCalledWith(true))
      await waitFor(() => expect(switchButton).toHaveAttribute('aria-checked', 'true'))
      expect(mockToast.success).toHaveBeenCalledWith('制作人模式已开启')

      fireEvent.click(switchButton)
      await waitFor(() => expect(setProducerMode).toHaveBeenCalledWith(false))
      await waitFor(() => expect(switchButton).toHaveAttribute('aria-checked', 'false'))
      expect(mockToast.success).toHaveBeenCalledWith('制作人模式已关闭')
    }
  )

  it.runIf(IS_PRO_EDITION)(
    '沉浸歌词右键菜单同样保留底部入口，切换失败时提示错误且不翻转状态',
    async () => {
      const setProducerMode = vi.fn(async () => {
        throw new Error('写入失败')
      })
      usePlayerStore.setState({ setProducerMode })
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {})

      renderMenu({ isImmersive: true })

      const switchButton = screen.getByRole('switch', { name: '制作人模式（beta）' })
      expect(switchButton).toHaveAttribute('aria-checked', 'false')
      fireEvent.click(switchButton)

      await waitFor(() => expect(mockToast.error).toHaveBeenCalledWith('切换制作人模式失败'))
      expect(switchButton).toHaveAttribute('aria-checked', 'false')
      expect(mockToast.success).not.toHaveBeenCalled()
      spy.mockRestore()
    }
  )
})
