import { describe, it, expect } from 'vitest'
import { readSource } from '../../test/readSource'

async function readStyle(relativePath: string): Promise<string> {
  return readSource(`src/styles/${relativePath}`)
}

describe('Tailwind CSS v4 迁移视觉兼容', () => {
  it('utilities 不放进 cascade layer，避免被 tokens.css 无 layer reset 压过', async () => {
    const css = await readStyle('tailwind.css')
    expect(css).toContain("@import 'tailwindcss/theme.css' layer(theme);")
    expect(css).toContain("@import 'tailwindcss/preflight.css' layer(base);")
    expect(css).toContain("@import 'tailwindcss/utilities.css' source(none);")
    expect(css).not.toMatch(/@import\s+['"]tailwindcss['"]/)
    expect(css).not.toMatch(/@import\s+['"]tailwindcss\/utilities\.css['"]\s+layer\(/)
  })

  it('保留 Tailwind 3 的默认边框色与按钮 pointer 光标', async () => {
    const css = await readStyle('tailwind.css')
    expect(css).toContain('border-color: var(--color-gray-200, currentColor);')
    expect(css).toContain('button:not(:disabled),')
    expect(css).toContain("[role='button']:not(:disabled)")
    expect(css).toContain('cursor: pointer;')
  })

  it('保留 Tailwind 3 的 placeholder 默认颜色（v4 默认改为文字色 50%）', async () => {
    const css = await readStyle('tailwind.css')
    expect(css).toContain('::placeholder')
    expect(css).toContain('color: var(--color-gray-400, #9ca3af);')
  })
})
