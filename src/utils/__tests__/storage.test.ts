import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
  readStorageString,
  writeStorageString,
  readStorageJSON,
  writeStorageJSON,
  removeStorageItem,
} from '../storage'

describe('storage helper（#189）', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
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
      expect(() => writeStorageString('local', 'k', 'v')).not.toThrow()
      expect(readStorageString('local', 'k')).toBeNull()
      expect(() => writeStorageJSON('local', 'j', { a: 1 })).not.toThrow()
      expect(readStorageJSON<unknown>('local', 'j', null)).toBeNull()
      expect(() => removeStorageItem('local', 'k')).not.toThrow()
    } finally {
      Object.defineProperty(window, 'localStorage', descriptor)
    }
  })
})
