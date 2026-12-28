import { Suspense, useState, type ComponentType } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '../../test/utils'
import PersistentViewStack from '../PersistentViewStack'
import { createPreloadableView } from '../preloadableView'
import type { ViewType } from '../../types'

describe('createPreloadableView 预加载视图包装器', () => {
  it('预热完成后首次渲染同步显示真实内容，不触发 Suspense fallback 且只加载一次', async () => {
    const importer = vi.fn(async () => ({
      default: ({ label }: { label: string }) => <div data-testid="loaded-view">{label}</div>,
    }))
    const view = createPreloadableView(importer, 'LoadedView')
    const LoadedView = view.Component

    await view.preload()
    await view.preload()
    expect(view.isLoaded()).toBe(true)

    render(
      <Suspense fallback={<span data-testid="fallback">loading</span>}>
        <LoadedView label="已预热" />
      </Suspense>
    )

    expect(screen.getByTestId('loaded-view')).toHaveTextContent('已预热')
    expect(screen.queryByTestId('fallback')).not.toBeInTheDocument()
    expect(importer).toHaveBeenCalledTimes(1)
  })

  it('未预热时先渲染空占位，import 完成后自动显示真实内容', async () => {
    let resolveImport!: (module: { default: ComponentType }) => void
    const importer = vi.fn(
      () =>
        new Promise<{ default: ComponentType }>((resolve) => {
          resolveImport = resolve
        })
    )
    const view = createPreloadableView(importer)
    const PendingView = view.Component

    render(
      <Suspense fallback={<span data-testid="fallback">loading</span>}>
        <PendingView />
      </Suspense>
    )

    expect(screen.queryByTestId('ready-view')).not.toBeInTheDocument()
    expect(screen.queryByTestId('fallback')).not.toBeInTheDocument()
    expect(importer).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveImport({ default: () => <div data-testid="ready-view">ready</div> })
    })

    expect(screen.getByTestId('ready-view')).toHaveTextContent('ready')
  })

  it('加载失败时缓存错误并向上层抛出，供 ErrorBoundary 接管', async () => {
    const importer = vi.fn(async () => {
      throw new Error('chunk failed')
    })
    const view = createPreloadableView(importer)

    await expect(view.preload()).rejects.toThrow('chunk failed')
    expect(view.isLoaded()).toBe(false)
    await expect(view.preload()).rejects.toThrow('chunk failed')
    expect(importer).toHaveBeenCalledTimes(1)
  })

  it('预热后的视图经由 PersistentViewStack 首次切入时同步挂载', async () => {
    const view = createPreloadableView(
      async () => ({
        default: () => <div data-testid="local-ready">本地视图</div>,
      }),
      'PreloadedLocal'
    )
    const PreloadedLocal = view.Component
    await view.preload()

    function Harness() {
      const [currentView, setCurrentView] = useState<ViewType>('liked')
      return (
        <div>
          <button type="button" onClick={() => setCurrentView('local')}>
            切到本地
          </button>
          <PersistentViewStack
            currentView={currentView}
            showLyrics={false}
            viewEnterDir="right"
            renderView={(v) =>
              v === 'local' ? <PreloadedLocal /> : <div data-testid={`view-${v}`}>{v}</div>
            }
            renderLyrics={() => <div>歌词页</div>}
          />
        </div>
      )
    }

    render(<Harness />)
    expect(screen.queryByTestId('local-ready')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '切到本地' }))

    expect(screen.getByTestId('local-ready')).toBeVisible()
  })
})
