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

  it('队列更多菜单、歌词菜单、主题色取色器与 Aura 兜底菜单统一接入退场 presence', async () => {
    const queueMore = await readProjectFile('src/components/player/QueueMoreMenu.tsx')
    expect(queueMore).toContain('useOverlayPresence(open ? true : null)')
    expect(queueMore).toContain("data-state={leaving ? 'closing' : 'open'}")
    expect(queueMore).toContain('animate-menu-in')

    const lyricsFont = await readProjectFile('src/components/player/LyricsFontMenu.tsx')
    expect(lyricsFont).toContain('useOverlayPresence(menu)')
    expect(lyricsFont).toContain("data-state={leaving ? 'closing' : 'open'}")
    expect(lyricsFont).toContain('visibleMenu.x')

    const themeColor = await readProjectFile('src/components/settings/ThemeColorSection.tsx')
    expect(themeColor).toContain('useOverlayPresence(freePickerOpen ? true : null)')
    expect(themeColor).toContain('useOverlayPresence(customPickerOpen ? true : null)')
    expect(themeColor).toContain("data-state={freePickerPresence.leaving ? 'closing' : 'open'}")
    expect(themeColor).toContain("data-state={customPickerPresence.leaving ? 'closing' : 'open'}")

    const auraMenu = await readProjectFile('src/aura/mini/AuraSongContextMenu.tsx')
    expect(auraMenu).toContain('useOverlayPresence(activeMenu)')
    expect(auraMenu).toContain('leaving={leaving}')
  })
})
