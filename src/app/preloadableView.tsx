import { useEffect, useSyncExternalStore, type ComponentType, type ReactNode } from 'react'

type ViewModule<P extends object> = { default: ComponentType<P> }

type PreloadSnapshot<P extends object> =
  | { status: 'pending'; Component: null; error: null }
  | { status: 'ready'; Component: ComponentType<P>; error: null }
  | { status: 'error'; Component: null; error: unknown }

export interface PreloadableView<P extends object> {
  Component: ComponentType<P>
  preload: () => Promise<ComponentType<P>>
  isLoaded: () => boolean
}

/**
 * 可预热的异步视图包装器。
 *
 * 与 React.lazy 不同：模块加载完成后会把组件快照写入外部 store，
 * 预热（启动预热 / 悬停预取）完成后再首次渲染时可直接同步命中真实组件，
 * 不再触发 Suspense 首次挂载与 fallback 节流。未预热时仍按需触发 import，
 * 加载失败则把错误交给最近的 ErrorBoundary。
 */
export function createPreloadableView<P extends object>(
  importer: () => Promise<ViewModule<P>>,
  displayName = 'PreloadedView'
): PreloadableView<P> {
  let snapshot: PreloadSnapshot<P> = { status: 'pending', Component: null, error: null }
  let promise: Promise<ComponentType<P>> | null = null
  const listeners = new Set<() => void>()

  const publish = (next: PreloadSnapshot<P>) => {
    snapshot = next
    for (const listener of listeners) listener()
  }

  const preload = () => {
    if (snapshot.status === 'ready' && snapshot.Component) {
      return Promise.resolve(snapshot.Component)
    }
    if (snapshot.status === 'error') {
      return Promise.reject(snapshot.error)
    }
    if (!promise) {
      promise = importer().then(
        (module) => {
          publish({ status: 'ready', Component: module.default, error: null })
          return module.default
        },
        (error) => {
          publish({ status: 'error', Component: null, error })
          throw error
        }
      )
    }
    return promise
  }

  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  const getSnapshot = () => snapshot

  function PreloadedView(props: P): ReactNode {
    const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

    useEffect(() => {
      if (current.status === 'pending') {
        void preload().catch(() => {})
      }
    }, [current.status])

    if (current.status === 'error') throw current.error
    if (current.status !== 'ready' || !current.Component) return null
    const LoadedComponent = current.Component
    return <LoadedComponent {...props} />
  }

  PreloadedView.displayName = displayName

  return {
    Component: PreloadedView,
    preload,
    isLoaded: () => snapshot.status === 'ready',
  }
}
