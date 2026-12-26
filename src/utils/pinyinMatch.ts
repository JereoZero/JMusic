export interface SearchToken {
  /** 原始查询的规范化形式：转小写、去掉空格与标点（ü → v） */
  lower: string
  /** 去除所有空白后的紧凑形式 */
  compact: string
  /** 是否包含拉丁字母（只有拼音 / 英文才需要计算拼音形式） */
  hasLatin: boolean
}

export interface PreparedSearchQuery extends SearchToken {
  /** 按空白分词后的查询词，多关键词之间是 AND 关系 */
  tokens: SearchToken[]
}

/** 去掉空格与标点，用于匹配时忽略歌名里的空格和标点差异 */
function stripForMatch(value: string): string {
  return value.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')
}

/**
 * 规范化单段查询词。中英文都会做 NFD 去音调 + 小写 + 去空格标点；
 * `ü` 统一写成 `v`，避免用户输入 `lv` 搜不到「吕」。
 */
function prepareToken(term: string): SearchToken {
  const lower = term
    .toLowerCase()
    .replace(/ü/g, 'v')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
  const compact = stripForMatch(lower)
  return { lower, compact, hasLatin: /[a-z]/.test(compact) }
}

export function prepareSearchQuery(query: string): PreparedSearchQuery | null {
  const trimmed = query.trim()
  if (!trimmed) return null

  const tokens = trimmed
    .split(/[\s\u3000]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map(prepareToken)
    .filter((token) => token.lower.length > 0)

  if (tokens.length === 0) return null
  return { ...prepareToken(trimmed), tokens }
}

const cache = new Map<string, SearchToken[]>()

const MAX_CACHE_ENTRIES = 50000

type PinyinFn = (typeof import('pinyin-pro'))['pinyin']

let pinyinFn: PinyinFn | null = null
let pinyinLoadPromise: Promise<void> | null = null
let pinyinEngineVersion = 0
const pinyinEngineListeners = new Set<() => void>()

/** 拼音词典是否已加载；未加载时搜索自动降级为原文 / 英文子串匹配 */
export function isPinyinEngineReady(): boolean {
  return pinyinFn !== null
}

/** 拼音词典版本号：加载完成后递增，供 useSyncExternalStore 触发搜索重算 */
export function getPinyinEngineVersion(): number {
  return pinyinEngineVersion
}

export function subscribePinyinEngine(listener: () => void): () => void {
  pinyinEngineListeners.add(listener)
  return () => {
    pinyinEngineListeners.delete(listener)
  }
}

/**
 * 动态加载完整拼音词典。
 *
 * `pinyin-pro` 词典体积较大，改为按需异步加载，避免进入首屏包或首屏 modulepreload；
 * 加载失败时保持 Promise 可重试，搜索继续以原文 / 英文子串降级工作。
 */
export function loadPinyinEngine(): Promise<void> {
  if (pinyinFn) return Promise.resolve()
  if (!pinyinLoadPromise) {
    pinyinLoadPromise = import('pinyin-pro')
      .then(({ pinyin }) => {
        pinyinFn = pinyin
        // 丢弃词典加载前按降级路径可能写入的不完整缓存
        cache.clear()
        pinyinEngineVersion += 1
        for (const listener of [...pinyinEngineListeners]) listener()
      })
      .catch((error: unknown) => {
        pinyinLoadPromise = null
        throw error
      })
  }
  return pinyinLoadPromise
}

/**
 * 计算一段文本的全拼与首字母形式（带缓存）。
 * 返回值用于「原文子串」「全拼」「首字母」三类匹配。
 * 拼音词典尚未加载时只返回原文形式，且不写入缓存，待加载完成后重新计算。
 */
function getMatchForms(text: string): SearchToken[] {
  const cached = cache.get(text)
  if (cached) return cached

  const lower = text.toLowerCase().replace(/ü/g, 'v')
  const compact = stripForMatch(lower)
  const forms: SearchToken[] = [{ lower, compact, hasLatin: false }]

  if (/[\u4e00-\u9fff]/.test(text)) {
    if (!pinyinFn) return forms
    const pinyin = pinyinFn

    const full = pinyin(text, {
      toneType: 'none',
      type: 'array',
      v: true,
      nonZh: 'consecutive',
    })
      .join('')
      .toLowerCase()
    const compactFull = stripForMatch(full)
    if (compactFull && compactFull !== compact) {
      forms.push({ lower: full, compact: compactFull, hasLatin: false })
    }

    const initials = pinyin(text, {
      toneType: 'none',
      pattern: 'first',
      type: 'array',
      v: true,
      nonZh: 'consecutive',
    })
      .join('')
      .toLowerCase()
    const compactInitials = stripForMatch(initials)
    if (compactInitials && compactInitials !== compact && compactInitials !== compactFull) {
      forms.push({ lower: initials, compact: compactInitials, hasLatin: false })
    }
  }

  cache.set(text, forms)
  if (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  return forms
}

/** 对外暴露的全拼 / 首字母形式（紧凑、无音调、ü → v） */
export interface PinyinForms {
  full: string
  initials: string
}

export function getPinyinForms(text: string): PinyinForms {
  const forms = getMatchForms(text)
  const fallback = forms[0]?.compact ?? ''
  return {
    full: forms[1]?.compact ?? fallback,
    initials: forms[2]?.compact ?? forms[1]?.compact ?? fallback,
  }
}

/** 单个查询词是否命中一段文本 */
function tokenMatchesText(text: string, token: SearchToken): boolean {
  if (!text) return false
  const forms = getMatchForms(text)
  // 单个拉丁字母（如「song a」里的 a）按整词匹配，避免命中 Album 这类任意含字母的词
  if (token.hasLatin && token.compact.length === 1) {
    const escaped = token.compact.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const wordPattern = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`)
    return forms.some((form) => wordPattern.test(form.lower))
  }
  return forms.some(
    (form) =>
      form.lower.includes(token.lower) ||
      form.compact.includes(token.compact) ||
      // 兼容旧版：查询串去掉空格后的紧凑拼音（如 "qing tian" → "qingtian"）
      form.compact.includes(token.lower)
  )
}

/** 单个查询词是否命中文本（供高亮与单元测试使用） */
export function searchTokenMatchesText(text: string, token: SearchToken): boolean {
  return tokenMatchesText(text, token)
}

/**
 * 文本是否匹配完整查询。多关键词按 AND 处理：每个词都必须出现在文本中
 * （兼容「晴天 周杰伦」「qing tian」这类多词查询）。
 */
export function matchesSearchQuery(
  text: string | null | undefined,
  prepared: PreparedSearchQuery
): boolean {
  if (!text) return false
  return prepared.tokens.every((token) => tokenMatchesText(text, token))
}

/**
 * 多字段匹配：每个关键词都可以命中任意一个字段（AND 关系）。
 * 例如「周杰伦 晴天」可以分别命中歌手与歌名，而不是要求任一字段同时包含两个词。
 */
export function matchesSearchFields(
  fields: Array<string | null | undefined>,
  prepared: PreparedSearchQuery
): boolean {
  const validFields = fields.filter((field): field is string => Boolean(field))
  if (validFields.length === 0) return false
  return prepared.tokens.every((token) =>
    validFields.some((field) => tokenMatchesText(field, token))
  )
}

export interface HighlightRange {
  start: number
  end: number
}

/**
 * 计算文本中需要高亮的字符区间（用于搜索结果高亮）。
 *
 * - 原文能直接命中的关键词按实际字符位置高亮；
 * - 拼音 / 首字母命中的词无法映射回原字符，退化为整段轻量高亮，提示该字段命中了搜索；
 * - 所有区间合并去重，返回 [start, end) 半开区间。
 */
export function getHighlightRanges(text: string, query: string): HighlightRange[] {
  const prepared = prepareSearchQuery(query)
  if (!prepared || !text) return []

  const lowerText = text.toLowerCase()
  const ranges: HighlightRange[] = []
  let pinyinOnlyMatched = false

  for (const token of prepared.tokens) {
    let foundDirect = false
    if (token.lower) {
      let from = 0
      while (from <= lowerText.length - token.lower.length) {
        const idx = lowerText.indexOf(token.lower, from)
        if (idx < 0) break
        if (token.lower.length > 0) {
          ranges.push({ start: idx, end: idx + token.lower.length })
          foundDirect = true
        }
        from = idx + Math.max(1, token.lower.length)
      }
    }
    if (!foundDirect && tokenMatchesText(text, token)) {
      pinyinOnlyMatched = true
    }
  }

  if (ranges.length > 0) {
    ranges.sort((a, b) => a.start - b.start)
    const merged: HighlightRange[] = []
    for (const range of ranges) {
      const last = merged[merged.length - 1]
      if (last && range.start <= last.end) {
        last.end = Math.max(last.end, range.end)
      } else {
        merged.push({ ...range })
      }
    }
    return merged
  }

  return pinyinOnlyMatched ? [{ start: 0, end: text.length }] : []
}
