import { describe, it, expect, vi } from 'vitest'

describe('pinyinMatch 按需加载', () => {
  it('词典未加载时保持原文 / 英文降级匹配，加载后启用拼音并通知订阅者', async () => {
    vi.resetModules()
    const mod = await import('../pinyinMatch')

    expect(mod.isPinyinEngineReady()).toBe(false)
    const pinyinQuery = mod.prepareSearchQuery('qingtian')!
    expect(mod.matchesSearchQuery('晴天', pinyinQuery)).toBe(false)
    expect(mod.matchesSearchQuery('晴天', mod.prepareSearchQuery('晴天')!)).toBe(true)
    expect(mod.matchesSearchQuery('Hello World', mod.prepareSearchQuery('hello')!)).toBe(true)

    const listener = vi.fn()
    const unsubscribe = mod.subscribePinyinEngine(listener)
    const versionBefore = mod.getPinyinEngineVersion()
    const first = mod.loadPinyinEngine()
    expect(mod.loadPinyinEngine()).toBe(first)
    await first

    expect(mod.isPinyinEngineReady()).toBe(true)
    expect(mod.getPinyinEngineVersion()).toBe(versionBefore + 1)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(mod.matchesSearchQuery('晴天', pinyinQuery)).toBe(true)
    expect(mod.matchesSearchQuery('晴天', mod.prepareSearchQuery('qt')!)).toBe(true)
    expect(mod.matchesSearchQuery('旅行', mod.prepareSearchQuery('lvxing')!)).toBe(true)

    unsubscribe()
  })
})
