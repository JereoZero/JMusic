import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../core', () => ({ invokeRaw: vi.fn() }))

import { invokeRaw } from '../../core'
import { DEFAULT_INVOKE_TIMEOUT_MS, InvokeTimeoutError, invokeApi, invokeWriteApi } from '../types'

const invokeRawMock = vi.mocked(invokeRaw)

describe('invokeApi / invokeWriteApi', () => {
  beforeEach(() => {
    invokeRawMock.mockReset()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('reads unwrap ApiResponse data and use invokeRaw transport', async () => {
    invokeRawMock.mockResolvedValueOnce({ success: true, data: 42 } as never)

    await expect(invokeApi<number>('get_answer', { id: 1 })).resolves.toBe(42)
    expect(invokeRawMock).toHaveBeenCalledWith('get_answer', { id: 1 })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('read timeout rejects with InvokeTimeoutError and does not mark outcome unknown', async () => {
    invokeRawMock.mockReturnValueOnce(new Promise<never>(() => {}) as never)

    const pending = invokeApi('get_slow', undefined, 50)
    const assertion = expect(pending).rejects.toMatchObject({
      name: 'InvokeTimeoutError',
      command: 'get_slow',
      timeoutMs: 50,
      mode: 'read',
      outcomeUnknown: false,
    })

    await vi.advanceTimersByTimeAsync(50)
    await assertion
  })

  it('write commands have no default frontend timeout, so slow backend commits still resolve', async () => {
    let resolveRaw!: (value: { success: boolean; data: string }) => void
    invokeRawMock.mockImplementationOnce(
      () =>
        new Promise<{ success: boolean; data: string }>((resolve) => {
          resolveRaw = resolve
        }) as never
    )

    const pending = invokeWriteApi<string>('set_setting', { key: 'a', value: 'b' })
    let settled = false
    void pending.then(() => {
      settled = true
    })

    await vi.advanceTimersByTimeAsync(DEFAULT_INVOKE_TIMEOUT_MS * 2)
    expect(settled).toBe(false)
    expect(vi.getTimerCount()).toBe(0)

    resolveRaw({ success: true, data: 'done' })
    await expect(pending).resolves.toBe('done')
  })

  it('write commands with explicit timeout throw outcomeUnknown error', async () => {
    invokeRawMock.mockReturnValueOnce(new Promise<never>(() => {}) as never)

    const pending = invokeWriteApi('set_slow', {}, 30)
    const assertion = expect(pending).rejects.toMatchObject({
      name: 'InvokeTimeoutError',
      command: 'set_slow',
      timeoutMs: 30,
      mode: 'write',
      outcomeUnknown: true,
    })

    await vi.advanceTimersByTimeAsync(30)
    await assertion
  })

  it('surfaces backend success=false error and undefined data', async () => {
    invokeRawMock.mockResolvedValueOnce({ success: false, error: 'db busy' } as never)
    await expect(invokeApi('get_x')).rejects.toThrow('db busy')

    invokeRawMock.mockResolvedValueOnce({ success: true } as never)
    await expect(invokeApi('get_x')).rejects.toThrow('返回数据为空')
  })

  it('InvokeTimeoutError carries human-readable mode-specific message', () => {
    expect(new InvokeTimeoutError('get_x', 15000, 'read').message).toBe('操作超时: get_x (15s)')
    expect(new InvokeTimeoutError('set_x', 15000, 'write').message).toContain('结果可能已提交')
  })
})
