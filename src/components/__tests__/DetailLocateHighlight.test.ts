import { describe, it, expect } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做样式契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('「正在播放」定位高亮视觉', () => {
  it('「正在播放」定位高亮不绘制硬描边框，只保留柔和背景呼吸', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    const start = css.indexOf('@keyframes song-locate-pulse-a')
    const end = css.indexOf('.song-locate-pulse {', start)
    const keyframes = css.slice(start, end)
    expect(keyframes.length).toBeGreaterThan(0)
    expect(keyframes).not.toContain('box-shadow')
    expect(keyframes).toContain('background-color')
    expect(keyframes).toContain('song-locate-pulse-b')
  })

  it('正在播放的歌曲行不再叠加常驻描边外框，改用主色底区分', async () => {
    const item = await readProjectFile('src/components/SongItem.tsx')
    expect(item).not.toContain('ring-1 ring-inset ring-white/15')
    expect(item).toContain("isLocateTarget && cn('song-locate-pulse'")
  })
})
