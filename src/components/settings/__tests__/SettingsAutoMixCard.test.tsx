import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '../../../test/utils'
import { IS_PRO_EDITION } from '../../../config/edition'
import AutoMixSettingsCard from '@automix-settings'

describe('AutoMix 设置卡片（edition 隔离）', () => {
  it('标准版不渲染 AutoMix 入口，Pro 版渲染三档与关闭并可切换', () => {
    const onChange = vi.fn()
    const { container } = render(
      <AutoMixSettingsCard primaryColor="#ff8800" automixMode="smooth" onChange={onChange} />
    )

    if (!IS_PRO_EDITION) {
      expect(container).toBeEmptyDOMElement()
      expect(screen.queryByText('AutoMix 自动混音')).not.toBeInTheDocument()
      return
    }

    expect(screen.getByText('AutoMix 自动混音')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '关闭' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '柔滑渐变' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '节拍融合' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(screen.getByRole('button', { name: '滤波冲切' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(screen.getByText(/约 8 秒等功率长交叉/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '节拍融合' }))
    expect(onChange).toHaveBeenCalledWith('beat')
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    expect(onChange).toHaveBeenCalledWith('off')
  })

  it('Pro 版禁用时按钮不可点击，关闭状态不显示档位说明', () => {
    if (!IS_PRO_EDITION) return
    const onChange = vi.fn()
    const { rerender } = render(
      <AutoMixSettingsCard primaryColor="#ff8800" automixMode="off" onChange={onChange} />
    )
    expect(screen.queryByText(/等功率长交叉/)).not.toBeInTheDocument()
    const button = screen.getByRole('button', { name: '柔滑渐变' })
    rerender(
      <AutoMixSettingsCard primaryColor="#ff8800" automixMode="off" disabled onChange={onChange} />
    )
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(onChange).not.toHaveBeenCalled()
  })
})
