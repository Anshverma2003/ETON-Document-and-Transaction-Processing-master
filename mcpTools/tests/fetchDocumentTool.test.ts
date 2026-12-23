import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers: Record<string, Function> = {}

vi.mock('@azure/functions', () => ({
  app: {
    http: (_name: string, opts: { handler: Function }) => {
      handlers['fetchDocument'] = opts.handler
    },
  },
}))

vi.mock('../src/services/sharePointService', () => ({
  fetchDocument: vi.fn(),
}))

vi.mock('../src/utilities/statusUpdateHelper', () => ({
  callFileStatusUpdate: vi.fn().mockResolvedValue(undefined),
}))

describe('fetchDocumentTool', () => {
  let fetchDocument: ReturnType<typeof vi.fn>
  let callFileStatusUpdate: ReturnType<typeof vi.fn>
  let ctx: { log: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }

  beforeEach(async () => {
    vi.resetModules()
    vi.mock('@azure/functions', () => ({
      app: {
        http: (_name: string, opts: { handler: Function }) => {
          handlers['fetchDocument'] = opts.handler
        },
      },
    }))
    vi.mock('../src/services/sharePointService', () => ({
      fetchDocument: vi.fn(),
    }))
    vi.mock('../src/utilities/statusUpdateHelper', () => ({
      callFileStatusUpdate: vi.fn().mockResolvedValue(undefined),
    }))

    await import('../src/functions/fetchDocumentTool')
    const spMod = await import('../src/services/sharePointService')
    fetchDocument = spMod.fetchDocument as ReturnType<typeof vi.fn>
    const suMod = await import('../src/utilities/statusUpdateHelper')
    callFileStatusUpdate = suMod.callFileStatusUpdate as ReturnType<typeof vi.fn>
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
    const req = makeRequest(new SyntaxError('bad'))
    const resp = await handlers['fetchDocument'](req, ctx)
    expect(resp.status).toBe(400)
    expect(resp.jsonBody.error).toMatch(/Invalid JSON/)
  })

  it('returns 400 when tenantId is missing', async () => {
    const req = makeRequest({ documentId: 'd1', documentUrl: 'https://url' })
    const resp = await handlers['fetchDocument'](req, ctx)
    expect(resp.status).toBe(400)
    expect(resp.jsonBody.error).toMatch(/Missing required fields/)
  })

  it('returns 400 when documentId is missing', async () => {
    const req = makeRequest({ tenantId: 't1', documentUrl: 'https://url' })
    const resp = await handlers['fetchDocument'](req, ctx)
    expect(resp.status).toBe(400)
  })

  it('returns 400 when documentUrl is missing', async () => {
    const req = makeRequest({ tenantId: 't1', documentId: 'd1' })
    const resp = await handlers['fetchDocument'](req, ctx)
    expect(resp.status).toBe(400)
  })

  it('returns 200 and calls status update on success', async () => {
    const docResult = {
      documentId: 'd1', tenantId: 't1', fileName: 'test.pdf',
      contentMarkdown: '# Content', fetchedAt: '2024-01-01', contentType: 'application/pdf',
    }
    fetchDocument.mockResolvedValueOnce(docResult)

    const body = { tenantId: 't1', documentId: 'd1', documentUrl: 'https://dl', siteUrl: 'https://site', fileName: 'test.pdf' }
    const resp = await handlers['fetchDocument'](makeRequest(body), ctx)

    expect(resp.status).toBe(200)
    expect(resp.jsonBody).toEqual(docResult)
    expect(callFileStatusUpdate).toHaveBeenCalledWith(expect.objectContaining({
      status: 'Read Complete',
      tenantId: 't1',
      documentId: 'd1',
    }))
  })

  it('returns 500 and calls failure status update when fetchDocument throws', async () => {
    fetchDocument.mockRejectedValueOnce(new Error('download failed'))

    const body = { tenantId: 't1', documentId: 'd1', documentUrl: 'https://dl', siteUrl: 'https://site' }
    const resp = await handlers['fetchDocument'](makeRequest(body), ctx)

    expect(resp.status).toBe(500)
    expect(callFileStatusUpdate).toHaveBeenCalledWith(expect.objectContaining({
      status: 'Read Failed',
      remarks: 'download failed',
    }))
  })

  it('uses empty string for siteUrl when not provided', async () => {
    fetchDocument.mockResolvedValueOnce({ documentId: 'd1', tenantId: 't1', fileName: 'f.pdf', contentMarkdown: '', fetchedAt: '', contentType: '' })
    const body = { tenantId: 't1', documentId: 'd1', documentUrl: 'https://dl' }
    await handlers['fetchDocument'](makeRequest(body), ctx)

    expect(callFileStatusUpdate).toHaveBeenCalledWith(expect.objectContaining({ siteUrl: '' }))
  })

  it('logs triggered and success messages', async () => {
    fetchDocument.mockResolvedValueOnce({ documentId: 'd1', tenantId: 't1', fileName: 'f.pdf', contentMarkdown: '', fetchedAt: '', contentType: '' })
    const body = { tenantId: 't1', documentId: 'd1', documentUrl: 'https://dl' }
    const consoleSpy = vi.spyOn(console, 'log')
    await handlers['fetchDocument'](makeRequest(body), ctx)
    expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('fetchDocumentTool'))
    expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('f.pdf'))
  })
})
