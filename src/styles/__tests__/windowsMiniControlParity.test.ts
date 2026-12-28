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

  it('普通控制键按专用类对齐 Mac 的 1.07 / 0.88 弹簧缩放与亮度反馈，中央播放键不位移', async () => {
    const css = await readText('src/styles/base/base.css')
    expect(css).toContain('html.platform-windows [data-mini-player-root] {')
    expect(css).toContain('--mini-control-spring: var(--md-ease-gravity-snap);')
    expect(css).toContain('@supports (transition-timing-function: linear(0, 1)) {')
    expect(css).toContain('--mini-control-spring: linear(')
    expect(css).toContain('html.platform-windows [data-mini-player-root] .mini-control-motion {')
    expect(css).toContain('    scale 512ms var(--mini-control-spring),\n    filter 160ms ease-out;')
    expect(css).toContain(
      'html.platform-windows [data-mini-player-root] .mini-control-motion:not(:disabled):hover {\n  scale: 1.07;'
    )
    expect(css).toContain(
      'html.platform-windows [data-mini-player-root] .mini-control-motion:not(:disabled):active {\n  scale: 0.88;'
    )
    expect(css).toContain('html.platform-windows [data-mini-player-root] .mini-static-btn {')
    expect(css).toContain(
      'html.platform-windows [data-mini-player-root] .mini-static-btn:not(:disabled):hover {\n  filter: brightness(1.05);'
    )
    expect(css).toContain(
      'html.platform-windows [data-mini-player-root] .mini-static-btn:not(:disabled):active {\n  filter: brightness(0.96);'
    )
    expect(css).toContain(
      "html.platform-windows [data-mini-player-root] [data-mini-control='return']:not(:disabled):hover {\n  filter: brightness(1.05);"
    )
    expect(css).toContain(
      "html.platform-windows [data-mini-player-root] [data-mini-control='return']:not(:disabled):active {\n  filter: brightness(0.96);"
    )
    expect(css).toContain(
      'html.platform-windows [data-mini-player-root] .group\\/btn:hover .mini-control-icon {\n  filter: brightness(1.05) drop-shadow(0 1px 2px rgba(0, 0, 0, 0.42));'
    )
    expect(css).toContain(
      'html.platform-windows [data-mini-player-root] .group\\/btn:active .mini-control-icon {\n  filter: brightness(0.96) drop-shadow(0 1px 2px rgba(0, 0, 0, 0.42));'
    )
    expect(css).toContain(
      'html.platform-windows [data-mini-player-root] .group\\/btn:hover [data-mini-hover-glass] {\n  filter: brightness(1.05);'
    )
    expect(css).toContain(
      'html.platform-windows [data-mini-player-root] .group\\/btn:active [data-mini-hover-glass] {\n  filter: brightness(0.96);'
    )
  })

  it('Windows 控制键改用单层深色半透明 CSS 玻璃，亮底封面标题加轻投影', async () => {
    const css = await readText('src/styles/base/base.css')
    expect(css).toContain(
      "html.platform-windows [data-mini-player-root] [data-mini-control='pause'],"
    )
    expect(css).toContain(
      "html.platform-windows [data-mini-player-root] [data-mini-control='return'],"
    )
    expect(css).toContain('html.platform-windows [data-mini-player-root] [data-mini-hover-glass] {')
    expect(css).toContain('background: rgba(20, 20, 24, 0.42);')
    expect(css).toContain('backdrop-filter: blur(18px) saturate(1.45) brightness(0.92);')
    expect(css).toContain('inset 0 0 0 1px rgba(255, 255, 255, 0.14),')
    expect(css).toContain('inset 0 1px 0 rgba(255, 255, 255, 0.2);')
    expect(css).toContain('html.platform-windows [data-mini-player-root] [data-mini-title-area] {')
    expect(css).toContain('text-shadow:')
  })

  it('队列卡片与标题提示具备与 Mac 原生 Mini 对齐的淡入节奏', async () => {
    const css = await readText('src/styles/base/base.css')
    expect(css).toContain('@keyframes mini-queue-panel-in')
    expect(css).toContain('@keyframes mini-hint-fade-in')
    expect(css).toContain('animation: mini-queue-panel-in 200ms ease-out')
    expect(css).toContain('animation: mini-hint-fade-in 160ms ease-out')
  })
})
