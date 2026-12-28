import { Activity, useEffect, useState } from 'react'
import { describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen } from '../test/utils'
import { createStore, useStore } from 'zustand'
import { ViewActiveContext, useViewActive } from '../app/viewActivity'

function Probe({ name, log }: { name: string; log: string[] }) {
  const [count, setCount] = useState(0)

  useEffect(() => {
    log.push(`setup:${name}`)
    return () => {
      log.push(`cleanup:${name}`)
    }
  }, [name, log])

  return (
    <div data-testid={`probe-${name}`}>
      <button type="button" data-testid={`inc-${name}`} onClick={() => setCount((v) => v + 1)}>
        增加
      </button>
      <span data-testid={`count-${name}`}>{count}</span>
    </div>
  )
}

function Harness({ active, log }: { active: 'a' | 'b'; log: string[] }) {
  return (
    <div>
      <Activity mode={active === 'a' ? 'visible' : 'hidden'}>
        <Probe name="a" log={log} />
      </Activity>
      <Activity mode={active === 'b' ? 'visible' : 'hidden'}>
        <Probe name="b" log={log} />
      </Activity>
    </div>
  )
}

describe('View 常驻契约：React Activity 在当前 React 版本的行为', () => {
  it('隐藏保留 DOM 与本地状态，只清理/重建 Effects，并按可见性隐藏', () => {
    const log: string[] = []
    const { rerender } = render(<Harness active="a" log={log} />)

    const nodeA = screen.getByTestId('probe-a')
    expect(screen.getByTestId('probe-a')).toBeVisible()
    expect(log.filter((entry) => entry === 'setup:a')).toHaveLength(1)
    // 初始隐藏的视图只挂载 DOM，不运行 Effects，直到第一次变为可见
    expect(log).not.toContain('setup:b')

    fireEvent.click(screen.getByTestId('inc-a'))
    expect(screen.getByTestId('count-a')).toHaveTextContent('1')

    rerender(<Harness active="b" log={log} />)

    expect(screen.getByTestId('probe-a')).toBe(nodeA)
    expect(screen.getByTestId('probe-a')).not.toBeVisible()
    expect(screen.getByTestId('probe-b')).toBeVisible()
    expect(log).toContain('cleanup:a')
    expect(log).toContain('setup:b')

    fireEvent.click(screen.getByTestId('inc-b'))
    expect(screen.getByTestId('count-b')).toHaveTextContent('1')

    rerender(<Harness active="a" log={log} />)

    expect(screen.getByTestId('probe-a')).toBe(nodeA)
    expect(screen.getByTestId('probe-a')).toBeVisible()
    expect(screen.getByTestId('count-a')).toHaveTextContent('1')
    expect(screen.getByTestId('count-b')).toHaveTextContent('1')
    expect(log.filter((entry) => entry === 'setup:a')).toHaveLength(2)
    expect(log.filter((entry) => entry === 'cleanup:b')).toHaveLength(1)
  })

  it('隐藏期间外部 store 更新后，重新显示时能读到最新快照', () => {
    const store = createStore<{ count: number }>(() => ({ count: 0 }))

    function StoreProbe() {
      const count = useStore(store, (state) => state.count)
      return <span data-testid="store-count">{count}</span>
    }

    function StoreHarness({ active }: { active: 'a' | 'b' }) {
      return (
        <div>
          <Activity mode={active === 'a' ? 'visible' : 'hidden'}>
            <StoreProbe />
          </Activity>
          <div data-testid="other-panel">其他视图</div>
        </div>
      )
    }

    const { rerender } = render(<StoreHarness active="a" />)
    expect(screen.getByTestId('store-count')).toHaveTextContent('0')

    rerender(<StoreHarness active="b" />)
    act(() => {
      store.setState({ count: 7 })
    })

    rerender(<StoreHarness active="a" />)
    expect(screen.getByTestId('store-count')).toHaveTextContent('7')
  })

  it('视图激活 Context 在外层 Provider 与 Activity 同一次更新切换时同步传给隐藏子组件', () => {
    function ActiveProbe() {
      const active = useViewActive()
      return <span data-testid="active-flag">{String(active)}</span>
    }

    function ContextHarness({ visible }: { visible: boolean }) {
      return (
        <ViewActiveContext.Provider value={visible}>
          <Activity mode={visible ? 'visible' : 'hidden'}>
            <ActiveProbe />
          </Activity>
        </ViewActiveContext.Provider>
      )
    }

    const { rerender } = render(<ContextHarness visible />)
    expect(screen.getByTestId('active-flag')).toHaveTextContent('true')
    expect(screen.getByTestId('active-flag')).toBeVisible()

    rerender(<ContextHarness visible={false} />)
    expect(screen.getByTestId('active-flag')).toHaveTextContent('false')
    expect(screen.getByTestId('active-flag')).not.toBeVisible()

    rerender(<ContextHarness visible />)
    expect(screen.getByTestId('active-flag')).toHaveTextContent('true')
    expect(screen.getByTestId('active-flag')).toBeVisible()
  })
})
