import { describe, it, expect } from 'vitest'

async function readFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做静态契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('封面悬停缩放清晰度与稳定性', () => {
  it('封面外框改用设备像素对齐的布局尺寸缩放，不再用 scale 放大位图或强制提升合成层', async () => {
    const utilities = await readFile('src/styles/base/utilities.css')
    const start = utilities.indexOf('.crisp-cover-scale')
    expect(start).toBeGreaterThanOrEqual(0)
    const block = utilities.slice(start, utilities.indexOf('}', start) + 1)
    expect(block).toContain('width: var(--crisp-cover-size, 100%);')
    expect(block).toContain('height: var(--crisp-cover-size, 100%);')
    expect(block).toContain('transition:')
    expect(block).not.toMatch(/^\s*scale:/m)
    expect(block).not.toMatch(/scale\s+\d+ms/)
    expect(block).not.toContain('will-change')
    expect(utilities).not.toContain('.pb-btn-cover.dock-hover-scale')
    expect(utilities).not.toContain('will-change: scale;')

    const hook = await readFile('src/hooks/useCrispHoverCover.ts')
    expect(hook).toContain('window.devicePixelRatio')
    expect(hook).toContain('Math.round(size * dpr) / dpr')
    expect(hook).toContain('requestAnimationFrame')
    expect(hook).toContain("el.style.setProperty('--crisp-cover-size'")
    expect(hook).not.toContain('el.style.transform')
    expect(hook).not.toContain('scale(')
  })

  it('底栏封面与歌词退出封面都接入了清晰缩放 hook，并位于固定尺寸容器内', async () => {
    const playerBar = await readFile('src/components/PlayerBar.tsx')
    expect(playerBar).toContain('useCrispHoverCover<HTMLButtonElement>')
    expect(playerBar).toContain('hoverScale: 1.06, pressScale: 0.94')
    expect(playerBar).toContain('pb-btn pb-btn-cover crisp-cover-scale')
    expect(playerBar).not.toContain('pb-btn pb-btn-cover dock-hover-scale')
    expect(playerBar).toContain('pb-cover-frame flex h-12 w-12')

    const dock = await readFile('src/components/player/lyrics/LyricsDockControls.tsx')
    expect(dock).toContain('useCrispHoverCover<HTMLButtonElement>')
    expect(dock).toContain('hoverScale: 1.05')
    expect(dock).toContain('pressScale: 0.95')
    expect(dock).toContain('crisp-cover-scale')
    expect(dock).not.toContain('dock-hover-scale [--dock-hover-scale:1.05]')
    expect(dock).toContain('relative inline-flex flex-shrink-0 items-center justify-center')
  })

  it('左下歌曲信息按钮文字固定，背景层按全局 Dock 节奏独立缩放', async () => {
    const utilities = await readFile('src/styles/base/utilities.css')
    const start = utilities.indexOf('.pb-song-info {')
    expect(start).toBeGreaterThanOrEqual(0)
    const end = utilities.indexOf(
      '/* ============================================================\n   底栏控制键',
      start
    )
    const block = utilities.slice(start, end)
    expect(block).toContain('position: relative')
    expect(block).toContain('transform: scale(1);')
    expect(block).toContain('transform: scale(1.04);')
    expect(block).toContain('transform: scale(0.97);')
    expect(block).toContain('transform 560ms var(--md-ease-gravity)')
    expect(block).toContain('transform 260ms var(--md-ease-gravity)')
    expect(block).toContain('transform 100ms var(--md-ease-gravity)')

    const playerBar = await readFile('src/components/PlayerBar.tsx')
    expect(playerBar).toContain('pb-song-info flex h-16')
    expect(playerBar).not.toContain('MicVocal')
    expect(playerBar).toContain('pb-song-info-bg bg-white/[0.08]')
    expect(playerBar).not.toContain('active:scale-[0.985]')
    expect(playerBar).not.toContain('transition-[background-color,transform]')
  })
})
