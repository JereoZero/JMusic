import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import type { CSSProperties } from 'react'

const dismissToastMock = vi.hoisted(() => vi.fn())

vi.mock('sonner', () => ({
  toast: {
    dismiss: dismissToastMock,
  },
}))

import { useMiniToastGuard } from '../useMiniToastGuard'

function Probe({ mini }: { mini: boolean }) {
  const style: CSSProperties | undefined = useMiniToastGuard(mini)
  return <div data-testid="toaster" data-display={style?.display ?? 'visible'} />
}

describe('useMiniToastGuard', () => {
  beforeEach(() => {
    dismissToastMock.mockClear()
  })

  it('进入 / 退出 Mini 时各清空一次 toast，Mini 期间隐藏 Toaster', () => {
    const { rerender, getByTestId } = render(<Probe mini={false} />)
    expect(dismissToastMock).not.toHaveBeenCalled()
    expect(getByTestId('toaster')).toHaveAttribute('data-display', 'visible')

    rerender(<Probe mini={true} />)
    expect(dismissToastMock).toHaveBeenCalledTimes(1)
    expect(getByTestId('toaster')).toHaveAttribute('data-display', 'none')

    rerender(<Probe mini={true} />)
    expect(dismissToastMock).toHaveBeenCalledTimes(1)
    expect(getByTestId('toaster')).toHaveAttribute('data-display', 'none')

    rerender(<Probe mini={false} />)
    expect(dismissToastMock).toHaveBeenCalledTimes(2)
    expect(getByTestId('toaster')).toHaveAttribute('data-display', 'visible')
  })

  it('直接以 Mini 启动时不误清空，仍隐藏 Toaster', () => {
    const { getByTestId } = render(<Probe mini={true} />)
    expect(dismissToastMock).not.toHaveBeenCalled()
    expect(getByTestId('toaster')).toHaveAttribute('data-display', 'none')
  })
})
