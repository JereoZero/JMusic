import { describe, expect, it } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('分段控件 / 设置页签滑动指示器动效契约', () => {
  it('指示器用 280ms 重力缓动移动与改变宽度，低性能与减少动态效果时关闭过渡', async () => {
    const utilities = await readProjectFile('src/styles/base/utilities.css')
    expect(utilities).toMatch(/\.sliding-tab-indicator\s*\{[\s\S]*?position:\s*absolute;/)
    expect(utilities).toMatch(
      /\.sliding-tab-indicator\[data-ready='true'\][\s\S]*?transform 280ms var\(--md-ease-gravity-snap\)[\s\S]*?width 280ms var\(--md-ease-gravity-snap\)/
    )
    expect(utilities).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.sliding-tab-indicator\s*\{[\s\S]*?transition:\s*none !important;/
    )

    const performanceCss = await readProjectFile('src/styles/performance.css')
    expect(performanceCss).toMatch(
      /html\.low-performance \.sliding-tab-indicator\s*\{[\s\S]*?transition:\s*none !important;/
    )
  })
})
