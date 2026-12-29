import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { toast } from 'sonner'
import AuraToaster from '../AuraToaster'

describe('AuraToaster', () => {
  afterEach(() => {
    act(() => {
      toast.dismiss()
    })
  })

  it('renders a compact top-center toaster and displays operation feedback', async () => {
    render(<AuraToaster />)

    act(() => {
      toast('已添加到「我喜欢」')
    })

    expect(await screen.findByText('已添加到「我喜欢」')).toBeInTheDocument()

    const toaster = document.querySelector('[data-sonner-toaster]')
    expect(toaster).toHaveAttribute('data-y-position', 'top')
    expect(toaster).toHaveAttribute('data-x-position', 'center')
    expect(toaster).toHaveAttribute('data-sonner-theme', 'dark')
  })
})
