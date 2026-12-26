import { describe, it, expect, beforeAll } from 'vitest'
import {
  getHighlightRanges,
  getPinyinForms,
  matchesSearchFields,
  matchesSearchQuery,
  prepareSearchQuery,
  loadPinyinEngine,
} from '../pinyinMatch'

beforeAll(async () => {
  await loadPinyinEngine()
})

function matches(text: string, query: string): boolean {
  const prepared = prepareSearchQuery(query)
  return prepared ? matchesSearchQuery(text, prepared) : true
}

describe('pinyinMatch', () => {
  it('全拼与首字母匹配中文', () => {
    expect(matches('晴天', 'qingtian')).toBe(true)
    expect(matches('晴天', 'qing tian')).toBe(true)
    expect(matches('晴天', 'QT')).toBe(true)
    expect(matches('晴天', 'qt')).toBe(true)
    expect(matches('周杰伦', 'zhoujielun')).toBe(true)
    expect(matches('周杰伦', 'zjl')).toBe(true)
    expect(matches('叶惠美', 'yhm')).toBe(true)
    expect(matches('晴天', 'xiatian')).toBe(false)
  })

  it('保留原有中文与英文子串匹配', () => {
    expect(matches('晴天', '晴天')).toBe(true)
    expect(matches('周杰伦', '周')).toBe(true)
    expect(matches('Hello World', 'hello')).toBe(true)
    expect(matches('Hello World', 'LO WO')).toBe(true)
    expect(matches('Hello World', '不存在的')).toBe(false)
  })

  it('支持中英混排与标点', () => {
    expect(matches('F.I.R. 飞儿乐团', 'fir')).toBe(true)
    expect(matches('F.I.R. 飞儿乐团', 'feieryuetuan')).toBe(true)
    expect(matches('F.I.R. 飞儿乐团', 'feyt')).toBe(true)
    expect(matches('周杰伦 Jay', 'zhoujielun')).toBe(true)
    expect(matches('周杰伦 Jay', 'zjl')).toBe(true)
    expect(matches('周杰伦 Jay', 'jay')).toBe(true)
  })

  it('ü 同时兼容 v 输入', () => {
    expect(getPinyinForms('旅行').full).toBe('lvxing')
    expect(matches('旅行', 'lvxing')).toBe(true)
    expect(matches('旅行', 'lüxing')).toBe(true)
    expect(matches('旅行', 'lx')).toBe(true)
  })

  it('空文本与空查询处理正确', () => {
    expect(prepareSearchQuery('   ')).toBeNull()
    const prepared = prepareSearchQuery('qingtian')!
    expect(matchesSearchQuery(null, prepared)).toBe(false)
    expect(matchesSearchQuery('', prepared)).toBe(false)
  })
})

describe('pinyinMatch 多关键词与高亮', () => {
  it('多关键词按 AND 跨字段匹配', () => {
    const prepared = prepareSearchQuery('周杰伦 晴天')!
    expect(matchesSearchFields(['晴天', '周杰伦', '叶惠美'], prepared)).toBe(true)
    expect(matchesSearchFields(['晴天', '其他人', '叶惠美'], prepared)).toBe(false)
  })

  it('直接命中返回字符区间，多个关键词合并', () => {
    expect(getHighlightRanges('Hello World', 'hello')).toEqual([{ start: 0, end: 5 }])
    expect(getHighlightRanges('周杰伦 - 晴天', '周杰伦 晴天')).toEqual([
      { start: 0, end: 3 },
      { start: 6, end: 8 },
    ])
    expect(getHighlightRanges('晴天', '')).toEqual([])
  })

  it('仅拼音命中时整段轻量高亮', () => {
    expect(getHighlightRanges('晴天', 'qt')).toEqual([{ start: 0, end: 2 }])
  })
})
