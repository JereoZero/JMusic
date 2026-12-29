import { describe, it, expect } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做样式契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('封面播放触发器动效降级（S4-12）', () => {
  it('封面播放触发器由共享 CoverPlayButton 提供，两处详情均复用且不播放外扩色环', async () => {
    const entity = await readProjectFile('src/components/albums/EntityDetail.tsx')
    const playlist = await readProjectFile('src/components/playlist/PlaylistDetail.tsx')
    const coverPlayButton = await readProjectFile('src/components/player/CoverPlayButton.tsx')
    const css = await readProjectFile('src/styles/base/utilities.css')

    expect(coverPlayButton).toContain('play-cover-trigger')
    expect(coverPlayButton).toContain('play-cover-orb')
    expect(coverPlayButton).toContain('play-cover-scrim')
    expect(coverPlayButton).not.toContain('usePressFlash')
    expect(coverPlayButton).not.toContain("trigger('cover-play')")
    expect(coverPlayButton).not.toContain('flashStyle')
    expect(css).not.toContain('.play-cover-orb::after')
    expect(css).not.toContain('.play-cover-orb.is-flash-a::after')
    expect(css).not.toContain('.play-cover-orb.is-flash-b::after')

    for (const source of [entity, playlist]) {
      expect(source).toContain("import CoverPlayButton from '../player/CoverPlayButton'")
      expect(source).toContain('<CoverPlayButton')
      expect(source).not.toContain('play-cover-trigger')
      expect(source).not.toContain('flashStyle')
    }
  })

  it('底栏普通按钮悬停只缩放背景圆，不缩放按钮本体（图标保持固定）', async () => {
    const css = await readProjectFile('src/styles/base/utilities.css')
    const main = css.slice(0, css.indexOf('@media (prefers-reduced-motion: reduce)'))
    expect(main).not.toMatch(/\.pb-btn:hover\s*\{[^}]*transform\s*:/)
    expect(main).toMatch(/\.pb-btn:hover::before\s*\{[^}]*transform:\s*scale\(1\.16\)/)
    expect(main).toMatch(/\.pb-btn:active::before\s*\{[^}]*transform:\s*scale\(1\.06\)/)
  })

  it('reduced-motion 下覆盖父按钮 hover/active/focus 缩放与内圆 group-* 缩放', async () => {
    const css = await readProjectFile('src/styles/base/utilities.css')
    const reducedStart = css.indexOf('@media (prefers-reduced-motion: reduce)')
    const lowStart = css.indexOf('html.low-performance', reducedStart)
    expect(reducedStart).toBeGreaterThan(-1)
    expect(lowStart).toBeGreaterThan(reducedStart)
    const reduced = css.slice(reducedStart, lowStart)

    expect(reduced).toMatch(
      /\.pb-btn,\s*\.play-all-pill,\s*(?:\.play-all-pill-bg,\s*\.play-all-pill-bg::after,\s*)?\.play-cover-trigger,\s*\.play-cover-orb\s*\{[^}]*transition:\s*none/
    )
    for (const selector of [
      '.play-cover-trigger:hover',
      '.play-cover-trigger:active',
      '.play-cover-trigger:focus-visible',
      '.play-cover-trigger:hover .play-cover-orb',
      '.play-cover-trigger:focus-visible .play-cover-orb',
      '.play-cover-trigger:active .play-cover-orb',
    ]) {
      expect(reduced).toContain(selector)
    }
    expect(reduced).toContain('transform: none !important')
  })

  it('低性能模式同样关闭封面父按钮/内圆缩放与脉冲动画', async () => {
    const css = await readProjectFile('src/styles/base/utilities.css')
    const lowStart = css.indexOf('html.low-performance')
    expect(lowStart).toBeGreaterThan(-1)
    const low = css.slice(lowStart)

    for (const selector of [
      'html.low-performance .play-cover-trigger:hover',
      'html.low-performance .play-cover-trigger:active',
      'html.low-performance .play-cover-trigger:focus-visible',
      'html.low-performance .play-cover-trigger:hover .play-cover-orb',
      'html.low-performance .play-cover-trigger:focus-visible .play-cover-orb',
      'html.low-performance .play-cover-trigger:active .play-cover-orb',
    ]) {
      expect(low).toContain(selector)
    }
    expect(low).toContain('transform: none !important')
  })
})
