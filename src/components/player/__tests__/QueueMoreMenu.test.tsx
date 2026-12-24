import { useRef } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '../../../test/utils'
import { QueueMoreMenu } from '../QueueMoreMenu'

function Harness(props: {
  open: boolean
  disabledClearUpcoming: boolean
  disabledKeepCurrentOnly: boolean
  onToggle: () => void
  onClearUpcoming: () => void
  onKeepCurrentOnly: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  return <QueueMoreMenu containerRef={ref} {...props} />
}

describe('QueueMoreMenu', () => {
  const baseProps = {
    disabledClearUpcoming: false,
    disabledKeepCurrentOnly: false,
    onToggle: vi.fn(),
    onClearUpcoming: vi.fn(),
    onKeepCurrentOnly: vi.fn(),
  }

  it('关闭时：按钮带 aria-haspopup/aria-expanded，不渲染下拉菜单', () => {
    render(<Harness open={false} {...baseProps} />)
    const btn = screen.getByRole('button', { name: '更多队列操作' })
    expect(btn).toHaveAttribute('aria-haspopup', 'menu')
    expect(btn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('展开时：渲染 role=menu 菜单与两个菜单项，aria-expanded 为 true', () => {
    render(<Harness open {...baseProps} />)
    const btn = screen.getByRole('button', { name: '更多队列操作' })
    expect(btn).toHaveAttribute('aria-expanded', 'true')

    const menu = screen.getByRole('menu', { name: '队列操作' })
    expect(menu).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '清空接下来' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: '仅保留当前播放' })).toBeInTheDocument()
  })

  it('点击触发按钮调用 onToggle', () => {
    render(<Harness open={false} {...baseProps} />)
    fireEvent.click(screen.getByRole('button', { name: '更多队列操作' }))
    expect(baseProps.onToggle).toHaveBeenCalledTimes(1)
  })

  it('按条件禁用菜单项', () => {
    render(
      <Harness
        open
        disabledClearUpcoming
        disabledKeepCurrentOnly={false}
        onToggle={baseProps.onToggle}
        onClearUpcoming={baseProps.onClearUpcoming}
        onKeepCurrentOnly={baseProps.onKeepCurrentOnly}
      />
    )
    expect(screen.getByRole('menuitem', { name: '清空接下来' })).toBeDisabled()
    expect(screen.getByRole('menuitem', { name: '仅保留当前播放' })).not.toBeDisabled()

    fireEvent.click(screen.getByRole('menuitem', { name: '清空接下来' }))
    expect(baseProps.onClearUpcoming).not.toHaveBeenCalled()
  })

  it('点击「清空接下来」与「仅保留当前播放」分别触发对应回调', () => {
    render(<Harness open {...baseProps} />)
    fireEvent.click(screen.getByRole('menuitem', { name: '清空接下来' }))
    expect(baseProps.onClearUpcoming).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('menuitem', { name: '仅保留当前播放' }))
    expect(baseProps.onKeepCurrentOnly).toHaveBeenCalledTimes(1)
  })
})
