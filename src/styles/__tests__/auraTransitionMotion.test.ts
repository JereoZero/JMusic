import { describe, expect, it } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('Aura Mini ↔ 全屏歌词转场契约', () => {
  it('AuraRoot 接入转场舞台、方向锚点、Mini 蓄力与落位类名，并保留降级静态幕布', async () => {
    const root = await readProjectFile('src/aura/AuraRoot.tsx')
    expect(root).toContain("import AuraTransitionStage from './AuraTransitionStage'")
    expect(root).toContain('onExitMotion: handleExitMotion')
    expect(root).toMatch(/phase === 'mini-prelude' && 'aura-mini-launching'/)
    expect(root).toMatch(/phase === 'mini-reveal' && 'aura-mini-settling'/)
    expect(root).toContain('<AuraTransitionStage')
    expect(root).toContain('data-aura-transition-curtain')
    expect(root).toMatch(/shouldAnimateDetailMotion\(\)/)
    expect(root).toContain('coverDataUrl(startupCover)')
    expect(root).toContain('coverSrc={startupCoverSrc}')
  })

  it('袖卡落点读取歌词页真实封面几何（含暂停倾斜与弹性动画豁免）', async () => {
    const stage = await readProjectFile('src/aura/AuraTransitionStage.tsx')
    const motion = await readProjectFile('src/utils/auraTransitionMotion.ts')
    expect(stage).toContain('measureAuraLyricsCoverTarget')
    expect(stage).toContain('style={sleeve.style}')
    expect(motion).toContain('[data-lyrics-cover-art]')
    expect(motion).toContain('lg-cover-pop')
    expect(motion).toContain('borderTopLeftRadius')
  })

  it('LyricsView 的 Aura 退出直接交给外层编排，不再先内部淡出等待', async () => {
    const view = await readProjectFile('src/views/LyricsView.tsx')
    expect(view).toMatch(
      /const handleClose = useCallback\(\(\) => \{[\s\S]*?if \(directExitToClose\) \{\s*onClose\(\)\s*return\s*\}[\s\S]*?if \(closingRef\.current\) return/
    )
  })

  it('animations.css 提供封面袖卡/幕布/弹性落位过渡与 reduced-motion、低性能降级', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(/@keyframes aura-mini-launch\s*\{/)
    expect(css).toMatch(
      /\.aura-mini-launching \[data-mini-player-root\]\s*\{[\s\S]*?animation:\s*aura-mini-launch 70ms cubic-bezier\(0\.4, 0, 0\.2, 1\) both;/
    )
    expect(css).toMatch(
      /\.aura-mini-settling \[data-mini-player-root\]\s*\{[\s\S]*?animation:\s*aura-mini-settle 300ms cubic-bezier\(0\.34, 1\.56, 0\.64, 1\) both;/
    )
    expect(css).toMatch(
      /\[data-aura-transition-stage\]\[data-aura-stage-phase='lyrics-veil'\] \[data-aura-stage-wash\]\s*\{[\s\S]*?transition:\s*opacity 170ms/
    )
    expect(css).toMatch(
      /\[data-aura-transition-stage\]\[data-aura-stage-phase='lyrics-reveal'\] \[data-aura-stage-sleeve\]\s*\{[\s\S]*?opacity 180ms/
    )
    expect(css).toMatch(
      /\[data-aura-transition-stage\]\[data-aura-stage-phase='mini-reveal'\] \[data-aura-stage-sleeve\]\s*\{[\s\S]*?opacity 160ms ease-out,[\s\S]*?transform 300ms cubic-bezier\(0\.34, 1\.56, 0\.64, 1\)/
    )
    expect(css).toMatch(
      /@media \(max-width: 260px\), \(max-height: 260px\)\s*\{\s*\[data-aura-transition-stage\]\[data-aura-stage-phase='shrinking'\] \[data-aura-stage-sleeve\]\s*\{[\s\S]*?left: 50% !important;[\s\S]*?width: 100vmin !important;[\s\S]*?border-radius: 18px !important;/
    )
    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
    expect(reduced).toMatch(
      /\.aura-mini-launching \[data-mini-player-root\],[\s\S]*?animation:\s*none !important;/
    )
    expect(reduced).toMatch(
      /\[data-aura-transition-stage\] \[data-aura-stage-wash\],\s*\[data-aura-transition-stage\] \[data-aura-stage-sleeve\]\s*\{[\s\S]*?transition:\s*none !important;/
    )
    expect(css).toMatch(
      /html\.low-performance \.aura-mini-launching \[data-mini-player-root\],[\s\S]*?animation:\s*none !important;/
    )
  })
})
