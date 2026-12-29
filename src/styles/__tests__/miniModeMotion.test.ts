import { describe, it, expect } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('小窗 ↔ 正常模式弹性交叉淡入强化（方向 C）', () => {
  it('React / Windows 路径与 macOS 原生采用同一 160/170ms 退场与 340ms 轻微过冲入场节奏', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(
      /\.mode-fade-out\s*\{\s*animation:\s*mode-fade-out 160ms cubic-bezier\(0, 0, 0\.58, 1\) both/
    )
    expect(css).toMatch(
      /\.mini-mode-enter\s*\{\s*animation:\s*mini-mode-enter 340ms cubic-bezier\(0\.34, 1\.56, 0\.64, 1\) both,\s*mini-mode-enter-fade 220ms cubic-bezier\(0, 0, 0\.58, 1\) 40ms both/
    )
    expect(css).toMatch(
      /@keyframes mini-mode-enter\s*\{[\s\S]*?translate3d\(0, 8px, 0\) scale\(0\.88\)/
    )
    expect(css).toMatch(
      /\.mini-mode-leave\s*\{\s*animation:\s*mini-mode-leave 180ms cubic-bezier\(0\.4, 0, 1, 1\) both,\s*mini-mode-leave-fade 140ms cubic-bezier\(0, 0, 0\.58, 1\) both/
    )
    expect(css).toMatch(
      /@keyframes mini-mode-leave\s*\{[\s\S]*?translate3d\(0, -6px, 0\) scale\(0\.94\)/
    )
    expect(css).toMatch(
      /\.mode-enter-normal\s*\{\s*animation:\s*normal-mode-enter 340ms cubic-bezier\(0\.34, 1\.56, 0\.64, 1\) both,\s*normal-mode-enter-fade 260ms cubic-bezier\(0, 0, 0\.58, 1\) both/
    )
    expect(css).toMatch(
      /@keyframes normal-mode-enter\s*\{[\s\S]*?translate3d\(var\(--mini-shift-x, 0px\), var\(--mini-shift-y, 8px\), 0\) scale\(0\.985\)/
    )
    expect(css).toMatch(
      /\.mode-enter-normal\s*\{[\s\S]*?transform-origin:\s*var\(--mini-origin-x, 50%\) var\(--mini-origin-y, 50%\)/
    )
  })

  it('macOS 原生 Mini 路径提供主窗内容退场 / 弹性归位类，且透明度交给原生窗口', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(
      /\.native-mini-shell-out\s*\{\s*animation:\s*native-mini-shell-out 160ms cubic-bezier\(0, 0, 0\.58, 1\) both/
    )
    expect(css).toMatch(
      /@keyframes native-mini-shell-out\s*\{[\s\S]*?translate3d\(0, -6px, 0\) scale\(0\.97\)/
    )
    expect(css).toMatch(
      /\.mode-enter-native\s*\{\s*animation:\s*native-normal-mode-enter 340ms cubic-bezier\(0\.34, 1\.56, 0\.64, 1\) backwards/
    )
    expect(css).toMatch(
      /@keyframes native-normal-mode-enter\s*\{[\s\S]*?translate3d\(var\(--mini-shift-x, 0px\), var\(--mini-shift-y, 8px\), 0\) scale\(0\.985\)/
    )
    expect(css).toMatch(
      /\.mode-enter-native\s*\{[\s\S]*?transform-origin:\s*var\(--mini-origin-x, 50%\) var\(--mini-origin-y, 50%\)/
    )
    // 原生路径不应在 root 上叠 opacity，避免与 NSWindow alpha 双重衰减
    const nativeShellBlock = css.slice(css.indexOf('.native-mini-shell-out {'))
    expect(nativeShellBlock).not.toMatch(/opacity/)
  })

  it('开启「减少动态效果」时禁用全部新动效类', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    const reducedStart = css.lastIndexOf('@media (prefers-reduced-motion: reduce)')
    expect(reducedStart).toBeGreaterThan(-1)
    const reduced = css.slice(reducedStart)
    for (const className of [
      '.mode-fade-out',
      '.mini-mode-enter',
      '.mini-mode-leave',
      '.mode-enter-normal',
      '.native-mini-shell-out',
      '.mode-enter-native',
    ]) {
      expect(reduced).toContain(className)
    }
    expect(reduced).toMatch(/animation:\s*none !important/)

    const style2 = await readProjectFile('src/styles/lyrics/style2.css')
    expect(style2).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.native-mini-shell-out,\s*\.mode-enter-native,/
    )
  })

  it('前端延迟隐藏主窗口与 Rust / Swift 动效时长保持同一节奏', async () => {
    const hook = await readProjectFile('src/hooks/useNativeMini.ts')
    expect(hook).toMatch(/export const NATIVE_MINI_OUT_MS = 170/)
    expect(hook).toContain('native_mini_reveal_main')

    const transition = await readProjectFile('src/hooks/useMiniTransition.ts')
    expect(transition).toMatch(/export const MINI_SWAP_MS = 170/)

    const rust = await readProjectFile('src-tauri/src/native_mini.rs')
    expect(rust).toMatch(/const MAIN_FADEOUT_SECS: f64 = 0\.16;/)
    expect(rust).toMatch(/const MAIN_REVEAL_SECS: f64 = 0\.26;/)
    expect(rust).toContain('animate_main_window_alpha(ptr, 0.0, MAIN_FADEOUT_SECS, "easeOut")')
    expect(rust).toContain('pub async fn native_mini_reveal_main')
    expect(rust).toContain('animate_main_window_alpha')

    const mainRs = await readProjectFile('src-tauri/src/main.rs')
    expect(mainRs).toContain('native_mini::native_mini_reveal_main')

    const swift = await readProjectFile('src-tauri/native/macos/JlocalNativeMini.swift')
    expect(swift).toMatch(/kMiniEnterDuration: TimeInterval = 0\.34/)
    expect(swift).toMatch(/kMiniEnterStartScale: CGFloat = 0\.88/)
    expect(swift).toMatch(/kMiniEnterStartOffsetY: CGFloat = -8/)
    expect(swift).toMatch(/kMiniEnterFadeDelay: TimeInterval = 0\.04/)
    expect(swift).toMatch(/kMiniEnterFadeDuration: TimeInterval = 0\.22/)
    expect(swift).toMatch(/kMiniExitDuration: TimeInterval = 0\.18/)
    expect(swift).toMatch(/kMiniExitEndScale: CGFloat = 0\.94/)
    expect(swift).toMatch(/kMiniExitFadeDuration: TimeInterval = 0\.14/)
    expect(swift).toContain('x1: 0.34, y1: 1.56, x2: 0.64, y2: 1.0')
    expect(swift).toContain('fadeCurve: MiniMotionCurve? = nil')
    expect(swift).toContain('var totalDuration: TimeInterval')
    expect(swift).toContain('accessibilityDisplayShouldReduceMotion')
    expect(swift).toContain('invalidateShadow()')
  })

  it('Mini 退出时把两端屏幕坐标交给前端做方向性展开锚点', async () => {
    const swift = await readProjectFile('src-tauri/native/macos/JlocalNativeMini.swift')
    expect(swift).toContain('"miniFrame"')
    expect(swift).toContain('sendAction(\n            "exit"')
    const rust = await readProjectFile('src-tauri/src/native_mini.rs')
    expect(rust).toContain('static MAIN_FRAME: Mutex<Option<NSRect>>')
    expect(rust).toContain('"mainFrame"')
    expect(rust).toContain('fn frame_json(frame: NSRect)')
  })
})
