#!/usr/bin/env node
/**
 * 校验 GitHub Actions 工作流 YAML 合法性与基础结构完整性。
 *
 * 零 npm 依赖的跨平台 Node 入口：实现 GitHub Actions 常用 YAML 子集解析，
 * 覆盖映射、序列、块标量（| / >）、行内数组与注释，供 Windows / macOS / CI 共用。
 * 替代原 Ruby Psych 入口，避免 Windows 默认开发机缺少 bash / Ruby 时阻塞 check:all。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDir, '..')
const workflowDir = path.join(projectRoot, '.github', 'workflows')

class YamlSyntaxError extends Error {
  constructor(message, lineNo) {
    super(lineNo ? `第 ${lineNo} 行：${message}` : message)
    this.name = 'YamlSyntaxError'
  }
}

function stripTrailingComment(line) {
  let quote = null
  let escaped = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (quote) {
      if (quote === '"' && ch === '\\' && !escaped) {
        escaped = true
        continue
      }
      if (ch === quote && !escaped) quote = null
      escaped = false
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i)
    }
  }
  return line
}

function splitKeyValue(text, lineNo) {
  let quote = null
  let escaped = false
  let bracket = 0
  let brace = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      if (quote === '"' && ch === '\\' && !escaped) {
        escaped = true
        continue
      }
      if (ch === quote && !escaped) quote = null
      escaped = false
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '[') bracket += 1
    else if (ch === ']') bracket -= 1
    else if (ch === '{') brace += 1
    else if (ch === '}') brace -= 1
    else if (ch === ':' && bracket === 0 && brace === 0) {
      const next = text[i + 1]
      if (next === undefined || /\s/.test(next)) {
        return { key: text.slice(0, i).trim(), value: text.slice(i + 1).trim() }
      }
    }
  }
  throw new YamlSyntaxError(`无法解析映射项：${text}`, lineNo)
}

function assertPlainScalarSafe(raw, lineNo) {
  const text = raw.trim()
  const isQuoted =
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  if (isQuoted || text.startsWith('[') || text.startsWith('{')) return
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === ':' && (i + 1 === text.length || /\s/.test(text[i + 1]))) {
      throw new YamlSyntaxError(`未加引号的标量中包含 ": "，请用引号包裹：${text}`, lineNo)
    }
  }
}

function parseScalar(raw) {
  const text = raw.trim()
  if (text === '' || text === '~' || /^(?:null|Null|NULL)$/.test(text)) return null
  if (text.startsWith('"') && text.endsWith('"')) {
    try {
      return JSON.parse(text)
    } catch {
      return text.slice(1, -1)
    }
  }
  if (text.startsWith("'") && text.endsWith("'")) {
    return text.slice(1, -1).replace(/''/g, "'")
  }
  if (text.startsWith('[') && text.endsWith(']')) {
    const inner = text.slice(1, -1).trim()
    if (!inner) return []
    return splitFlowItems(inner).map((item) => parseScalar(item))
  }
  if (text.startsWith('{') && text.endsWith('}')) {
    const inner = text.slice(1, -1).trim()
    if (!inner) return {}
    const result = {}
    for (const item of splitFlowItems(inner)) {
      const { key, value } = splitKeyValue(item)
      result[unquoteKey(key)] = parseScalar(value)
    }
    return result
  }
  return text
}

function splitFlowItems(text) {
  const items = []
  let current = ''
  let quote = null
  let escaped = false
  let bracket = 0
  let brace = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      current += ch
      if (quote === '"' && ch === '\\' && !escaped) {
        escaped = true
        continue
      }
      if (ch === quote && !escaped) quote = null
      escaped = false
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      current += ch
      continue
    }
    if (ch === '[') bracket += 1
    else if (ch === ']') bracket -= 1
    else if (ch === '{') brace += 1
    else if (ch === '}') brace -= 1
    if (ch === ',' && bracket === 0 && brace === 0) {
      items.push(current.trim())
      current = ''
      continue
    }
    current += ch
  }
  if (current.trim()) items.push(current.trim())
  return items
}

function unquoteKey(key) {
  const text = key.trim()
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    return text.slice(1, -1)
  }
  return text
}

function parseWorkflowYaml(source) {
  const rawLines = source.split(/\r?\n/)
  let index = 0

  function lineIndent(line) {
    const match = /^[ \t]*/.exec(line)
    const prefix = match ? match[0] : ''
    if (prefix.includes('\t')) {
      throw new YamlSyntaxError('缩进不能使用 Tab', index + 1)
    }
    return prefix.length
  }

  function skipIgnorable() {
    while (index < rawLines.length) {
      const stripped = stripTrailingComment(rawLines[index])
      if (stripped.trim() === '' || stripped.trim() === '---' || stripped.trim() === '...') {
        index += 1
        continue
      }
      break
    }
  }

  function peekLine() {
    skipIgnorable()
    if (index >= rawLines.length) return null
    const raw = rawLines[index]
    const withoutComment = stripTrailingComment(raw)
    const indent = lineIndent(withoutComment)
    const content = withoutComment.slice(indent)
    return { raw, content, indent, lineNo: index + 1 }
  }

  function isBlockScalarHeader(value) {
    return /^[|>][+-]?\d*$/.test(value) || /^[|>]\d*[+-]?$/.test(value)
  }

  function consumeBlockScalar(parentIndent) {
    const collected = []
    let blockIndent = null
    while (index < rawLines.length) {
      const raw = rawLines[index]
      if (raw.trim() === '') {
        collected.push('')
        index += 1
        continue
      }
      const indentMatch = /^[ \t]*/.exec(raw)
      const indent = indentMatch ? indentMatch[0].length : 0
      if (indent <= parentIndent) break
      if (blockIndent === null) blockIndent = indent
      collected.push(raw.slice(Math.min(blockIndent, indent)))
      index += 1
    }
    return collected.join('\n')
  }

  function parseValue(rawValue, parentIndent, lineNo) {
    const value = rawValue.trim()
    if (value === '') {
      const next = peekLine()
      if (!next || next.indent <= parentIndent) return null
      return parseBlock(next.indent)
    }
    if (isBlockScalarHeader(value)) {
      return consumeBlockScalar(parentIndent)
    }
    assertPlainScalarSafe(value, lineNo)
    return parseScalar(value)
  }

  function parseMap(indent, initialEntries = []) {
    const result = {}
    for (const [key, value] of initialEntries) result[key] = value
    while (true) {
      const line = peekLine()
      if (!line) break
      if (line.indent < indent) break
      if (line.indent > indent) {
        throw new YamlSyntaxError(`缩进层级无法匹配：${line.content}`, line.lineNo)
      }
      if (line.content.startsWith('- ') || line.content === '-') break
      const { key, value } = splitKeyValue(line.content, line.lineNo)
      if (!key) throw new YamlSyntaxError('映射键为空', line.lineNo)
      index += 1
      result[unquoteKey(key)] = parseValue(value, indent, line.lineNo)
    }
    return result
  }

  function parseSequence(indent) {
    const result = []
    while (true) {
      const line = peekLine()
      if (!line) break
      if (line.indent < indent) break
      if (line.indent > indent) {
        throw new YamlSyntaxError(`序列缩进层级无法匹配：${line.content}`, line.lineNo)
      }
      if (!(line.content === '-' || line.content.startsWith('- '))) break
      const rest = line.content === '-' ? '' : line.content.slice(2).trim()
      index += 1
      if (rest === '') {
        const next = peekLine()
        result.push(next && next.indent > indent ? parseBlock(next.indent) : null)
        continue
      }
      if (isBlockScalarHeader(rest)) {
        result.push(consumeBlockScalar(indent))
        continue
      }
      let keyValue = null
      try {
        keyValue = splitKeyValue(rest, line.lineNo)
      } catch {
        keyValue = null
      }
      if (keyValue && keyValue.key) {
        const first = {}
        first[unquoteKey(keyValue.key)] = parseValue(keyValue.value, indent + 2, line.lineNo)
        const next = peekLine()
        if (next && next.indent > indent) {
          if (next.content.startsWith('- ') || next.content === '-') {
            throw new YamlSyntaxError(`序列项后出现意外嵌套序列：${next.content}`, next.lineNo)
          }
          Object.assign(first, parseMap(next.indent))
        }
        result.push(first)
      } else {
        result.push(parseScalar(rest))
      }
    }
    return result
  }

  function parseBlock(indent) {
    const next = peekLine()
    if (!next) return null
    if (next.indent !== indent) {
      throw new YamlSyntaxError(`缩进不一致：${next.content}`, next.lineNo)
    }
    if (next.content === '-' || next.content.startsWith('- ')) {
      return parseSequence(indent)
    }
    return parseMap(indent)
  }

  skipIgnorable()
  if (index >= rawLines.length) return null
  const first = peekLine()
  if (first.indent !== 0) {
    throw new YamlSyntaxError('顶层内容必须从第 0 列开始', first.lineNo)
  }
  const root = parseBlock(0)
  skipIgnorable()
  if (index < rawLines.length) {
    const extra = peekLine()
    throw new YamlSyntaxError(`存在无法解析的尾部内容：${extra ? extra.content : rawLines[index]}`, extra ? extra.lineNo : index + 1)
  }
  return root
}

