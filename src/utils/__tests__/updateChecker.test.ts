import { describe, expect, it, vi } from 'vitest'
import {
  RELEASES_API_URL,
  TAGS_API_URL,
  collectReleaseCandidates,
  collectTagCandidates,
  fetchLatestUpdate,
  isNewerVersion,
  normalizeVersionTag,
  pickLatestCandidate,
} from '../updateChecker'

function jsonResponse(data: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => data,
  } as Response
}

describe('updateChecker 版本解析', () => {
  it('归一化常见 tag 写法', () => {
    expect(normalizeVersionTag('v0.16.0')).toBe('0.16.0')
    expect(normalizeVersionTag('0.16.0')).toBe('0.16.0')
    expect(normalizeVersionTag('0.16.0-beta.1')).toBe('0.16.0-beta.1')
    expect(normalizeVersionTag('jlocal-v0.16.0')).toBe('0.16.0')
    expect(normalizeVersionTag('release-0.15.1.10')).toBe('0.15.1.10')
    expect(normalizeVersionTag('latest')).toBeNull()
    expect(normalizeVersionTag('')).toBeNull()
  })

  it('判断版本新旧', () => {
    expect(isNewerVersion('0.16.0', '0.15.1')).toBe(true)
    expect(isNewerVersion('v0.16.0-beta.1', '0.15.1')).toBe(true)
    expect(isNewerVersion('0.15.1', '0.15.1')).toBe(false)
    expect(isNewerVersion('0.11.2', '0.15.1')).toBe(false)
    expect(isNewerVersion('0.15.1.10', '0.15.1.2')).toBe(true)
    expect(isNewerVersion('not-a-version', '0.15.1')).toBe(false)
  })

  it('过滤草稿与非版本 tag，同版本优先 Release', () => {
    const releases = collectReleaseCandidates([
      { tag_name: 'v0.16.0', html_url: 'https://github.com/x/r/releases/v0.16.0', body: 'notes' },
      { tag_name: 'v0.17.0', draft: true },
      { tag_name: 'latest' },
    ])
    const tags = collectTagCandidates([
      { name: 'v0.16.0' },
      { name: 'v0.18.0' },
      { name: 'stable' },
    ])
    expect(releases).toHaveLength(1)
    expect(tags).toHaveLength(2)

    const latest = pickLatestCandidate([...releases, ...tags])
    expect(latest?.version).toBe('0.18.0')
    expect(latest?.source).toBe('tag')
    expect(latest?.releaseUrl).toContain('/releases/tag/v0.18.0')

    const same = pickLatestCandidate([
      { ...tags[0], version: '0.16.0' },
      { ...releases[0], version: '0.16.0' },
    ])
    expect(same?.source).toBe('release')
  })
})

describe('fetchLatestUpdate 多源检测', () => {
  it('Releases 出现更高版本时能检测到更新', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url === RELEASES_API_URL) {
        return jsonResponse([
          {
            tag_name: 'v0.16.0',
            html_url: 'https://github.com/JereoZero/JMusic/releases/tag/v0.16.0',
            body: '更新内容',
            published_at: '2026-12-21T00:00:00Z',
            prerelease: false,
          },
        ])
      }
      return jsonResponse([{ name: 'v0.11.2' }])
    })

    const info = await fetchLatestUpdate('0.15.1', fetchImpl)
    expect(info.hasUpdate).toBe(true)
    expect(info.latestVersion).toBe('0.16.0')
    expect(info.releaseNotes).toBe('更新内容')
    expect(info.source).toBe('release')
    expect(info.isPrerelease).toBe(false)
  })

  it('只有新 Git Tag、尚未发 Release 也能检测到', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url === RELEASES_API_URL) return jsonResponse([{ tag_name: 'v0.11.2' }])
      return jsonResponse([{ name: 'v0.17.0' }, { name: 'some-branch-tag' }])
    })

    const info = await fetchLatestUpdate('0.15.1', fetchImpl)
    expect(info.hasUpdate).toBe(true)
    expect(info.latestVersion).toBe('0.17.0')
    expect(info.source).toBe('tag')
    expect(info.releaseUrl).toContain('/releases/tag/v0.17.0')
  })

  it('当前版本高于线上所有版本时判定无更新', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url === RELEASES_API_URL) return jsonResponse([{ tag_name: 'v0.11.2' }])
      return jsonResponse([{ name: 'v0.10.2' }])
    })
    const info = await fetchLatestUpdate('0.15.1', fetchImpl)
    expect(info.hasUpdate).toBe(false)
    expect(info.latestVersion).toBe('0.11.2')
  })

  it('一个接口失败时仍可用另一个来源判断', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url === RELEASES_API_URL) return jsonResponse({ message: 'rate limit' }, false, 403)
      return jsonResponse([{ name: 'v0.16.0' }])
    })
    const info = await fetchLatestUpdate('0.15.1', fetchImpl)
    expect(info.hasUpdate).toBe(true)
    expect(info.source).toBe('tag')
  })

  it('两个接口都失败时抛出错误而不是误报已是最新', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({}, false, 403))
    await expect(fetchLatestUpdate('0.15.1', fetchImpl)).rejects.toThrow(/GitHub API 错误: 403/)
  })

  it('请求被取消时向上抛出 AbortError', async () => {
    const abortError = new Error('aborted')
    abortError.name = 'AbortError'
    const fetchImpl = vi.fn(async () => {
      throw abortError
    })
    await expect(fetchLatestUpdate('0.15.1', fetchImpl)).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(fetchImpl).toHaveBeenCalledWith(RELEASES_API_URL, expect.any(Object))
    expect(fetchImpl).toHaveBeenCalledWith(TAGS_API_URL, expect.any(Object))
  })
})
