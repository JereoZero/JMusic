import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  if (typeof document !== 'undefined') cleanup()
  vi.restoreAllMocks()
})

// 使用真正的类而不是 vi.fn 桩：afterEach 的 restoreAllMocks 不会再破坏构造能力，
// 各组件在 effect 里 new ResizeObserver(...) 始终可用。
class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver

// 纯逻辑测试可用 `// @vitest-environment node` 在无 DOM 环境运行；下面的 jsdom 尺寸/事件桩仅在 DOM 存在时安装。
if (typeof Element !== 'undefined') {
  Element.prototype.scrollTo = vi.fn()
}

if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

// @tanstack/virtual-core 新版改用 clientWidth/clientHeight 测量滚动容器；
// jsdom 不做布局时它们恒为 0，会让虚拟列表一行都不渲染。让它们跟随测试里
// 惯用的 offsetWidth/offsetHeight mock，保持既有测试的尺寸桩继续生效。
if (typeof HTMLElement !== 'undefined') {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() {
      return this.offsetWidth
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get() {
      return this.offsetHeight
    },
  })
}
