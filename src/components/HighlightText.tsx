import type { ReactNode } from 'react'
import { getHighlightRanges } from '../utils/pinyinMatch'

interface HighlightTextProps {
  text: string
  query?: string
  className?: string
}

/**
 * 搜索命中高亮：直接命中的片段按字符区间高亮；拼音 / 首字母命中无法映射回原字符时
 * 整段使用主题色浅底提示。无查询或未命中时零开销直接返回纯文本。
 */
export default function HighlightText({ text, query, className }: HighlightTextProps) {
  if (!query || !query.trim()) return <>{text}</>

  const ranges = getHighlightRanges(text, query)
  if (ranges.length === 0) return <>{text}</>

  const nodes: ReactNode[] = []
  let cursor = 0
  ranges.forEach((range, index) => {
    if (range.start > cursor) {
      nodes.push(text.slice(cursor, range.start))
    }
    nodes.push(
      <mark
        key={`${range.start}-${index}`}
        className="rounded-[3px] px-0.5 -mx-0.5 text-inherit"
        style={{ backgroundColor: 'var(--primary-container-strong)' }}
      >
        {text.slice(range.start, range.end)}
      </mark>
    )
    cursor = range.end
  })
  if (cursor < text.length) nodes.push(text.slice(cursor))

  return <span className={className}>{nodes}</span>
}
