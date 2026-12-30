import { useSyncExternalStore } from 'react'

type StoreListener<T> = (state: T, previousState: T) => void
type StoreStateUpdate<T> = Partial<T> | ((state: T) => Partial<T>)

/**
 * 共享 Zustand store mock 工厂（测试基础设施，只用于测试替身）。
 *
 * 同时提供 selector hook 与 `.getState()` / `.getInitialState()` /
 * `.setState()` / `.subscribe()`，避免手写 mock 漏掉 Zustand 方法，导致
 * `getState()` / `subscribe()` 调用崩溃或定时器无法清理。
 *
 * 在 `vi.mock` 中使用时通过动态 import 获取本模块（工厂会被提升到文件顶部）：
 *
 * ```ts
 * vi.mock('../stores/libraryStore', async () => {
 *   const { createStoreMock } = await import('../test/storeMocks')
 *   return { useLibraryStore: createStoreMock(initialState) }
 * })
 * ```
 *
 * 返回值是带 `.setState` 的完整 store 对象，测试可先创建并保存到变量，
 * 也可先通过 `vi.hoisted` 准备初始状态再在工厂里创建。
 */
export interface StoreMock<T extends object> {
  (): T
  <U>(selector: (state: T) => U): U
  getState: () => T
  getInitialState: () => T
  setState: (update: StoreStateUpdate<T>) => void
  subscribe: (listener: StoreListener<T>) => () => void
}

export function createStoreMock<T extends object>(initialState: T): StoreMock<T> {
  let state = initialState
  const listeners = new Set<StoreListener<T>>()

  const getState = () => state
  const subscribe = (listener: StoreListener<T>) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  const setState = (update: StoreStateUpdate<T>) => {
    const partial = typeof update === 'function' ? update(state) : update
    if (Object.is(partial, state)) return
    const previousState = state
    state = { ...state, ...partial }
    for (const listener of Array.from(listeners)) {
      listener(state, previousState)
    }
  }

  const useStore = ((selector?: (state: T) => unknown) => {
    // 与 Zustand hook 一样订阅外部 store；这里直接以整份 state 作为快照，
    // selector 在渲染阶段计算，避免 mock 因 selector 返回新对象触发无限重渲染。
    const snapshot = useSyncExternalStore(subscribe, getState, getState)
    return selector ? selector(snapshot) : snapshot
  }) as StoreMock<T>

  return Object.assign(useStore, {
    getState,
    getInitialState: () => initialState,
    setState,
    subscribe,
  })
}
