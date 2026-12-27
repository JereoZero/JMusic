import { describe, it, expect } from 'vitest'

async function readCss(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取 CSS 做静态契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('底栏左下角封面悬停稳定性', () => {
  it('使用克制的纯 scale 过渡，不再通过 Windows 宽高动画导致贴图逐帧重排抖动', async () => {
    const utilities = await readCss('src/styles/base/utilities.css')
    const start = utilities.indexOf('.pb-btn-cover.dock-hover-scale')
    expect(start).toBeGreaterThanOrEqual(0)
    const block = utilities.slice(start, utilities.indexOf('}', start) + 1)
    expect(block).toContain('--dock-hover-scale: 1.06;')
    expect(block).toContain('--dock-press-scale: 0.94;')
    expect(block).toContain('will-change: scale;')
    expect(block).toContain('scale 560ms var(--md-ease-gravity)')
    expect(utilities).not.toContain('width: 53.76px')
    expect(utilities).not.toContain('53.76')
    expect(utilities).not.toContain('height: 53.76px')
  })
})
