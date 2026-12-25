import { describe, it, expect } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做样式契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('EntityRail 选中弹跳动效降级（S2-14）', () => {
  it('默认保留选中弹性反馈动画', async () => {
    const css = await readProjectFile('src/styles/base/m3.css')
    expect(css).toMatch(
      /\.entity-rail-item-selection-pop\s*\{\s*animation:\s*entity-rail-select-pop\s+420ms/
    )
  })

  it('prefers-reduced-motion 下禁用选中弹跳动画', async () => {
    const css = await readProjectFile('src/styles/base/m3.css')
    const reducedStart = css.indexOf('@media (prefers-reduced-motion: reduce)')
    expect(reducedStart).toBeGreaterThan(-1)
    const reduced = css.slice(reducedStart, css.indexOf('html.low-performance', reducedStart))
    expect(reduced).toMatch(/\.entity-rail-item-selection-pop\s*\{\s*animation:\s*none;?\s*\}/)
  })

  it('低性能模式同样禁用选中弹跳动画', async () => {
    const css = await readProjectFile('src/styles/base/m3.css')
    const lowStart = css.indexOf('html.low-performance')
    expect(lowStart).toBeGreaterThan(-1)
    const low = css.slice(lowStart)
    expect(low).toMatch(
      /html\.low-performance\s+\.entity-rail-item-selection-pop\s*\{\s*animation:\s*none;?\s*\}/
    )
  })
})
