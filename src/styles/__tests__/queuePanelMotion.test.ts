import { describe, expect, it } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('播放队列项增删与筛选切换动效契约', () => {
  it('筛选结果切换用容器淡入上移，删除行用轻量浮层退场', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(/@keyframes queue-list-swap-in\s*\{/)
    expect(css).toMatch(
      /\.queue-list-swap\s*\{[\s\S]*?animation:\s*queue-list-swap-in 180ms var\(--md-ease-gravity\) backwards;/
    )
    expect(css).toMatch(/@keyframes queue-row-remove-out\s*\{/)
    expect(css).toMatch(
      /\.queue-row-ghost\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?pointer-events:\s*none;[\s\S]*?animation:\s*queue-row-remove-out 150ms cubic-bezier\(0\.4, 0, 1, 1\) both;/
    )
    expect(css).toMatch(/@keyframes queue-empty-state-in\s*\{/)
    expect(css).toMatch(
      /\.queue-empty-state-in\s*\{[\s\S]*?animation:\s*queue-empty-state-in 180ms var\(--md-ease-gravity\) backwards;/
    )
  })

  it('减少动态效果与低性能模式关闭队列过渡', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
    expect(reduced).toMatch(
      /\.queue-list-swap,[\s\S]*?\.queue-row-ghost,[\s\S]*?\.queue-empty-state-in,[\s\S]*?animation:\s*none !important;/
    )
    expect(css).toMatch(
      /html\.low-performance \.queue-list-swap,[\s\S]*?html\.low-performance \.queue-row-ghost,[\s\S]*?html\.low-performance \.queue-empty-state-in\s*\{[\s\S]*?animation:\s*none;/
    )
  })

  it('队列行位移使用一次性 WAAPI 补间，删除不阻塞虚拟列表重排', async () => {
    const source = await readProjectFile('src/components/player/QueuePanel.tsx')
    expect(source).toMatch(/function buildQueueRowKeys/)
    expect(source).toMatch(/useLayoutEffect\(\(\) => \{/)
    expect(source).toMatch(/row\.animate\(\[from, to\],/)
    expect(source).toMatch(/animation\.addEventListener\('finish', \(\) => animation\.cancel\(\)/)
    expect(source).toMatch(/spawnQueueRowGhost\(row\)/)
    expect(source).toMatch(/const spawnQueueRowGhosts = useCallback/)
    expect(source).toMatch(/spawnQueueRowGhosts\(\(index\) => index > current\)/)
    expect(source).toMatch(/spawnQueueRowGhosts\(\(index\) => index !== current\)/)
    expect(source).toMatch(/spawnQueueRowGhosts\(\(\) => true\)/)
    expect(source).toMatch(/queue-empty-state-in/)
    expect(source).toMatch(/key=\{normalizedFilter\}/)
  })
})
