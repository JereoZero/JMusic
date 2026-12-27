import { vi } from 'vitest'

export interface MediaQueryMockController {
  setMatches: (query: string, matches: boolean) => void
  modernListenerCount: (query: string) => number
  legacyListenerCount: (query: string) => number
}

interface MediaQueryMockOptions {
  /** 模拟旧 WebKit / WebView：MediaQueryList 只有 addListener/removeListener */
  legacy?: boolean
}

/**
 * 可控的 matchMedia 测试桩：支持运行中切换 matches 并向已订阅监听器派发 change，
 * 用于验证系统无障碍设置运行期切换（减少动态效果 / 降低透明度）。
 * 通过 vi.spyOn 安装，afterEach 的 restoreAllMocks 会自动还原原始 matchMedia。
 */
export function installMatchMediaMock(
  initial: Record<string, boolean> = {},
  options: MediaQueryMockOptions = {}
): MediaQueryMockController {
  const matches = new Map<string, boolean>(Object.entries(initial))
  const modernListeners = new Map<string, Set<EventListenerOrEventListenerObject>>()
  const legacyListeners = new Map<string, Set<() => void>>()

  const modernFor = (query: string) => {
    let set = modernListeners.get(query)
    if (!set) {
      set = new Set()
      modernListeners.set(query, set)
    }
    return set
  }
  const legacyFor = (query: string) => {
    let set = legacyListeners.get(query)
    if (!set) {
      set = new Set()
      legacyListeners.set(query, set)
    }
    return set
  }

  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => {
    const mql = {
      get matches() {
        return matches.get(query) ?? false
      },
      media: query,
      onchange: null,
      dispatchEvent: () => false,
    } as unknown as MediaQueryList

    if (options.legacy) {
      mql.addListener = (listener: () => void) => {
        legacyFor(query).add(listener)
      }
      mql.removeListener = (listener: () => void) => {
        legacyFor(query).delete(listener)
      }
      return mql
    }

    mql.addEventListener = (_type: string, listener: EventListenerOrEventListenerObject) => {
      modernFor(query).add(listener)
    }
    mql.removeEventListener = (_type: string, listener: EventListenerOrEventListenerObject) => {
      modernFor(query).delete(listener)
    }
    mql.addListener = () => {}
    mql.removeListener = () => {}
    return mql
  })

  return {
    setMatches(query, next) {
      matches.set(query, next)
      const event = { matches: next, media: query } as MediaQueryListEvent
      for (const listener of [...(modernListeners.get(query) ?? [])]) {
        if (typeof listener === 'function') listener(event)
        else listener.handleEvent(event)
      }
      for (const listener of [...(legacyListeners.get(query) ?? [])]) {
        listener()
      }
    },
    modernListenerCount(query) {
      return modernListeners.get(query)?.size ?? 0
    },
    legacyListenerCount(query) {
      return legacyListeners.get(query)?.size ?? 0
    },
  }
}
