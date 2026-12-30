import { describe, expect, it } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('歌曲列表 / 封面网格移除动效契约', () => {
  it('移除行与移除卡片各有原位退场浮层动画', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(/@keyframes song-row-remove-out\s*\{/)
    expect(css).toMatch(
      /\.song-row-remove-ghost-inner\s*\{[\s\S]*?animation:\s*song-row-remove-out 170ms cubic-bezier\(0\.4, 0, 1, 1\) both;/
    )
    expect(css).toMatch(/@keyframes grid-card-remove-out\s*\{/)
    expect(css).toMatch(
      /\.grid-card-remove-ghost-inner\s*\{[\s\S]*?animation:\s*grid-card-remove-out 170ms cubic-bezier\(0\.4, 0, 1, 1\) both;/
    )
  })

  it('新动效不污染 macOS 原生 Mini 的无 opacity 尾部规则段', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    const nativeMiniTail = css.slice(css.indexOf('.native-mini-shell-out {'))
    expect(nativeMiniTail).not.toMatch(/opacity/)
    expect(css).toMatch(
      /html\.low-performance \.song-row-remove-ghost-inner,\s*html\.low-performance \.grid-card-remove-ghost-inner\s*\{[\s\S]*?animation:\s*none;/
    )
    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
    expect(reduced).toMatch(
      /\.song-row-remove-ghost-inner,\s*\.grid-card-remove-ghost-inner,[\s\S]*?animation:\s*none !important;/
    )
  })

  it('歌曲列表与封面网格用一次性 WAAPI FLIP 重排，并跳过低性能/减少动态效果', async () => {
    const songList = await readProjectFile('src/components/SongList.tsx')
    expect(songList).toMatch(/data-song-row-key=\{song\.path\}/)
    expect(songList).toMatch(/data-song-removal-ghost/)
    expect(songList).toMatch(/song-row-remove-ghost-inner/)
    expect(songList).toMatch(/row\.animate\(/)
    expect(songList).toMatch(/duration:\s*180/)

    const grid = await readProjectFile('src/components/VirtualCoverGrid.tsx')
    expect(grid).toMatch(/data-grid-key=\{key\}/)
    expect(grid).toMatch(/data-grid-removal-ghost/)
    expect(grid).toMatch(/grid-card-remove-ghost-inner/)
    expect(grid).toMatch(/el\.animate\(/)
    expect(grid).toMatch(/duration:\s*200/)
  })
})
