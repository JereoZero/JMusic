import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '../../../test/utils'
import ThemeColorSection from '../ThemeColorSection'
import { useThemeStore } from '../../../stores/themeStore'

describe('ThemeColorSection', () => {
  beforeEach(() => {
    useThemeStore.setState({
      currentThemeId: 'adaptive',
      customColor: '#8b5cf6',
      adaptiveColor: null,
    })
  })

  it('渲染主题色色块、Logo 开关，默认不弹取色浮层', () => {
    render(<ThemeColorSection />)

    expect(screen.getByRole('heading', { name: '主题色' })).toBeInTheDocument()
    const labels = ['随专辑变色', '蓝色', '橙色', '青绿', '自定义主题色', '自由选色主题色']
    for (const label of labels) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument()
    }
    expect(screen.getByRole('switch', { name: 'Logo 跟随主题变色' })).toBeInTheDocument()

    expect(screen.queryByRole('dialog', { name: '自定义主题色取色' })).toBeNull()
    expect(screen.queryByRole('dialog', { name: '自由选色主题色取色' })).toBeNull()
  })

  it('点击自定义入口弹出色板浮层并切到 custom', () => {
    render(<ThemeColorSection />)

    fireEvent.click(screen.getByRole('button', { name: '自定义主题色' }))

    expect(useThemeStore.getState().currentThemeId).toBe('custom')
    expect(screen.getByRole('dialog', { name: '自定义主题色取色' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: '自由选色主题色取色' })).toBeNull()
  })

  it('点击自由选色入口弹出全色域色盘浮层并切到 custom', () => {
    render(<ThemeColorSection />)

    fireEvent.click(screen.getByRole('button', { name: '自由选色主题色' }))

    expect(useThemeStore.getState().currentThemeId).toBe('custom')
    expect(screen.getByRole('dialog', { name: '自由选色主题色取色' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: '自定义主题色取色' })).toBeNull()
  })
})
