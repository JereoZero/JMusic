import { describe, it, expect } from 'vitest'

async function readWindowsGlassBlock(): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取 CSS 做静态契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  const css = fs.readFileSync(`${cwd}/src/styles/background-theme.css`, 'utf8') as string
  const start = css.indexOf('Windows 按钮玻璃观感校准')
  const end = css.indexOf('模糊背景切歌', start)
  expect(start).toBeGreaterThanOrEqual(0)
  expect(end).toBeGreaterThan(start)
  return css.slice(start, end)
}

describe('Windows 按钮玻璃观感配置', () => {
  it('只作用于 Windows 的 main-bg-glass-shell，不修改 Mac 现有规则', async () => {
    const block = await readWindowsGlassBlock()
    expect(block).toContain('html.platform-windows.main-bg-glass-shell')
    expect(block).toContain('html.platform-windows .main-bg-glass-shell')
    // 新增段内不允许出现不带 platform-windows 限定的顶层玻璃壳选择器
    const selectorLines = block
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.endsWith(',') || line.endsWith('{'))
      .filter((line) => !line.startsWith('/*') && !line.startsWith('-'))
    expect(selectorLines.length).toBeGreaterThan(0)
    for (const line of selectorLines) {
      if (line.includes('main-bg-glass-shell')) {
        expect(line).toContain('html.platform-windows')
      }
    }
  })

  it('Windows 固定壳层不再重复 blur，并去掉整体压暗、降低填充不透明度', async () => {
    const block = await readWindowsGlassBlock()
    expect(block).toMatch(
      /html\.platform-windows\s+\.main-bg-glass-shell\[data-main-background-kind\]\s+\.sidebar-shell,\s*html\.platform-windows\s+\.main-bg-glass-shell\[data-main-background-kind\]\s+\[data-player-bar\]/
    )
    expect(block).toContain('backdrop-filter: saturate(190%) contrast(1.05) brightness(1.04);')
    expect(block).toContain(
      'background-color: color-mix(in srgb, var(--theme-surface-1, #111114) 34%, transparent) !important;'
    )
    expect(block).not.toContain('brightness(0.9)')
    expect(block).not.toContain('brightness(0.88)')
  })

  it('Windows 去掉悬停伪元素的嵌套模糊，并补齐高光与亮边', async () => {
    const block = await readWindowsGlassBlock()
    expect(block).toMatch(
      /html\.platform-windows\s+\.main-bg-glass-shell\s+\.m3-state:hover::before,\s*html\.platform-windows\s+\.main-bg-glass-shell\s+\.pb-btn:hover::before/
    )
    expect(block).toContain('backdrop-filter: none !important;')
    expect(block).toContain('inset 0 1px 0 rgba(255, 255, 255, 0.44)')
    expect(block).toContain('inset 0 0 0 1px rgba(255, 255, 255, 0.17)')
  })

  it('覆盖弹层、设置卡片、搜索框、正在播放与歌词顶部控制', async () => {
    const block = await readWindowsGlassBlock()
    expect(block).toContain('.theme-overlay')
    expect(block).toContain('.setting-card')
    expect(block).toContain('.view-search-surface')
    expect(block).toContain('.now-playing-button')
    expect(block).toContain('.lyrics-normal-top-controls')
    expect(block).toContain('.play-all-pill:not(:disabled)')
    expect(block).toContain('.pb-btn-play:not(:disabled)')
    expect(block).toContain(".sidebar-nav-item[aria-current='page']")
  })
})
