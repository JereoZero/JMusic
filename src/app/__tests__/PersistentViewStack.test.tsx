import { useState } from 'react'
import { describe, expect, it } from 'vitest'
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
        viewEnterDir="right"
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
})
