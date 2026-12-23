import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers: Record<string, Function> = {}

vi.mock('@azure/functions', () => ({
  app: {
    http: (_name: string, opts: { handler: Function }) => {
      handlers['checkDuplicate'] = opts.handler
    },
  },
  HttpRequest: class { },
  HttpResponseInit: class { },
  InvocationContext: class { },
}))

vi.mock('../src/services/duplicateCheckService', () => ({
  checkDuplicate: vi.fn(),
}))

describe('checkDuplicateTool', () => {
  let checkDuplicate: ReturnType<typeof vi.fn>
  let ctx: { log: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }

  beforeEach(async () => {
    vi.resetModules()
    vi.mock('@azure/functions', () => ({
      app: {
        http: (_name: string, opts: { handler: Function }) => {
          handlers['checkDuplicate'] = opts.handler
        },
      },
    }))
    vi.mock('../src/services/duplicateCheckService', () => ({
      checkDuplicate: vi.fn(),
    }))
    await import('../src/functions/checkDuplicateTool')
    const mod = await import('../src/services/duplicateCheckService')
    checkDuplicate = mod.checkDuplicate as ReturnType<typeof vi.fn>
    ctx = { log: vi.fn(), error: vi.fn() }
  })

  function makeRequest(body: unknown) {
    return {
      json: body instanceof Error
        ? vi.fn().mockRejectedValue(body)
        : vi.fn().mockResolvedValue(body),
    }
  }

  it('returns 400 for invalid JSON body', async () => {
    const req = makeRequest(new SyntaxError('bad json'))
    const resp = await handlers['checkDuplicate'](req, ctx)
    expect(resp.status).toBe(400)
    expect(resp.jsonBody.error).toMatch(/Invalid JSON/)
  })

  it('returns 400 when required fields are missing', async () => {
    const req = makeRequest({ tenantId: 't1' })
    const resp = await handlers['checkDuplicate'](req, ctx)
    expect(resp.status).toBe(400)
    expect(resp.jsonBody.error).toMatch(/Missing required fields/)
  })

  it('returns 400 when siteUrl is missing', async () => {
    const req = makeRequest({ tenantId: 't1', documentId: 'd1', fileName: 'f.pdf' })
    const resp = await handlers['checkDuplicate'](req, ctx)
    expect(resp.status).toBe(400)
  })

  it('returns 200 with result when checkDuplicate succeeds', async () => {
    const result = { isDuplicate: false, movedToDuplicate: false, documentId: 'd1', fileName: 'f.pdf', checkedAt: '2024-01-01' }
    checkDuplicate.mockResolvedValueOnce(result)
    const req = makeRequest({ tenantId: 't1', siteUrl: 'https://site', documentId: 'd1', fileName: 'f.pdf' })
    const resp = await handlers['checkDuplicate'](req, ctx)
    expect(resp.status).toBe(200)
    expect(resp.jsonBody).toEqual(result)
    expect(checkDuplicate).toHaveBeenCalledWith({ tenantId: 't1', siteUrl: 'https://site', documentId: 'd1', fileName: 'f.pdf' })
  })

  it('returns 500 when checkDuplicate throws', async () => {
    checkDuplicate.mockRejectedValueOnce(new Error('network error'))
    const req = makeRequest({ tenantId: 't1', siteUrl: 'https://site', documentId: 'd1', fileName: 'f.pdf' })
    const resp = await handlers['checkDuplicate'](req, ctx)
    expect(resp.status).toBe(500)
    expect(resp.jsonBody.error).toMatch(/Internal server error/)
  })

  it('logs start and completion messages', async () => {
    checkDuplicate.mockResolvedValueOnce({ isDuplicate: true, movedToDuplicate: true, documentId: 'd1', fileName: 'f.pdf', checkedAt: '' })
    const req = makeRequest({ tenantId: 't1', siteUrl: 'https://site', documentId: 'd1', fileName: 'f.pdf' })
    const consoleSpy = vi.spyOn(console, 'log')
    await handlers['checkDuplicate'](req, ctx)
    expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('checkDuplicateTool'))
    expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('isDuplicate=true'))
  })
})
