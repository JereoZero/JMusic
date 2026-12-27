import { describe, it, expect } from 'vitest'

async function readBackgroundThemeCss(): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取 CSS 做静态契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/src/styles/background-theme.css`, 'utf8') as string
}

async function readPerformanceCss(): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取 CSS 做静态契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/src/styles/performance.css`, 'utf8') as string
}

describe('低性能 / 降低透明度下的液态玻璃背景降载', () => {
  it('关闭 .main-glass-tint 的全屏 backdrop blur，避免叠在已模糊底图上重复模糊', async () => {
    const css = await readBackgroundThemeCss()
    const match = css.match(
      /html\.low-performance\s+\.main-glass-tint[\s\S]*?\{\s*-webkit-backdrop-filter:\s*none;\s*backdrop-filter:\s*none;\s*\}/
    )
    expect(match).not.toBeNull()
  })

  it('低性能模式仍保留 .main-glass-art 的低半径模糊降级', async () => {
    const css = await readBackgroundThemeCss()
    expect(css).toMatch(
      /html\.low-performance\s+\.main-glass-art,\s*html\[data-window-inactive='true'\]\s+\.main-glass-art\s*\{\s*filter:\s*blur\(26px\)/
    )
  })

  it('低性能规则不再给悬停伪元素重新引入模糊（避免覆盖 Windows 的 backdrop-filter: none）', async () => {
    const css = await readPerformanceCss()
    expect(css).not.toContain('.m3-state:hover::before')
    expect(css).not.toContain('.pb-btn:hover::before')
    // 搜索框仍保留低半径模糊降载
    expect(css).toContain('html.low-performance .main-bg-theme-shell .view-search-surface')
    expect(css).toContain('html.low-performance .main-bg-glass-shell .view-search-surface')
  })
})
