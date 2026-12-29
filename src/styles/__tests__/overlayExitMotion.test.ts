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

  it('全局搜索与歌曲属性弹窗共用遮罩淡入淡出与面板上浮收束规则', async () => {
    const animations = await readProjectFile('src/styles/base/animations.css')
    expect(animations).toMatch(
      /\.overlay-dialog-scrim-in\s*\{\s*animation:\s*overlay-scrim-in 180ms ease-out backwards;/
    )
    expect(animations).toMatch(
      /\.overlay-dialog-in\s*\{\s*animation:\s*overlay-dialog-in 300ms var\(--md-ease-gravity\) backwards;/
    )
    expect(animations).toMatch(
      /\.overlay-dialog-scrim-in\[data-state='closing'\]\s*\{[\s\S]*?animation:\s*overlay-scrim-out 150ms cubic-bezier\(0\.4, 0, 1, 1\) both;[\s\S]*?pointer-events:\s*none;/
    )
    expect(animations).toMatch(
      /\.overlay-dialog-scrim-in\[data-state='closing'\] \.overlay-dialog-in\s*\{[\s\S]*?animation:\s*overlay-dialog-sink 150ms cubic-bezier\(0\.4, 0, 1, 1\) both;/
    )
  })
})
