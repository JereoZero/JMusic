import { describe, it, expect } from 'vitest'
import { AURA_ENTRY_SCRIPT, rewriteHtmlEntryForAura } from '../htmlEntry'

const STANDARD_INDEX = `<!doctype html><html><body>
<script src="/startup-bootstrap.js"></script>
<script type="module" src="/src/main.tsx"></script>
</body></html>`

const STANDARD_STARTUP_MINI = `<!doctype html><html><body>
<script src="/startup-bootstrap.js"></script>
<script type="module" src="/src/startupMini.tsx"></script>
</body></html>`

describe('Aura HTML 入口改写', () => {
  it('Aura 模式把 index / startup-mini 的标准入口都换成 Aura 独立入口', () => {
    const index = rewriteHtmlEntryForAura(STANDARD_INDEX)
    const startupMini = rewriteHtmlEntryForAura(STANDARD_STARTUP_MINI)

    expect(index).toContain(`src="${AURA_ENTRY_SCRIPT}"`)
    expect(index).not.toContain('/src/main.tsx')
    expect(startupMini).toContain(`src="${AURA_ENTRY_SCRIPT}"`)
    expect(startupMini).not.toContain('/src/startupMini.tsx')
    expect(index).toContain('/startup-bootstrap.js')
    expect(startupMini).toContain('/startup-bootstrap.js')
  })

  it('没有标准入口脚本时保持原 HTML 不变', () => {
    const other = '<!doctype html><html><body><p>ok</p></body></html>'
    expect(rewriteHtmlEntryForAura(other)).toBe(other)
  })
})
