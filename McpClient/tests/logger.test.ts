import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Logger } from '../utilities/logger'

describe('Logger', () => {
  let logSpy: ReturnType<typeof vi.spyOn>
  let warnSpy: ReturnType<typeof vi.spyOn>
  let errorSpy: ReturnType<typeof vi.spyOn>
  let debugSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
    delete process.env.NODE_ENV
  })

  describe('info()', () => {
    it('calls console.log with formatted message', () => {
      Logger.info('hello world')
      expect(logSpy).toHaveBeenCalledOnce()
      const output = logSpy.mock.calls[0][0] as string
      expect(output).toContain('[INFO]')
      expect(output).toContain('[App]')
      expect(output).toContain('hello world')
    })

    it('uses custom context when provided', () => {
      Logger.info('test msg', 'MyService')
      const output = logSpy.mock.calls[0][0] as string
      expect(output).toContain('[MyService]')
    })

    it('includes a timestamp in ISO format', () => {
      Logger.info('ts check')
      const output = logSpy.mock.calls[0][0] as string
      expect(output).toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
    })
  })

  describe('warn()', () => {
    it('calls console.warn with [WARN] level', () => {
      Logger.warn('warning message')
      expect(warnSpy).toHaveBeenCalledOnce()
      const output = warnSpy.mock.calls[0][0] as string
      expect(output).toContain('[WARN]')
      expect(output).toContain('warning message')
    })

    it('uses custom context', () => {
      Logger.warn('oops', 'NetworkLayer')
      const output = warnSpy.mock.calls[0][0] as string
      expect(output).toContain('[NetworkLayer]')
    })
  })

  describe('error()', () => {
    it('logs error message from Error instance', () => {
      const err = new Error('something failed')
      Logger.error('ServiceA', err)
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('[ERROR]'))
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('something failed'))
    })

    it('also logs the stack trace when available', () => {
      const err = new Error('with stack')
      Logger.error('ServiceB', err)
      // stack is logged in a second call
      const calls = errorSpy.mock.calls
      expect(calls.length).toBeGreaterThanOrEqual(2)
      expect(calls[1][0]).toContain('Error: with stack')
    })

    it('converts non-Error values to string', () => {
      Logger.error('Ctx', 'plain string error')
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('plain string error'))
    })

    it('converts object errors to string', () => {
      Logger.error('Ctx', { code: 42 })
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('[object Object]'))
    })

    it('uses context as first bracket in output', () => {
      Logger.error('MyContext', new Error('e'))
      const output = errorSpy.mock.calls[0][0] as string
      expect(output).toContain('[MyContext]')
    })
  })

  describe('debug()', () => {
    it('does NOT log when NODE_ENV is not "development"', () => {
      process.env.NODE_ENV = 'production'
      Logger.debug('secret debug')
      expect(debugSpy).not.toHaveBeenCalled()
    })

    it('logs when NODE_ENV is "development"', () => {
      process.env.NODE_ENV = 'development'
      Logger.debug('debug message')
      expect(debugSpy).toHaveBeenCalledOnce()
      const output = debugSpy.mock.calls[0][0] as string
      expect(output).toContain('[DEBUG]')
      expect(output).toContain('debug message')
    })

    it('uses custom context in development mode', () => {
      process.env.NODE_ENV = 'development'
      Logger.debug('msg', 'DebugCtx')
      const output = debugSpy.mock.calls[0][0] as string
      expect(output).toContain('[DebugCtx]')
    })
  })
})
