// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { buildColorSample } from '../coverColors'

describe('buildColorSample（无 DOM 运行时）', () => {
  it('document 缺失时返回 null', () => {
    const fakeImg = { naturalWidth: 100, width: 100, height: 100 } as HTMLImageElement
    expect(buildColorSample(fakeImg)).toBeNull()
  })
})