function validateWorkflowFile(filePath) {
  const rel = path.basename(filePath)
  const failures = []
  let wf
  try {
    const source = fs.readFileSync(filePath, 'utf8')
    wf = parseWorkflowYaml(source)
  } catch (err) {
    if (err instanceof YamlSyntaxError) {
      return [`${rel}: YAML 语法错误 — ${err.message}`]
    }
    return [`${rel}: YAML 解析失败 — ${err.message}`]
  }

  if (!wf || typeof wf !== 'object' || Array.isArray(wf)) {
    return [`${rel}: 顶层不是映射（map）`]
  }

  const trigger = wf.on ?? wf[true]
  if (wf.name === undefined || wf.name === null) {
    failures.push(`${rel}: 缺少顶层 \`name\``)
  }
  if (trigger === undefined || trigger === null) {
    failures.push(`${rel}: 缺少触发条件 \`on\``)
  }
  const jobs = wf.jobs
  if (!jobs || typeof jobs !== 'object' || Array.isArray(jobs) || Object.keys(jobs).length === 0) {
    failures.push(`${rel}: \`jobs\` 缺失或为空`)
    return failures
  }

  for (const [jobName, job] of Object.entries(jobs)) {
    if (!job || typeof job !== 'object' || Array.isArray(job)) {
      failures.push(`${rel}: job \`${jobName}\` 不是映射`)
      continue
    }
    if (job['runs-on'] === undefined || job['runs-on'] === null) {
      failures.push(`${rel}: job \`${jobName}\` 缺少 \`runs-on\``)
    }
    const steps = job.steps
    if (!Array.isArray(steps)) {
      failures.push(`${rel}: job \`${jobName}\` 缺少 steps 数组`)
      continue
    }
    steps.forEach((step, i) => {
      if (!step || typeof step !== 'object' || Array.isArray(step)) {
        failures.push(`${rel}: job \`${jobName}\` 第 ${i + 1} 个 step 不是映射`)
        return
      }
      if (step.uses === undefined && step.run === undefined) {
        failures.push(`${rel}: job \`${jobName}\` 第 ${i + 1} 个 step 既无 \`uses\` 也无 \`run\``)
      }
    })
  }

  const build = jobs.build
  if (build && typeof build === 'object' && !Array.isArray(build)) {
    if (build.needs !== 'ci') {
      failures.push(`${rel}: build job 未依赖 ci（\`needs: ci\`）`)
    }
    const include = build.strategy?.matrix?.include
    if (!Array.isArray(include) || include.length === 0) {
      failures.push(`${rel}: build job 的 matrix.include 为空或缺失`)
    }
  }

  return failures
}

function main() {
  let workflowFiles = []
  if (fs.existsSync(workflowDir)) {
    workflowFiles = fs
      .readdirSync(workflowDir)
      .filter((name) => /\.(?:yml|yaml)$/i.test(name))
      .sort()
      .map((name) => path.join(workflowDir, name))
  }

  const failures = []
  if (workflowFiles.length === 0) {
    failures.push(`未在 ${workflowDir} 找到任何 .yml/.yaml 工作流文件`)
  }

  for (const file of workflowFiles) {
    failures.push(...validateWorkflowFile(file))
  }

  if (failures.length === 0) {
    console.log(`✅ 工作流 YAML 校验通过（${workflowFiles.length} 个文件）：`)
    for (const file of workflowFiles) console.log(`   - ${path.basename(file)}`)
    process.exit(0)
  }

  console.log('❌ 工作流校验失败：')
  for (const failure of failures) console.log(`   - ${failure}`)
  process.exit(1)
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isDirectRun) {
  main()
}

export { parseWorkflowYaml, validateWorkflowFile }
