import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { withRetry, PAGE_LOAD_RETRY_POLICY } from '../utilities/retryPolicy'

const policy = { maxAttempts: 3, initialDelayMs: 100, backoffFactor: 2, maxDelayMs: 150 }

describe('withRetry', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('returns immediately on success', async () => {
    const op = vi.fn().mockResolvedValue('ok')
    await expect(withRetry(op, policy)).resolves.toBe('ok')
    expect(op).toHaveBeenCalledTimes(1)
  })

  it('retries with capped backoff until success', async () => {
    const op = vi.fn().mockRejectedValueOnce(new Error('a')).mockRejectedValueOnce(new Error('b')).mockResolvedValue('ok')
    const promise = withRetry(op, policy)
    await vi.advanceTimersByTimeAsync(99)
    expect(op).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(op).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(150) // 200 capped to 150
    await expect(promise).resolves.toBe('ok')
    expect(op).toHaveBeenCalledTimes(3)
  })

  it('throws the last error after exhausting attempts', async () => {
    const op = vi.fn().mockRejectedValue(new Error('boom'))
    const promise = withRetry(op, policy)
    const assertion = expect(promise).rejects.toThrow('boom')
    await vi.runAllTimersAsync()
    await assertion
    expect(op).toHaveBeenCalledTimes(3)
  })

  it('stops when shouldRetry returns false', async () => {
    const op = vi.fn().mockRejectedValue(new Error('fatal'))
    await expect(withRetry(op, { ...policy, shouldRetry: () => false })).rejects.toThrow('fatal')
    expect(op).toHaveBeenCalledTimes(1)
  })

  it('exposes a default page load policy', () => {
    expect(PAGE_LOAD_RETRY_POLICY.maxAttempts).toBe(3)
  })
})
