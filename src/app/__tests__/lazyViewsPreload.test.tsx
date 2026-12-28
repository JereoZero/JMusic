import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '../../test/utils'
import { LocalView } from '../lazyViews'
import { loadLocalView } from '../viewLoaders'

vi.mock('../../views/LocalView', () => ({
  default: () => <div data-testid="local-stub">LocalView stub</div>,
}))

describe('lazyViews 顶层视图预加载接线', () => {
  it('loadLocalView 预热后 LocalView 首次渲染同步挂载', async () => {
    await loadLocalView()

    render(<LocalView />)

    expect(screen.getByTestId('local-stub')).toHaveTextContent('LocalView stub')
  })
})
