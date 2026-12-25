import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTauriCoreMock } from '../../test/tauriMocks'

const invokeMock = vi.fn((..._args: unknown[]) => Promise.resolve(undefined))
let tauri = true

vi.mock('@tauri-apps/api/core', () =>
  createTauriCoreMock({
    invoke: (...args: unknown[]) => invokeMock(...args),
    isTauri: () => tauri,
  })
)

import {
  formatUnknownError,
  reportFrontendError,
  reportFrontendLog,
  resetDiagnosticsStateForTests,
} from '../diagnostics'

describe('diagnostics', () => {
  beforeEach(() => {
    invokeMock.mockClear()
    tauri = true
    resetDiagnosticsStateForTests()
  })

  it('formats Error / string / object values', () => {
    const err = new TypeError('boom')
    expect(formatUnknownError(err)).toContain('TypeError: boom')
    expect(formatUnknownError('plain')).toBe('plain')
    expect(formatUnknownError({ code: 1 })).toBe('{"code":1}')
  })

  it('forwards frontend errors with stack detail to log_frontend', () => {
    const err = new Error('render failed')
    reportFrontendError('ErrorBoundary', err, 'componentStack')
    expect(invokeMock).toHaveBeenCalledTimes(1)
    const [cmd, args] = invokeMock.mock.calls[0] as unknown as [string, Record<string, string>]
    expect(cmd).toBe('log_frontend')
    expect(args.level).toBe('ERROR')
    expect(args.message).toBe('[ErrorBoundary]')
    expect(args.detail).toContain('Error: render failed')
    expect(args.detail).toContain('componentStack')
  })

  it('deduplicates identical reports within the window', () => {
    reportFrontendLog('ERROR', 'same message', 'detail')
    reportFrontendLog('ERROR', 'same message', 'detail')
    expect(invokeMock).toHaveBeenCalledTimes(1)
  })

  it('is a no-op outside Tauri runtime', () => {
    tauri = false
    reportFrontendLog('ERROR', 'not in tauri')
    expect(invokeMock).not.toHaveBeenCalled()
  })

  it('swallows invoke rejections without throwing', async () => {
    invokeMock.mockImplementationOnce((..._args: unknown[]) => Promise.reject(new Error('offline')))
    expect(() => reportFrontendLog('ERROR', 'will reject')).not.toThrow()
    await Promise.resolve()
  })
})
