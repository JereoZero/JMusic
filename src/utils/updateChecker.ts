import { compareVersions, validate } from 'compare-versions'
import { APP_CONFIG } from '../config'

export type UpdateSource = 'release' | 'tag'

export interface UpdateInfo {
  hasUpdate: boolean
  latestVersion: string
  currentVersion: string
  releaseUrl: string
  releaseNotes: string
  publishedAt: string
  /** 版本号来源：正式 Release 或仅有 Git Tag（尚未发布 Release 时也能检测到） */
  source: UpdateSource
  isPrerelease: boolean
}

export interface GitHubRelease {
  tag_name?: string
  html_url?: string
  body?: string
  published_at?: string
  draft?: boolean
  prerelease?: boolean
}

export interface GitHubTag {
  name?: string
}

interface VersionCandidate {
  version: string
  releaseUrl: string
  releaseNotes: string
  publishedAt: string
  source: UpdateSource
  isPrerelease: boolean
}

export const UPDATE_API_BASE = 'https://api.github.com/repos/JereoZero/JMusic'
export const RELEASES_API_URL = `${UPDATE_API_BASE}/releases?per_page=30`
export const TAGS_API_URL = `${UPDATE_API_BASE}/tags?per_page=100`

/**
 * 把 Git tag / Release 名称归一化成可比较的版本号。
 * 支持 `0.16.0`、`v0.16.0`、`0.16.0-beta.1`、`jlocal-v0.16.0`、`0.15.1.10` 等写法；
 * 非版本 tag（如 `latest`、`stable`）返回 null 并被忽略。
 */
export function normalizeVersionTag(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  const withoutV = trimmed.replace(/^[vV]/, '')
  if (validate(withoutV)) return withoutV

  // 带前缀的 tag（jlocal-v0.16.0 / release-0.16.0）：取末尾的版本号片段
  const match = trimmed.match(/(\d+(?:\.\d+){1,3}(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)$/)
  if (match && validate(match[1])) return match[1]
  return null
}

/** 判断 latest 是否比 current 新；任一版本号无法解析时返回 false。 */
export function isNewerVersion(latest: string, current: string): boolean {
  const latestNorm = normalizeVersionTag(latest)
  const currentNorm = normalizeVersionTag(current)
  if (!latestNorm || !currentNorm) return false
  try {
    return compareVersions(latestNorm, currentNorm) > 0
  } catch {
    return false
  }
}

/** 从 GitHub Releases 响应提取候选版本（忽略草稿与无法识别的 tag）。 */
export function collectReleaseCandidates(data: unknown): VersionCandidate[] {
  if (!Array.isArray(data)) return []
  const candidates: VersionCandidate[] = []
  for (const item of data as GitHubRelease[]) {
    if (!item || typeof item !== 'object' || item.draft) continue
    if (typeof item.tag_name !== 'string') continue
    const version = normalizeVersionTag(item.tag_name)
    if (!version) continue
    candidates.push({
      version,
      releaseUrl: item.html_url || `${APP_CONFIG.repository}/releases`,
      releaseNotes: typeof item.body === 'string' ? item.body : '',
      publishedAt: typeof item.published_at === 'string' ? item.published_at : '',
      source: 'release',
      isPrerelease: Boolean(item.prerelease),
    })
  }
  return candidates
}

/** 从 GitHub Tags 响应提取候选版本。 */
export function collectTagCandidates(data: unknown): VersionCandidate[] {
  if (!Array.isArray(data)) return []
  const candidates: VersionCandidate[] = []
  for (const item of data as GitHubTag[]) {
    if (!item || typeof item !== 'object' || typeof item.name !== 'string') continue
    const version = normalizeVersionTag(item.name)
    if (!version) continue
    candidates.push({
      version,
      // 仅有 tag、没有 release 时指向 GitHub 的 tag 页面（同样可下载源码）
      releaseUrl: `${APP_CONFIG.repository}/releases/tag/${encodeURIComponent(item.name)}`,
      releaseNotes: '',
      publishedAt: '',
      source: 'tag',
      isPrerelease: version.includes('-'),
    })
  }
  return candidates
}

/** 选出最高版本；同版本时优先真实 Release（信息更完整）。 */
export function pickLatestCandidate(candidates: VersionCandidate[]): VersionCandidate | null {
  let best: VersionCandidate | null = null
  for (const candidate of candidates) {
    if (!best) {
      best = candidate
      continue
    }
    let cmp: number
    try {
      cmp = compareVersions(candidate.version, best.version)
    } catch {
      continue
    }
    if (cmp > 0) {
      best = candidate
    } else if (cmp === 0 && best.source === 'tag' && candidate.source === 'release') {
      best = candidate
    }
  }
  return best
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

async function fetchJsonSource(
  url: string,
  fetchImpl: FetchLike,
  signal?: AbortSignal
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  try {
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/vnd.github.v3+json' },
      signal,
    })
    if (!response.ok) {
      return { ok: false, error: `GitHub API 错误: ${response.status}` }
    }
    return { ok: true, data: await response.json() }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err
    return { ok: false, error: err instanceof Error ? err.message : '网络请求失败' }
  }
}

/**
 * 同时查询 Releases 与 Tags 两个来源，合并后取最高版本判断是否有更新。
 *
 * 为什么两个来源：
 * - 只查 `/releases/latest` 会漏掉预发布版本，也会漏掉「只打了新 tag、还没发 Release」的版本；
 * - 两个接口任一失败时仍可用另一个来源判断，降低限流/单接口异常导致的误报「已是最新」。
 */
export async function fetchLatestUpdate(
  currentVersion: string,
  fetchImpl: FetchLike = fetch,
  signal?: AbortSignal
): Promise<UpdateInfo> {
  const [releasesRes, tagsRes] = await Promise.all([
    fetchJsonSource(RELEASES_API_URL, fetchImpl, signal),
    fetchJsonSource(TAGS_API_URL, fetchImpl, signal),
  ])

  const errors: string[] = []
  const candidates: VersionCandidate[] = []

  if (releasesRes.ok) {
    candidates.push(...collectReleaseCandidates(releasesRes.data))
  } else {
    errors.push(`Releases: ${releasesRes.error}`)
  }
  if (tagsRes.ok) {
    candidates.push(...collectTagCandidates(tagsRes.data))
  } else {
    errors.push(`Tags: ${tagsRes.error}`)
  }

  if (!releasesRes.ok && !tagsRes.ok) {
    throw new Error(errors.join('；') || '检查更新失败')
  }

  const latest = pickLatestCandidate(candidates)
  if (!latest) {
    throw new Error('未在 GitHub 发布记录中找到可识别的版本号')
  }

  return {
    hasUpdate: isNewerVersion(latest.version, currentVersion),
    latestVersion: latest.version,
    currentVersion,
    releaseUrl: latest.releaseUrl || APP_CONFIG.releasesUrl,
    releaseNotes: latest.releaseNotes,
    publishedAt: latest.publishedAt,
    source: latest.source,
    isPrerelease: latest.isPrerelease,
  }
}
