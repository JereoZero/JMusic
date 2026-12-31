import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, renderHook } from '../../test/utils'
import { useAppHotkeys } from '../useAppHotkeys'
import { usePlayerStore } from '../../stores/playerStore'
import { useDialogStore } from '../../stores/dialogStore'
import { useOverlayStore } from '../../stores/overlayStore'
import { CLEAR_SEARCH_EVENT } from '../index'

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
    useOverlayStore.setState({ blockers: {} })
  })

  afterEach(() => {
    act(() => {
      usePlayerStore.setState({ togglePlay: originalTogglePlay })
      useDialogStore.setState({ open: false, options: null, resolver: null })
      useOverlayStore.setState({ blockers: {} })
    })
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
      useOverlayStore.setState({ blockers: {} })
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

describe('useAppHotkeys 非确认框浮层与设置页隔离（S1-04）', () => {
  let originalTogglePlay: ReturnType<typeof usePlayerStore.getState>['togglePlay']
  let togglePlay: ReturnType<typeof vi.fn>

  beforeEach(() => {
    togglePlay = vi.fn()
    originalTogglePlay = usePlayerStore.getState().togglePlay
    usePlayerStore.setState({ togglePlay: togglePlay as never })
    useDialogStore.setState({ open: false, options: null, resolver: null, restoreFocus: null })
    useOverlayStore.setState({ blockers: {} })
  })

  afterEach(() => {
    act(() => {
      usePlayerStore.setState({ togglePlay: originalTogglePlay })
      useOverlayStore.setState({ blockers: {} })
    })
  })

  const firePalette = () =>
    fireEvent.keyDown(document, { key: 'k', code: 'KeyK', metaKey: true, ctrlKey: true })
  const fireSpace = () => fireEvent.keyDown(document, { key: ' ', code: 'Space' })
  const fireCtrl1 = () => fireEvent.keyDown(document, { key: '1', code: 'Digit1', ctrlKey: true })
  const fireSettings = () =>
    fireEvent.keyDown(document, { key: ',', code: 'Comma', metaKey: true, ctrlKey: true })

  it('阻塞型浮层登记期间暂停播放/命令面板/设置热键，注销后恢复', () => {
    const props = makeProps()
    renderHook((p: HotkeyProps) => useAppHotkeys(p), { initialProps: props })

    act(() => {
      useOverlayStore.setState({ blockers: { 'test-overlay': true } })
    })
    firePalette()
    fireSpace()
    fireCtrl1()
    fireSettings()
    expect(props.setShowCommandPalette).not.toHaveBeenCalled()
    expect(togglePlay).not.toHaveBeenCalled()
    expect(props.handleToggleSettings).not.toHaveBeenCalled()
    expect(props.handleViewChange).not.toHaveBeenCalled()

    act(() => {
      useOverlayStore.setState({ blockers: {} })
    })
    firePalette()
    expect(props.setShowCommandPalette).toHaveBeenCalledTimes(1)
  })

  it('设置整页打开时抑制播放/切页/设置热键，但 Esc 仍可退出设置', () => {
    const props = makeProps({
      currentView: 'settings',
      previousViewRef: { current: 'albums' },
    })
    renderHook((p: HotkeyProps) => useAppHotkeys(p), { initialProps: props })

    firePalette()
    fireSpace()
    fireCtrl1()
    fireSettings()
    expect(props.setShowCommandPalette).not.toHaveBeenCalled()
    expect(togglePlay).not.toHaveBeenCalled()
    expect(props.handleToggleSettings).not.toHaveBeenCalled()
    expect(props.handleViewChange).not.toHaveBeenCalled()

    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
    expect(props.handleViewChange).toHaveBeenCalledWith('albums')
  })
})

describe('useAppHotkeys 搜索框聚焦契约', () => {
  beforeEach(() => {
    useDialogStore.setState({ open: false, options: null, resolver: null, restoreFocus: null })
    useOverlayStore.setState({ blockers: {} })
  })

  it('Cmd/Ctrl+F 只聚焦当前视图激活标记的搜索框并全选已有内容，不误中隐藏视图旧元素', () => {
    const inactive = document.createElement('input')
    inactive.id = 'search-input'
    inactive.value = '隐藏视图'
    const input = document.createElement('input')
    input.setAttribute('data-search-input', 'true')
    input.value = '周杰伦'
    document.body.appendChild(inactive)
    document.body.appendChild(input)
    const props = makeProps({ currentView: 'local' })

    renderHook((p: HotkeyProps) => useAppHotkeys(p), { initialProps: props })
    try {
      fireEvent.keyDown(document, {
        key: 'f',
        code: 'KeyF',
        metaKey: true,
        ctrlKey: true,
      })

      expect(document.activeElement).toBe(input)
      expect(input.selectionStart).toBe(0)
      expect(input.selectionEnd).toBe(3)
      expect(document.activeElement).not.toBe(inactive)
    } finally {
      inactive.remove()
      input.remove()
    }
  })

  it('Esc 只清空并使当前激活搜索框失焦', () => {
    const input = document.createElement('input')
    input.setAttribute('data-search-input', 'true')
    document.body.appendChild(input)
    input.focus()
    const clearListener = vi.fn()
    window.addEventListener(CLEAR_SEARCH_EVENT, clearListener)
    const props = makeProps({ currentView: 'local' })

    renderHook((p: HotkeyProps) => useAppHotkeys(p), { initialProps: props })
    try {
      fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })

      expect(clearListener).toHaveBeenCalledTimes(1)
      expect(document.activeElement).not.toBe(input)
    } finally {
      window.removeEventListener(CLEAR_SEARCH_EVENT, clearListener)
      input.remove()
    }
  })
})
