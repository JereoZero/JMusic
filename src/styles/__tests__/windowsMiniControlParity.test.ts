import { describe, it, expect } from 'vitest'

async function readText(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做静态契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('Windows Mini 控制键图标阴影契约', () => {
  it('未悬停时使用双层暗色投影，悬停出现玻璃圆后收成单层轻投影', async () => {
    const css = await readText('src/styles/base/base.css')
    expect(css).toContain('[data-mini-hover-layer] .mini-control-icon {')
    expect(css).toContain(
      'drop-shadow(0 1px 1.5px rgba(0, 0, 0, 0.72)) drop-shadow(0 1px 5px rgba(0, 0, 0, 0.38))'
    )
    expect(css).toContain('[data-mini-hover-layer] .group\\/btn:hover .mini-control-icon {')
    expect(css).toContain('drop-shadow(0 1px 2px rgba(0, 0, 0, 0.42))')
    expect(css).toContain('[data-mini-hover-layer] .mini-control-icon-glass {')
  })

  it('队列卡片与标题提示具备与 Mac 原生 Mini 对齐的淡入节奏', async () => {
    const css = await readText('src/styles/base/base.css')
    expect(css).toContain('@keyframes mini-queue-panel-in')
    expect(css).toContain('@keyframes mini-hint-fade-in')
    expect(css).toContain('animation: mini-queue-panel-in 200ms ease-out')
    expect(css).toContain('animation: mini-hint-fade-in 160ms ease-out')
  })
})
