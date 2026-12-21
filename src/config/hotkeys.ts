/**
 * 全局热键定义（react-hotkeys-hook）。
 *
 * ⚠️ 按键名必须按 `event.code` 的规范化形式书写：该库会把 code 转小写并去掉
 * `key` / `digit` / `numpad` 前缀后再匹配（如 KeyA→a、ArrowLeft→arrowleft、
 * Slash→slash）。因此「⌘/」必须写作 `mod+slash`；写成 `mod+/` 永远匹配不到
 * （实测 ⌘/ 无响应，侧栏按钮正常），已在 `hotkeys.test.tsx` 加回归测试。
 *
 * `mod` 在 macOS 上解析为 ⌘，其他平台解析为 Ctrl。
 */
export const HOTKEYS = {
  playPause: 'space',
  prev: 'mod+left',
  next: 'mod+right',
  focusSearch: 'mod+f',
  commandPalette: 'mod+k',
  shortcutsHelp: 'mod+slash',
  settings: 'mod+comma',
  lyrics: 'mod+l',
  mini: 'mod+shift+m',
  seekBack: 'left',
  seekForward: 'right',
  volumeUp: 'up',
  volumeDown: 'down',
  escape: 'esc',
} as const

export type HotkeyId = keyof typeof HOTKEYS
