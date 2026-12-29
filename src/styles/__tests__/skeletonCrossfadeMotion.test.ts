import { describe, expect, it } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('加载骨架屏到内容交叉淡入契约', () => {
  it('冷启动骨架屏浮层淡出、真实内容轻亮起，时长保持短促', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(/@keyframes skeleton-overlay-out\s*\{/)
    expect(css).toMatch(/@keyframes skeleton-content-in\s*\{/)
    expect(css).toMatch(
      /\.skeleton-crossfade-overlay\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?pointer-events:\s*none;[\s\S]*?animation:\s*skeleton-overlay-out 160ms ease-out both;/
    )
    expect(css).toMatch(
      /\.skeleton-crossfade-in\s*\{[\s\S]*?animation:\s*skeleton-content-in 160ms ease-out both;/
    )
    const hook = await readProjectFile('src/hooks/useSkeletonCrossfade.ts')
    expect(hook).toMatch(/export const SKELETON_CROSSFADE_MS = 160/)
    expect(hook).toMatch(/SKELETON_CROSSFADE_FALLBACK_MS = 600/)
    expect(hook).toMatch(/useLayoutEffect\(\(\) => \{/)
    expect(hook).toMatch(/window\.setTimeout\(/)
  })

  it('减少动态效果与低性能模式关闭骨架交叉淡入', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(
      /html\.low-performance \.skeleton-crossfade-overlay,\s*html\.low-performance \.skeleton-crossfade-in\s*\{[\s\S]*?animation:\s*none;/
    )
    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
    expect(reduced).toMatch(
      /\.skeleton-crossfade-overlay,\s*\.skeleton-crossfade-in,[\s\S]*?animation:\s*none !important;/
    )
  })

  it('歌曲列表与专辑/歌手网格共用交叉淡入，且骨架浮层不拦截点击', async () => {
    const songList = await readProjectFile('src/components/SongList.tsx')
    expect(songList).toMatch(/useSkeletonCrossfade\(\s*showSkeleton,\s*songs\.length > 0\s*\)/)
    expect(songList).toMatch(/skeletonLeaving && 'skeleton-crossfade-in'/)
    expect(songList).toMatch(/event\.animationName === 'skeleton-overlay-out'/)
    expect(songList).toMatch(
      /skeletonLeaving && \([\s\S]*?className="skeleton-crossfade-overlay"[\s\S]*?<SongListSkeleton/
    )

    const albumsPane = await readProjectFile('src/views/albums/AlbumsGridPane.tsx')
    expect(albumsPane).toMatch(
      /useSkeletonCrossfade\(\s*showGridSkeleton,\s*currentGridItems\.length > 0\s*\)/
    )
    expect(albumsPane).toMatch(/gridSkeletonLeaving && 'skeleton-crossfade-in'/)
    expect(albumsPane).toMatch(/event\.animationName === 'skeleton-overlay-out'/)
    expect(albumsPane).toMatch(
      /gridSkeletonLeaving && \([\s\S]*?className="skeleton-crossfade-overlay"[\s\S]*?<GridSkeleton \/>/
    )
  })
})
