import { describe, expect, it } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('右键菜单 / 歌单浮层统一退场动效契约', () => {
  it('退场保持 150ms 收束淡出，并禁止关闭中的浮层继续命中', async () => {
    const animations = await readProjectFile('src/styles/base/animations.css')
    expect(animations).toMatch(/@keyframes overlay-pop-out\s*\{[\s\S]*?opacity:\s*0;/)
    expect(animations).toMatch(
      /\.animate-menu-in\[data-state='closing'\],\s*\.animate-card-in\[data-state='closing'\]\s*\{[\s\S]*?animation:\s*overlay-pop-out 150ms cubic-bezier\(0\.4, 0, 1, 1\) both;[\s\S]*?pointer-events:\s*none;/
    )
  })
})
