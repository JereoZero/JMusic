import { useState, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '../../test/utils'
import PersistentViewStack from '../PersistentViewStack'
import { useViewActive } from '../viewActivity'
import type { ViewType } from '../../types'

function ViewProbe({ view }: { view: ViewType }) {
  const [count, setCount] = useState(0)
  const active = useViewActive()
  return (
    <div data-testid={`view-${view}`} data-active={String(active)}>
      <button type="button" data-testid={`inc-${view}`} onClick={() => setCount((v) => v + 1)}>
        +
      </button>
      <span data-testid={`count-${view}`}>{count}</span>
    </div>
  )
}

function Harness() {
  const [view, setView] = useState<ViewType>('liked')
  const [showLyrics, setShowLyrics] = useState(false)
  return (
    <div>
      <button type="button" data-testid="go-liked" onClick={() => setView('liked')}>
        我喜欢
      </button>
      <button type="button" data-testid="go-local" onClick={() => setView('local')}>
        本地
      </button>
      <button type="button" data-testid="go-albums" onClick={() => setView('albums')}>
        专辑
      </button>
      <button type="button" data-testid="toggle-lyrics" onClick={() => setShowLyrics((v) => !v)}>
        歌词
      </button>
      <PersistentViewStack
        currentView={view}
        showLyrics={showLyrics}
        viewEnterDir="left"
        renderView={(v) => <ViewProbe view={v} />}
        renderLyrics={() => <div data-testid="lyrics-probe">歌词页</div>}
      />
    </div>
  )
}

describe('PersistentViewStack 常驻视图容器', () => {
  it('只挂载已访问视图，切回保留 DOM、本地状态与激活 Context', () => {
    render(<Harness />)

    const likedNode = screen.getByTestId('view-liked')
    expect(likedNode).toBeVisible()
    expect(screen.getByTestId('view-liked')).toHaveAttribute('data-active', 'true')
    expect(screen.queryByTestId('view-local')).not.toBeInTheDocument()
    expect(screen.queryByTestId('view-albums')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('inc-liked'))
    fireEvent.click(screen.getByTestId('inc-liked'))
    expect(screen.getByTestId('count-liked')).toHaveTextContent('2')

    fireEvent.click(screen.getByTestId('go-local'))
    expect(screen.queryByTestId('view-liked')).toBeInTheDocument()
    expect(screen.getByTestId('view-liked')).not.toBeVisible()
    expect(screen.getByTestId('view-liked')).toHaveAttribute('data-active', 'false')
    expect(screen.getByTestId('view-local')).toBeVisible()
    expect(screen.getByTestId('view-local')).toHaveAttribute('data-active', 'true')
    expect(screen.getByTestId('count-liked')).toHaveTextContent('2')
    expect(screen.queryByTestId('view-albums')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('inc-local'))
    expect(screen.getByTestId('count-local')).toHaveTextContent('1')

    fireEvent.click(screen.getByTestId('go-albums'))
    expect(screen.getByTestId('view-liked')).not.toBeVisible()
    expect(screen.getByTestId('view-local')).not.toBeVisible()
    expect(screen.getByTestId('view-albums')).toBeVisible()
    expect(screen.getByTestId('view-albums')).toHaveAttribute('data-active', 'true')

    fireEvent.click(screen.getByTestId('go-liked'))
    expect(screen.getByTestId('view-liked')).toBe(likedNode)
    expect(screen.getByTestId('view-liked')).toBeVisible()
    expect(screen.getByTestId('view-liked')).toHaveAttribute('data-active', 'true')
    expect(screen.getByTestId('count-liked')).toHaveTextContent('2')
    expect(screen.getByTestId('view-local')).not.toBeVisible()
    expect(screen.getByTestId('count-local')).toHaveTextContent('1')
    expect(screen.getByTestId('view-albums')).not.toBeVisible()
  })

  it('打开歌词页只隐藏当前视图而不卸载，关闭后恢复原视图与状态', () => {
    render(<Harness />)
    fireEvent.click(screen.getByTestId('go-local'))
    fireEvent.click(screen.getByTestId('inc-local'))
    const localNode = screen.getByTestId('view-local')

    fireEvent.click(screen.getByTestId('toggle-lyrics'))
    expect(screen.getByTestId('lyrics-probe')).toBeVisible()
    expect(screen.getByTestId('view-local')).toBe(localNode)
    expect(screen.getByTestId('view-local')).not.toBeVisible()
    expect(screen.getByTestId('view-local')).toHaveAttribute('data-active', 'false')

    fireEvent.click(screen.getByTestId('toggle-lyrics'))
    expect(screen.queryByTestId('lyrics-probe')).not.toBeInTheDocument()
    expect(screen.getByTestId('view-local')).toBe(localNode)
    expect(screen.getByTestId('view-local')).toBeVisible()
    expect(screen.getByTestId('view-local')).toHaveAttribute('data-active', 'true')
    expect(screen.getByTestId('count-local')).toHaveTextContent('1')
  })

  it('切换视图只更新激活态，不重建已访问视图元素或重渲染未变化视图', () => {
    const viewRenders: ViewType[] = []
    const renderView = vi.fn((view: ViewType) => (
      <ViewRenderProbe view={view} onRender={(target) => viewRenders.push(target)} />
    ))

    function StableHarness() {
      const [view, setView] = useState<ViewType>('liked')
      return (
        <div>
          <button type="button" data-testid="stable-local" onClick={() => setView('local')}>
            本地
          </button>
          <button type="button" data-testid="stable-liked" onClick={() => setView('liked')}>
            我喜欢
          </button>
          <PersistentViewStack
            currentView={view}
            showLyrics={false}
            viewEnterDir="left"
            renderView={renderView}
            renderLyrics={() => null}
          />
        </div>
      )
    }

    render(<StableHarness />)
    expect(renderView).toHaveBeenCalledTimes(1)
    expect(viewRenders).toEqual(['liked'])

    fireEvent.click(screen.getByTestId('stable-local'))
    expect(renderView).toHaveBeenCalledTimes(2)
    expect(viewRenders).toEqual(['liked', 'local'])

    fireEvent.click(screen.getByTestId('stable-liked'))
    expect(renderView).toHaveBeenCalledTimes(2)
    expect(viewRenders).toEqual(['liked', 'local'])
    expect(screen.getByTestId('stable-probe-liked')).toBeVisible()
    expect(screen.getByTestId('stable-probe-local')).not.toBeVisible()
  })

  it('首次显示不播放动画，重新激活时按方向播放并支持同方向重复触发', () => {
    const animate = vi.fn((..._args: unknown[]) => ({
      cancel: vi.fn(),
      addEventListener: vi.fn(),
    }))
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: animate,
    })

    render(<Harness />)
    expect(animate).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('go-local'))
    expect(animate).toHaveBeenCalledTimes(1)
    expect(animate.mock.calls[0]?.[0]).toEqual([
      { opacity: 0, transform: 'translate3d(18px, 0, 0) scale(0.995)' },
      { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
    ])

    fireEvent.click(screen.getByTestId('go-albums'))
    expect(animate).toHaveBeenCalledTimes(2)

    // 连续两次同方向切页也必须重新触发，不能只依赖 CSS 类切换。
    fireEvent.click(screen.getByTestId('go-liked'))
    expect(animate).toHaveBeenCalledTimes(3)
    const thirdCall = animate.mock.calls[2] as unknown[] | undefined
    expect((thirdCall?.[0] as Keyframe[] | undefined)?.[0]).toMatchObject({
      transform: 'translate3d(18px, 0, 0) scale(0.995)',
    })

    delete (Element.prototype as { animate?: unknown }).animate
  })

  it('renderView 引用变化时已访问视图重新生成内容', () => {
    const renderFirst = vi.fn((view: ViewType) => <div data-testid={`first-${view}`}>{view}</div>)
    const renderSecond = vi.fn((view: ViewType) => <div data-testid={`second-${view}`}>{view}</div>)

    function SwitchableHarness({ renderView }: { renderView: (view: ViewType) => ReactNode }) {
      const [view, setView] = useState<ViewType>('liked')
      return (
        <div>
          <button type="button" data-testid="new-renderer" onClick={() => setView('local')}>
            切页
          </button>
          <PersistentViewStack
            currentView={view}
            showLyrics={false}
            viewEnterDir="left"
            renderView={renderView}
            renderLyrics={() => null}
          />
        </div>
      )
    }

    const { rerender } = render(<SwitchableHarness renderView={renderFirst} />)
    expect(screen.getByTestId('first-liked')).toBeVisible()
    rerender(<SwitchableHarness renderView={renderSecond} />)
    expect(screen.getByTestId('second-liked')).toBeVisible()
    expect(renderSecond).toHaveBeenCalledTimes(1)
  })

  it('歌词打开期间父组件重渲染不重建歌词元素', () => {
    const renderLyrics = vi.fn(() => <div data-testid="stable-lyrics">歌词</div>)

    function LyricsHarness() {
      const [view, setView] = useState<ViewType>('liked')
      const [tick, setTick] = useState(0)
      return (
        <div>
          <span data-testid="lyrics-tick">{tick}</span>
          <button type="button" data-testid="lyrics-rerender" onClick={() => setTick((v) => v + 1)}>
            重渲染
          </button>
          <button type="button" data-testid="lyrics-switch" onClick={() => setView('local')}>
            切本地
          </button>
          <PersistentViewStack
            currentView={view}
            showLyrics
            viewEnterDir="left"
            renderView={(v) => <div data-testid={`lyrics-view-${v}`}>{v}</div>}
            renderLyrics={renderLyrics}
          />
        </div>
      )
    }

    render(<LyricsHarness />)
    expect(renderLyrics).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByTestId('lyrics-rerender'))
    fireEvent.click(screen.getByTestId('lyrics-switch'))
    expect(renderLyrics).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('stable-lyrics')).toBeVisible()
  })
})

function ViewRenderProbe({
  view,
  onRender,
}: {
  view: ViewType
  onRender: (view: ViewType) => void
}) {
  onRender(view)
  return <div data-testid={`stable-probe-${view}`}>{view}</div>
}
