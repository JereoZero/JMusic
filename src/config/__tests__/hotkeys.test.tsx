import { describe, it, expect, vi } from 'vitest'
import { render, fireEvent } from '../../test/utils'
import { useHotkeys } from 'react-hotkeys-hook'
import { HOTKEYS } from '../hotkeys'

function Probe({ hotkey, onTrigger }: { hotkey: string; onTrigger: () => void }) {
  useHotkeys(hotkey, onTrigger, { enableOnFormTags: true })
  return null
}

describe('HOTKEYS 快捷键定义', () => {
  it('⌘/（斜杠键）能被 react-hotkeys-hook 识别', () => {
    const onTrigger = vi.fn()
    render(<Probe hotkey={HOTKEYS.shortcutsHelp} onTrigger={onTrigger} />)

    // 同时带上 meta/ctrl：库按平台把 mod 解析为 ⌘（mac）或 Ctrl（其他）
    fireEvent.keyDown(document, { key: '/', code: 'Slash', metaKey: true, ctrlKey: true })
    expect(onTrigger).toHaveBeenCalledTimes(1)
  })

  it('回归：旧写法 mod+/ 永远不会触发（按键名必须写成 slash）', () => {
    const onTrigger = vi.fn()
    render(<Probe hotkey="mod+/" onTrigger={onTrigger} />)

    fireEvent.keyDown(document, { key: '/', code: 'Slash', metaKey: true, ctrlKey: true })
    expect(onTrigger).not.toHaveBeenCalled()
  })

  it('其余热键定义均符合 event.code 规范化写法', () => {
    const cases: Array<{ hotkey: string; key: string; code: string; needsMod: boolean }> = [
      { hotkey: HOTKEYS.playPause, key: ' ', code: 'Space', needsMod: false },
      { hotkey: HOTKEYS.prev, key: 'ArrowLeft', code: 'ArrowLeft', needsMod: true },
      { hotkey: HOTKEYS.next, key: 'ArrowRight', code: 'ArrowRight', needsMod: true },
      { hotkey: HOTKEYS.focusSearch, key: 'f', code: 'KeyF', needsMod: true },
      { hotkey: HOTKEYS.seekBack, key: 'ArrowLeft', code: 'ArrowLeft', needsMod: false },
      { hotkey: HOTKEYS.seekForward, key: 'ArrowRight', code: 'ArrowRight', needsMod: false },
      { hotkey: HOTKEYS.volumeUp, key: 'ArrowUp', code: 'ArrowUp', needsMod: false },
      { hotkey: HOTKEYS.volumeDown, key: 'ArrowDown', code: 'ArrowDown', needsMod: false },
      { hotkey: HOTKEYS.escape, key: 'Escape', code: 'Escape', needsMod: false },
    ]

    for (const { hotkey, key, code, needsMod } of cases) {
      const onTrigger = vi.fn()
      const { unmount } = render(<Probe hotkey={hotkey} onTrigger={onTrigger} />)
      fireEvent.keyDown(document, {
        key,
        code,
        metaKey: needsMod,
        ctrlKey: needsMod,
      })
      expect(onTrigger, `${hotkey} 应能匹配 code=${code}`).toHaveBeenCalledTimes(1)
      unmount()
    }
  })
})
