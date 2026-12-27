import { describe, it, expect } from 'vitest'

async function readText(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做静态契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('Windows Mini 右键弹窗视觉契约', () => {
  it('透明窗口由 CSS 自绘圆角面板，不启用会铺满整窗的 DWM Acrylic 或无效 backdrop-filter', async () => {
    const css = await readText('src/styles/mini-popup.css')
    const miniPopupTs = await readText('src/utils/miniPopup.ts')
    expect(css).not.toMatch(/-webkit-backdrop-filter:\s*blur\(/)
    expect(css).not.toMatch(/backdrop-filter:\s*blur\(/)
    expect(css).toContain('color-mix(in srgb, var(--primary-color) 14%, transparent)')
    expect(miniPopupTs).not.toContain('windowEffects')
    expect(miniPopupTs).not.toContain('Effect.Acrylic')
  })

  it('Rust 侧不再注册或执行弹窗整窗亚克力与 SetWindowRgn 命令', async () => {
    const mainRs = await readText('src-tauri/src/main.rs')
    const windowHealthRs = await readText('src-tauri/src/window_health.rs')
    expect(mainRs).not.toContain('set_mini_popup_glass_region')
    expect(windowHealthRs).not.toContain('set_mini_popup_glass_region')
    expect(windowHealthRs).not.toContain('set_windows_popup_glass_region')
  })
})
