import { vi } from 'vitest'

type InvokeImpl = (...args: unknown[]) => unknown

export interface TauriCoreMockOptions {
  /** 自定义 invoke 实现；默认返回 undefined 的已 resolve Promise */
  invoke?: InvokeImpl
  /** 是否模拟运行于 Tauri 环境；默认 true */
  isTauri?: () => boolean
}

/**
 * 共享的 @tauri-apps/api/core mock 工厂。
 * 在测试文件里通过 `vi.mock('@tauri-apps/api/core', () => createTauriCoreMock())` 使用。
 */
export function createTauriCoreMock(options: TauriCoreMockOptions = {}) {
  const invokeImpl = options.invoke ?? (() => Promise.resolve(undefined))
  return {
    invoke: vi.fn(invokeImpl),
    isTauri: options.isTauri ?? (() => true),
  }
}

/** 共享的 sonner toast mock（含常用方法），减少各测试文件手写重复实现。 */
export function createToastMock() {
  return Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  })
}

export function createSonnerMock() {
  return { toast: createToastMock() }
}

/** 切换 jsdom 中的 Tauri 运行时标记（src/api/index.ts 以 __TAURI_INTERNALS__ 判定）。 */
export function setTauriInternalsEnabled(enabled: boolean) {
  const host = window as unknown as Record<string, unknown>
  if (enabled) {
    host.__TAURI_INTERNALS__ = true
  } else {
    delete host.__TAURI_INTERNALS__
  }
}
