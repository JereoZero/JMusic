import { parse, type Rule } from 'postcss'
import { describe, expect, it } from 'vitest'
import { readSource } from '../../test/readSource'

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
    const root = parse(await readSource('src/styles/base/tokens.css'), { from: 'tokens.css' })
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
