import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  coverDataUrl,
  coverIdentity,
  decodeCoverImage,
  clearDecodedImageCache,
} from '../coverImage'

interface FakeImage {
  onload: (() => void) | null
  onerror: (() => void) | null
  src: string
  crossOrigin: string
}

describe('coverDataUrl', () => {
  it('空值返回 null，不拼 data URL', () => {
    expect(coverDataUrl(null)).toBeNull()
    expect(coverDataUrl(undefined)).toBeNull()
    expect(coverDataUrl('')).toBeNull()
  })

  it('非空 base64 拼成 JPEG data URL', () => {
    expect(coverDataUrl('abc123')).toBe('data:image/jpeg;base64,abc123')
  })
})

describe('coverIdentity', () => {
  it('完整 base64 作为稳定标识，同长度且首尾相同但中段不同的封面不会碰撞（#204）', () => {
    const head = 'x'.repeat(32)
    const tail = 'y'.repeat(32)
    const a = `${head}${'A'.repeat(64)}${tail}`
    const b = `${head}${'B'.repeat(64)}${tail}`
    expect(a.length).toBe(b.length)
    expect(coverIdentity(a)).toBe(a)
    expect(coverIdentity(a)).toBe(coverIdentity(a))
    expect(coverIdentity(a)).not.toBe(coverIdentity(b))
  })
})

describe('decodeCoverImage', () => {
  let images: FakeImage[]

  beforeEach(() => {
    images = []
    clearDecodedImageCache()
    vi.stubGlobal(
      'Image',
      class {
        onload: (() => void) | null = null
        onerror: (() => void) | null = null
        src = ''
        crossOrigin = ''
        constructor() {
          images.push(this)
        }
      } as unknown as typeof Image
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    clearDecodedImageCache()
  })

  it('空 base64 直接返回 null，不构造 Image', async () => {
    await expect(decodeCoverImage('')).resolves.toBeNull()
    expect(images).toHaveLength(0)
  })

  it('并发同一封面只解码一次，已解码结果复用缓存', async () => {
    const first = decodeCoverImage('cover-a')
    const second = decodeCoverImage('cover-a')
    expect(images).toHaveLength(1)

    images[0].onload?.()
    await expect(first).resolves.toBeTruthy()
    await expect(second).resolves.toBeTruthy()

    const third = decodeCoverImage('cover-a')
    expect(images).toHaveLength(1)
    await expect(third).resolves.toBeTruthy()
  })

  it('同长度同首尾不同中段的封面不会共用解码缓存（#204 防串图）', async () => {
    const head = 'x'.repeat(32)
    const tail = 'y'.repeat(32)
    const a = `${head}${'A'.repeat(64)}${tail}`
    const b = `${head}${'B'.repeat(64)}${tail}`
    const first = decodeCoverImage(a)
    const second = decodeCoverImage(b)
    expect(images).toHaveLength(2)

    images[0].onload?.()
    images[1].onload?.()
    await expect(first).resolves.toBe(images[0])
    await expect(second).resolves.toBe(images[1])
  })

  it('解码失败（onerror）返回 null 且不缓存失败结果', async () => {
    const p = decodeCoverImage('cover-b')
    images[0].onerror?.()
    await expect(p).resolves.toBeNull()

    // 失败后再次请求应重新构造 Image 尝试
    decodeCoverImage('cover-b')
    expect(images).toHaveLength(2)
  })
})
