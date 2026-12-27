import { describe, it, expect } from 'vitest'

async function readBackgroundThemeCss(): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取 CSS 做静态契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/src/styles/background-theme.css`, 'utf8') as string
}

describe('macOS 交通灯胶囊表面主题对齐', () => {
  it('渐变 / 模糊主题下与侧栏共用半透明主题表面和模糊', async () => {
    const css = await readBackgroundThemeCss()
    const match = css.match(/\.main-bg-theme-shell\s+\[data-mac-traffic-pill\]\s*\{[\s\S]*?\}/)
    const block = match?.[0]
    expect(block).toContain(
      'background-color: color-mix(in srgb, var(--theme-surface-1, #111114) 52%, transparent) !important;'
    )
    expect(block).toContain('backdrop-filter: blur(24px) saturate(130%);')
  })

  it('液态玻璃质感开启时与侧栏共用染色层和更深的模糊', async () => {
    const css = await readBackgroundThemeCss()
    const block = css.match(/\.main-bg-glass-shell\s+\[data-mac-traffic-pill\]\s*\{[\s\S]*?\}/)?.[0]
    expect(block).toContain(
      'background-color: color-mix(in srgb, var(--theme-surface-1, #111114) 50%, transparent) !important;'
    )
    expect(block).toContain('backdrop-filter: blur(22px) saturate(136%) brightness(0.98);')
    expect(block).toContain('var(--primary-color) 8%')
  })
})
