import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '../../test/utils'
import { useAnchoredOverlay } from '../useAnchoredOverlay'

function Probe({
  open,
  onClose,
  closeOnScroll = 'always',
}: {
  open: boolean
  onClose: () => void
  closeOnScroll?: 'always' | 'outside' | false
}) {
  const { ref, position } = useAnchoredOverlay({
    open,
    point: { x: 100, y: 100 },
    onClose,
    estimate: { width: 200, height: 200 },
    closeOnScroll,
  })
  return <div ref={ref} data-testid="probe" style={{ left: position?.left, top: position?.top }} />
}

describe('useAnchoredOverlay', () => {
  it('打开时把光标位置夹取到视口内', () => {
    const onClose = vi.fn()
    render(<Probe open onClose={onClose} />)
    const probe = screen.getByTestId('probe')
    expect(probe.style.left).toBe('100px')
    expect(probe.style.top).toBe('100px')
  })

  it('浮层内部 pointerdown 不关闭，外部 pointerdown 关闭', () => {
    const onClose = vi.fn()
    render(<Probe open onClose={onClose} />)
    const probe = screen.getByTestId('probe')

    fireEvent.pointerDown(probe)
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.pointerDown(document.body)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Esc 关闭浮层（走全局分层栈）', () => {
    const onClose = vi.fn()
    render(<Probe open onClose={onClose} />)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('窗口 resize 关闭浮层', () => {
    const onClose = vi.fn()
    render(<Probe open onClose={onClose} />)
    fireEvent.resize(window)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closeOnScroll=always：任意滚动都关闭', () => {
    const onClose = vi.fn()
    render(<Probe open onClose={onClose} closeOnScroll="always" />)
    fireEvent.scroll(window)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closeOnScroll=outside：浮层内滚动不关，浮层外滚动关闭', () => {
    const onClose = vi.fn()
    render(<Probe open onClose={onClose} closeOnScroll="outside" />)
    const probe = screen.getByTestId('probe')

    fireEvent.scroll(probe)
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.scroll(document.body)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('关闭状态下不监听外部事件', () => {
    const onClose = vi.fn()
    render(<Probe open={false} onClose={onClose} />)
    fireEvent.pointerDown(document.body)
    fireEvent.scroll(window)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
  })
})
