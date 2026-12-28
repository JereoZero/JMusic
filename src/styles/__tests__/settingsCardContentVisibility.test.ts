import { describe, it, expect } from 'vitest'

async function readSettingsCss(): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取 CSS 做静态契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/src/styles/settings.css`, 'utf8') as string
}

describe('设置页卡片屏外渲染优化', () => {
  it('为 .setting-card 启用 content-visibility:auto 并配对 contain-intrinsic-size 估算值', async () => {
    const css = await readSettingsCss()
    expect(css).toMatch(
      /\.setting-card\s*\{\s*content-visibility:\s*auto;\s*contain-intrinsic-size:\s*auto 350px;\s*\}/
    )
  })
})
