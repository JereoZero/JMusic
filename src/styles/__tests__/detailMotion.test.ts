import { describe, expect, it } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('专辑 / 歌手 / 歌单 列表 ↔ 二级详情动效契约', () => {
  it('列表淡出 / 返回淡入与详情方向性入场使用统一节奏', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(
      /\.detail-grid-stage\s*\{[\s\S]*?transition:\s*opacity 220ms var\(--md-ease-gravity\)/
    )
    expect(css).toMatch(
      /\.detail-grid-stage\.detail-grid-covered\s*\{[\s\S]*?opacity:\s*0;[\s\S]*?visibility:\s*hidden;[\s\S]*?opacity 130ms cubic-bezier\(0\.4, 0, 1, 1\),\s*visibility 0s linear 140ms/
    )
    expect(css).toMatch(
      /@keyframes detail-grid-return\s*\{[\s\S]*?opacity:\s*0\.55;[\s\S]*?translate3d\(0, 6px, 0\)/
    )
    expect(css).toMatch(
      /\.detail-grid-stage\.detail-grid-returning\s*\{\s*animation:\s*detail-grid-return 220ms var\(--md-ease-gravity\) backwards/
    )
    expect(css).toMatch(
      /@keyframes detail-pane-in\s*\{[\s\S]*?translate3d\(var\(--detail-enter-from-x, -18px\), 0, 0\)\s*scale\(var\(--detail-enter-scale, 1\)\)/
    )
    expect(css).toMatch(
      /\.detail-pane-enter\s*\{\s*animation:\s*detail-pane-in var\(--detail-enter-duration, 300ms\)\s*var\(--detail-enter-easing, var\(--md-ease-gravity\)\) backwards/
    )
  })

  it('共享封面覆盖层只动合成层属性，并保留减少动态效果与低性能降级', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(
      /\.detail-cover-morph\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?pointer-events:\s*none;[\s\S]*?transform-origin:\s*top left;[\s\S]*?contain:\s*layout style paint;/
    )
    expect(css).toMatch(/\.motion-cover-hidden\s*\{\s*opacity:\s*0 !important;/)
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.detail-pane-enter,\s*\.detail-grid-stage\.detail-grid-returning\s*\{\s*animation:\s*none !important;/
    )
    expect(css).toMatch(
      /html\.low-performance \.detail-grid-stage\s*\{[\s\S]*?transition:\s*opacity 120ms linear/
    )
    expect(css).toMatch(
      /html\.low-performance \.detail-pane-enter\s*\{\s*animation:\s*none !important;/
    )
  })
})
