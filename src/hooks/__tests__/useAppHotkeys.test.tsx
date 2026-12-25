import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, renderHook } from '../../test/utils'
import { useAppHotkeys } from '../useAppHotkeys'
import { usePlayerStore } from '../../stores/playerStore'
import { useDialogStore } from '../../stores/dialogStore'

type HotkeyProps = Parameters<typeof useAppHotkeys>[0]

function makeProps(overrides: Partial<HotkeyProps> = {}): HotkeyProps {
  return {
    handleViewChange: vi.fn(),
    navigateViewHistory: vi.fn(),
    handleToggleSettings: vi.fn(),
    handleToggleLyrics: vi.fn(),
    handleToggleMini: vi.fn(),
    exitMini: vi.fn(),
    showLyrics: false,
    miniPhase: 'normal',
    currentView: 'local',
    miniModeRef: { current: false },
    previousViewRef: { current: 'local' },
    setShowLyrics: vi.fn(),
    setShowShortcuts: vi.fn(),
    setShowCommandPalette: vi.fn(),
    ...overrides,
  }
}

describe('useAppHotkeys 模态确认框隔离', () => {
  let originalTogglePlay: ReturnType<typeof usePlayerStore.getState>['togglePlay']
  let togglePlay: ReturnType<typeof vi.fn>

  beforeEach(() => {
    togglePlay = vi.fn()
    originalTogglePlay = usePlayerStore.getState().togglePlay
    usePlayerStore.setState({ togglePlay: togglePlay as never })
    useDialogStore.setState({ open: false, options: null, resolver: null })
  })

  afterEach(() => {
    usePlayerStore.setState({ togglePlay: originalTogglePlay })
    useDialogStore.setState({ open: false, options: null, resolver: null })
  })

  it('确认框打开期间抑制 Cmd+K / 空格播放 / Cmd+,，关闭后恢复', () => {
    const props = makeProps()
    renderHook((p: HotkeyProps) => useAppHotkeys(p), { initialProps: props })

    const firePalette = () =>
      fireEvent.keyDown(document, { key: 'k', code: 'KeyK', metaKey: true, ctrlKey: true })
    const fireSpace = () => fireEvent.keyDown(document, { key: ' ', code: 'Space' })
    const fireSettings = () =>
      fireEvent.keyDown(document, { key: ',', code: 'Comma', metaKey: true, ctrlKey: true })

    firePalette()
    fireSpace()
    fireSettings()
    expect(props.setShowCommandPalette).toHaveBeenCalledTimes(1)
    expect(togglePlay).toHaveBeenCalledTimes(1)
    expect(props.handleToggleSettings).toHaveBeenCalledTimes(1)

    act(() => {
      useDialogStore.setState({
        open: true,
        options: { title: '确认' },
        resolver: null,
      })
    })

    firePalette()
    fireSpace()
    fireSettings()
    expect(props.setShowCommandPalette).toHaveBeenCalledTimes(1)
    expect(togglePlay).toHaveBeenCalledTimes(1)
    expect(props.handleToggleSettings).toHaveBeenCalledTimes(1)

    act(() => {
      useDialogStore.setState({ open: false, options: null, resolver: null })
    })
    firePalette()
    expect(props.setShowCommandPalette).toHaveBeenCalledTimes(2)
  })

  it('IME 组合输入期间 Esc 不触发全局热键', () => {
    const props = makeProps({ showLyrics: true })
    renderHook((p: HotkeyProps) => useAppHotkeys(p), { initialProps: props })
    const { setShowLyrics } = props
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape', isComposing: true })
    expect(setShowLyrics).not.toHaveBeenCalled()
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
    expect(setShowLyrics).toHaveBeenCalledWith(false)
  })
})
