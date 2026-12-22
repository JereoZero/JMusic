/** 扫描器/元数据解析失败写入的英文占位值 → 中文展示名 */
export const UNKNOWN_ARTIST = '未知歌手'

/** 扫描器/元数据解析失败写入的英文占位值 → 中文展示名 */
export function displayArtistName(artist: string | null | undefined): string {
  const trimmed = (artist ?? '').trim()
  if (trimmed.length === 0 || /^unknown\s+artist$/i.test(trimmed)) {
    return UNKNOWN_ARTIST
  }
  return trimmed
}

/**
 * 多歌手（合唱 / 合作）标签的拆分规则。
 *
 * 只拆「明确表示合作」的写法，避免把乐队名本身拆散：
 * - featuring / feat / ft / vs / with —— 带 `\b` 词边界，
 *   否则 "Daft Punk" 里的 "ft" 会被误拆成 "Da" + "Punk"
 * - 顿号、逗号、分号、&、＆、× —— 中文标签里最常见的并列写法
 * - 斜杠（半角 / 全角）—— 不论两侧是否有空格都拆成多位歌手，
 *   但保留 AC/DC、M/A/R/R/S 这类全大写短缩写斜杠乐队名
 *
 * 故意不拆 " and "（Simon and Garfunkel 是艺人名本身）。
 */
const COLLAB_SPLIT = /\b(?:featuring|feat|ft|vs|with)\.?\s+|[、,，;；&＆×]/gi

/** 带斜杠但本身是单个乐队名，不能被拆开 */
const SLASH_KEEP_NAMES = new Set(['ac/dc', 'm/a/r/r/s'])

const SHORT_ACRONYM_PART = /^[A-Z0-9&.'-]{1,3}$/

function splitSlashArtists(part: string): string[] {
  const normalized = part.trim().replace(/／/g, '/')
  if (!normalized.includes('/')) return [normalized]
  if (SLASH_KEEP_NAMES.has(normalized.toLowerCase())) return [normalized]
  const pieces = normalized
    .split('/')
    .map((piece) => piece.trim())
    .filter((piece) => piece.length > 0)
  // 全大写短缩写以斜杠相连的乐队名（如 AC/DC）：至少有一段是 2-3 个字符
  if (
    pieces.length >= 2 &&
    pieces.every((piece) => SHORT_ACRONYM_PART.test(piece)) &&
    pieces.some((piece) => piece.length >= 2)
  ) {
    return [normalized]
  }
  return pieces
}

/**
 * 结尾悬空的合作标记（"周杰伦 feat." —— 后面没有跟合作歌手）。
 *
 * COLLAB_SPLIT 要求标记后必须有内容，所以这种尾巴需要单独摘掉，
 * 否则 "feat." 会原样留在歌手名里。
 */
const TRAILING_COLLAB = /\s*\b(?:featuring|feat|ft|vs|with)\.?\s*$/i

/**
 * 把歌曲的 artist 字段拆成「参与歌手」列表。
 *
 * 合唱歌曲会返回多位歌手，因此 `A、B 合唱` 的歌在搜 A 或搜 B 时都能被找到。
 * 空值 / Unknown Artist 归一为「未知歌手」。
 */
export function parseArtists(artist: string | null | undefined): string[] {
  const raw = (artist ?? '').trim()
  if (!raw) return [UNKNOWN_ARTIST]

  const parts = raw
    .replace(TRAILING_COLLAB, '')
    .split(COLLAB_SPLIT)
    .flatMap((part) => splitSlashArtists(part))
    .filter((part) => part.length > 0)
    .map((part) => displayArtistName(part))

  if (parts.length === 0) return [UNKNOWN_ARTIST]

  // 去重（大小写不敏感），保留首次出现的写法
  const seen = new Set<string>()
  const result: string[] = []
  for (const name of parts) {
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(name)
  }
  return result
}

/** 歌手名 → 分组键（大小写不敏感） */
export function artistKeyOfName(name: string): string {
  return name.toLowerCase()
}
