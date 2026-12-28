import { describe, it, expect } from 'vitest'

async function readText(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做静态契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

async function readWindowsMiniQueueCssBlock(): Promise<string> {
  const css = await readText('src/styles/base/base.css')
  const start = css.indexOf('html.platform-windows [data-mini-queue-panel]')
  expect(start).toBeGreaterThanOrEqual(0)
  const end = css.indexOf('/* mini 播放列表使用组件内自绘滚动条', start)
  expect(end).toBeGreaterThan(start)
  return css.slice(start, end)
}

describe('Windows Mini 队列卡片视觉契约', () => {
  it('使用自包含近实色深色卡片，不再用整窗 DWM 亚克力或无效的 backdrop-filter', async () => {
    const block = await readWindowsMiniQueueCssBlock()
    // 卡片表面是干净的中性近实色深底 + 轻微顶部高光；透明 WebView2 中半透明底会透出桌面文字
    expect(block).toContain('rgb(17, 17, 21) !important')
    expect(block).not.toMatch(/rgba\(14,\s*14,\s*17,\s*0\.86\)/)
    expect(block).toContain('rgba(255, 255, 255, 0.055)')
    expect(block).toContain('inset 0 1px 0 rgba(255, 255, 255, 0.08)')
    expect(block).not.toContain('radial-gradient')
    expect(block).not.toContain('color-mix(in srgb, var(--primary-color) 14%, transparent)')
    // 透明 WebView2 中 backdrop-filter 采样不到桌面，且整窗亚克力会把两卡片粘成一块
    expect(block).toContain('backdrop-filter: none !important;')
    expect(block).not.toMatch(/backdrop-filter:\s*blur\(/)
  })

  it('Windows 原生侧不再注册或开启队列整窗亚克力命令', async () => {
    const mainRs = await readText('src-tauri/src/main.rs')
    const windowHealthRs = await readText('src-tauri/src/window_health.rs')
    expect(mainRs).not.toContain('set_windows_mini_queue_blur')
    expect(windowHealthRs).not.toContain('set_windows_mini_queue_blur')
    expect(windowHealthRs).not.toContain('DWMSBT_TRANSIENTWINDOW')
    expect(windowHealthRs).toContain('ensure_windows_mini_system_backdrop_disabled')
  })
})
