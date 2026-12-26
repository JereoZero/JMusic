import { parse, type Rule } from 'postcss'
import { describe, expect, it } from 'vitest'

async function readTokensCss(): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做样式契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/src/styles/base/tokens.css`, 'utf8') as string
}

function isInLayer(rule: Rule): boolean {
  let parent: unknown = rule.parent
  while (parent) {
    const node = parent as { type?: string; name?: string; parent?: unknown }
    if (node.type === 'atrule' && node.name === 'layer') return true
    parent = node.parent
  }
  return false
}

describe('Tailwind v4 级联层重置保护', () => {
  it('全局 margin/padding 清零必须位于 @layer base，不能压过工具类', async () => {
    const root = parse(await readTokensCss(), { from: 'tokens.css' })
    const universalResets: Rule[] = []

    root.walkRules((rule) => {
      if (rule.selector.trim() !== '*') return
      const props = rule.nodes
        .filter((node) => node.type === 'decl')
        .map((node) => (node.type === 'decl' ? node.prop : ''))
      if (props.includes('margin') || props.includes('padding')) {
        universalResets.push(rule)
      }
    })

    expect(universalResets.length).toBeGreaterThan(0)
    expect(universalResets.every(isInLayer)).toBe(true)
  })
})
