import { isMacOS, isWindows } from '../utils/platform'
import MacTrafficPill from './windowControls/MacTrafficPill'
import WindowsWindowControls from './windowControls/WindowsWindowControls'

/**
 * 平台窗口控件分发入口：macOS 与 Windows 的实现分别放在 `components/windowControls/` 下，
 * 两端互不引用，避免平台特定布局 / 交互互相耦合。
 */
export default function WindowControls({
  backgroundColor,
  showMacTrafficPill = true,
  keepMacTrafficPillMounted = false,
  onWindowsMaximize,
}: {
  backgroundColor?: string
  showMacTrafficPill?: boolean
  /** 让胶囊在侧栏展开时也保留 DOM，靠 opacity 过渡淡出，而不是瞬间卸载 */
  keepMacTrafficPillMounted?: boolean
  /** Windows：覆盖最大化按钮的默认窗口切换行为（Aura Mini 用它进入全屏歌词） */
  onWindowsMaximize?: () => void
} = {}) {
  if (isMacOS) {
    if (!showMacTrafficPill && !keepMacTrafficPillMounted) return null
    return <MacTrafficPill backgroundColor={backgroundColor} visible={showMacTrafficPill} />
  }
  if (!isWindows) return null
  return <WindowsWindowControls onMaximize={onWindowsMaximize} />
}
