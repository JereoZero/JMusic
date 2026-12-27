import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Song } from '../../types'

const mocks = vi.hoisted(() => {
  const instances: MockPopup[] = []
  const eventListeners = new Map<string, (event: { payload: unknown }) => void>()
  const emitTo = vi.fn().mockResolvedValue(undefined)
  const mainWindow = {
    outerPosition: vi.fn().mockResolvedValue({ x: 200, y: 100 }),
    scaleFactor: vi.fn().mockResolvedValue(1),
    hide: vi.fn().mockResolvedValue(undefined),
  }
  class MockPopup {
    label: string
    options: Record<string, unknown>
    created: Array<() => void> = []
    destroyed: Array<() => void> = []
    hide = vi.fn().mockResolvedValue(undefined)
    show = vi.fn().mockResolvedValue(undefined)
    setSize = vi.fn().mockResolvedValue(undefined)
    setPosition = vi.fn().mockResolvedValue(undefined)
    close = vi.fn().mockResolvedValue(undefined)
    constructor(label: string, options: Record<string, unknown>) {
      this.label = label
      this.options = options
      instances.push(this)
      queueMicrotask(() => {
        for (const cb of this.created) cb()
        eventListeners.get('mini-popup-ready')?.({ payload: null })
      })
    }
    once(event: string, cb: () => void) {
      if (event === 'tauri://created') this.created.push(cb)
      if (event === 'tauri://destroyed') this.destroyed.push(cb)
      return Promise.resolve(() => {})
    }
  }
  return { instances, eventListeners, emitTo, mainWindow, MockPopup }
})

vi.mock('@tauri-apps/api/webviewWindow', () => ({
  WebviewWindow: Object.assign(mocks.MockPopup, {
    getByLabel: vi.fn().mockResolvedValue(null),
  }),
}))

vi.mock('@tauri-apps/api/window', () => ({
  Effect: { Acrylic: 'acrylic' },
  getCurrentWindow: () => mocks.mainWindow,
  currentMonitor: vi.fn().mockResolvedValue({
    scaleFactor: 1,
    workArea: { position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } },
  }),
}))

vi.mock('@tauri-apps/api/event', () => ({
  emitTo: mocks.emitTo,
  listen: vi.fn(async (event: string, cb: (event: { payload: unknown }) => void) => {
    mocks.eventListeners.set(event, cb)
    return vi.fn()
  }),
}))

import { prewarmMiniPopup, showMiniPopupSongMenu } from '../miniPopup'

const SONG: Song = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 200,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

describe('miniPopup 常驻弹窗', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.instances.length = 0
    mocks.eventListeners.clear()
  })

  it('预创建隐藏弹窗后，多次右键只更新事件并复用同一个窗口', async () => {
    await prewarmMiniPopup()
    expect(mocks.instances).toHaveLength(1)
    expect(mocks.instances[0].options.visible).toBe(false)
    expect(mocks.instances[0].options.focus).toBe(false)
    // 透明弹窗启用 Windows Acrylic 系统模糊与深色主题，窗口再由 SetWindowRgn 裁成圆角面板消除边距染色
    expect(mocks.instances[0].options.transparent).toBe(true)
    expect(mocks.instances[0].options.windowEffects).toEqual({ effects: ['acrylic'] })
    expect(mocks.instances[0].options.theme).toBe('dark')

    await showMiniPopupSongMenu(SONG, { x: 12, y: 34, onMinimize: vi.fn() })
    expect(mocks.instances).toHaveLength(1)
    expect(mocks.emitTo).toHaveBeenCalledWith(
      'mini-popup',
      'mini-popup-update',
      expect.objectContaining({
        song: SONG,
        anchorX: 212,
        anchorY: 134,
        surfaceColor: 'color-mix(in srgb, #17171b 58%, transparent)',
        surfaceRaised: 'color-mix(in srgb, #1e1e23 70%, transparent)',
        workArea: { x: 0, y: 0, width: 1920, height: 1080 },
      })
    )

    await showMiniPopupSongMenu(SONG, { x: 100, y: 150, onBackToMain: vi.fn() })
    expect(mocks.instances).toHaveLength(1)
    expect(mocks.emitTo.mock.calls.filter((call) => call[1] === 'mini-popup-update')).toHaveLength(
      2
    )
  })
})
