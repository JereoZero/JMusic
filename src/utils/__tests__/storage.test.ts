import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

const { toastWarning } = vi.hoisted(() => ({ toastWarning: vi.fn() }))
vi.mock('sonner', () => ({ toast: { warning: toastWarning } }))

import {
  readStorageString,
  writeStorageString,
  readStorageJSON,
  writeStorageJSON,
  removeStorageItem,
  resetStorageFailureNotificationForTests,
} from '../storage'

describe('storage helper（#189）', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
    toastWarning.mockClear()
    resetStorageFailureNotificationForTests()
  })

  afterEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
  })

  it('字符串读写：local / session 各自往返', () => {
    writeStorageString('local', 'k', 'v')
    expect(readStorageString('local', 'k')).toBe('v')

    writeStorageString('session', 'k', 's')
    expect(readStorageString('session', 'k')).toBe('s')
    // local 不受 session 写入影响
    expect(readStorageString('local', 'k')).toBe('v')
  })

  it('JSON 往返；坏 JSON 与缺失回退默认值', () => {
    writeStorageJSON('local', 'obj', { a: 1 })
    expect(readStorageJSON('local', 'obj', { b: 2 })).toEqual({ a: 1 })

    window.localStorage.setItem('bad', '{oops')
    expect(readStorageJSON('local', 'bad', { d: 1 })).toEqual({ d: 1 })
    expect(readStorageJSON('local', 'missing', 3)).toBe(3)
  })

  it('removeStorageItem 清除条目', () => {
    writeStorageString('local', 'k', 'v')
    removeStorageItem('local', 'k')
    expect(readStorageString('local', 'k')).toBeNull()
  })

  it('local 与 session 互不串扰', () => {
    writeStorageString('local', 'x', 'L')
    writeStorageString('session', 'x', 'S')
    expect(readStorageString('local', 'x')).toBe('L')
    expect(readStorageString('session', 'x')).toBe('S')
  })

  it('存储访问 / 读写抛错时静默降级，不向外抛异常', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => {
        throw new Error('denied')
      },
    }
    const descriptor = Object.getOwnPropertyDescriptor(window, 'localStorage')!
    Object.defineProperty(window, 'localStorage', {
      value: broken,
      configurable: true,
    })

    try {
      expect(writeStorageString('local', 'k', 'v')).toBe(false)
      expect(readStorageString('local', 'k')).toBeNull()
      expect(writeStorageJSON('local', 'j', { a: 1 })).toBe(false)
      expect(readStorageJSON<unknown>('local', 'j', null)).toBeNull()
      expect(() => removeStorageItem('local', 'k')).not.toThrow()
    } finally {
      Object.defineProperty(window, 'localStorage', descriptor)
    }
  })

  it('写入成功返回 true', () => {
    expect(writeStorageString('local', 'k', 'v')).toBe(true)
    expect(writeStorageJSON('local', 'j', { a: 1 })).toBe(true)
  })

  it('JSON 不可序列化时返回 false、不写入并提示', () => {
    const circular: Record<string, unknown> = {}
    circular.self = circular

    expect(writeStorageJSON('local', 'bad', circular)).toBe(false)
    expect(readStorageString('local', 'bad')).toBeNull()
    expect(writeStorageJSON('local', 'undef', undefined)).toBe(false)
    expect(readStorageString('local', 'undef')).toBeNull()
    expect(toastWarning).toHaveBeenCalledTimes(1)
    expect(toastWarning.mock.calls[0][1]).toMatchObject({ id: 'storage-write-failure' })
  })

  it('连续写入失败时限流提示，避免设置页/拖动触发提示风暴', () => {
    const broken = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
      removeItem: () => {},
    }
    const descriptor = Object.getOwnPropertyDescriptor(window, 'localStorage')!
    Object.defineProperty(window, 'localStorage', { value: broken, configurable: true })
    try {
      expect(writeStorageJSON('local', 'a', 1)).toBe(false)
      expect(writeStorageJSON('local', 'b', 2)).toBe(false)
      expect(writeStorageString('local', 'c', 'x')).toBe(false)
      expect(toastWarning).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, 'localStorage', descriptor)
    }
  })
})
