import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Logger } from '../utilities/logger'

describe('Logger (McpServer)', () => {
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
    it('calls console.log with [INFO] level', () => {
      Logger.info('hello')
      expect(logSpy).toHaveBeenCalledOnce()
      expect(logSpy.mock.calls[0][0]).toContain('[INFO]')
      expect(logSpy.mock.calls[0][0]).toContain('hello')
    })

    it('uses default context "App" when none provided', () => {
      Logger.info('msg')
      expect(logSpy.mock.calls[0][0]).toContain('[App]')
    })

    it('uses custom context when provided', () => {
      Logger.info('msg', 'McpRoutes')
      expect(logSpy.mock.calls[0][0]).toContain('[McpRoutes]')
    })

    it('includes ISO timestamp', () => {
      Logger.info('msg')
      expect(logSpy.mock.calls[0][0]).toMatch(/\d{4}-\d{2}-\d{2}T/)
    })
  })

  describe('warn()', () => {
    it('calls console.warn with [WARN] level', () => {
      Logger.warn('watch out')
      expect(warnSpy).toHaveBeenCalledOnce()
      expect(warnSpy.mock.calls[0][0]).toContain('[WARN]')
    })

    it('uses custom context', () => {
      Logger.warn('msg', 'ToolRegistration')
      expect(warnSpy.mock.calls[0][0]).toContain('[ToolRegistration]')
    })
  })

  describe('error()', () => {
    it('logs Error message in [ERROR] format', () => {
      Logger.error('AzureFunctionTool', new Error('fetch failed'))
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('[ERROR]'))
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('fetch failed'))
    })

    it('logs the stack trace for Error instances', () => {
      const err = new Error('boom')
      Logger.error('ctx', err)
      expect(errorSpy.mock.calls.length).toBeGreaterThanOrEqual(2)
      expect(errorSpy.mock.calls[1][0]).toContain('Error: boom')
    })

    it('converts non-Error to string', () => {
      Logger.error('ctx', 42)
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('42'))
    })
  })

  describe('debug()', () => {
    it('does not log in production', () => {
      process.env.NODE_ENV = 'production'
      Logger.debug('secret')
      expect(debugSpy).not.toHaveBeenCalled()
    })

    it('logs in development mode', () => {
      process.env.NODE_ENV = 'development'
      Logger.debug('debug info', 'AzureFunctionTool')
      expect(debugSpy).toHaveBeenCalledOnce()
      expect(debugSpy.mock.calls[0][0]).toContain('[DEBUG]')
      expect(debugSpy.mock.calls[0][0]).toContain('debug info')
      expect(debugSpy.mock.calls[0][0]).toContain('[AzureFunctionTool]')
    })
  })
})
