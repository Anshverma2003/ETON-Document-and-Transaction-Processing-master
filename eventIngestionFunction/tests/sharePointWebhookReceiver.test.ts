import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers: Record<string, Function> = {}

vi.mock('@azure/functions', () => ({
  app: {
    http: (name: string, opts: { handler: Function }) => {
      handlers[name] = opts.handler
    },
  },
}))

vi.mock('../src/services/queuePublisher', () => ({
  enqueueDocumentBatch: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../src/services/sharePointChangesService', () => ({
  getChangedDocuments: vi.fn(),
}))

vi.mock('../src/services/deltaTokenService', () => ({
  DeltaTokenService: vi.fn().mockImplementation(function() { return {} }),
}))

vi.mock('../src/utilities/webhookSecurity', () => ({
  validateClientState: vi.fn().mockReturnValue(true),
}))

describe('sharePointWebhookReceiver', () => {
  let getChangedDocuments: ReturnType<typeof vi.fn>
  let enqueueDocumentBatch: ReturnType<typeof vi.fn>
  let validateClientState: ReturnType<typeof vi.fn>
  let ctx: { log: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }

  const validNotification = {
    tenantId: 'tenant-1',
    siteUrl: 'https://site.sharepoint.com/sites/Test',
    resource: 'Lists/abc-123',
    subscriptionId: 'sub-1',
    clientState: 'valid-state',
  }

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.mock('@azure/functions', () => ({
      app: {
        http: (name: string, opts: { handler: Function }) => {
          handlers[name] = opts.handler
        },
      },
    }))
    vi.mock('../src/services/queuePublisher', () => ({
      enqueueDocumentBatch: vi.fn().mockResolvedValue(undefined),
    }))
    vi.mock('../src/services/sharePointChangesService', () => ({
      getChangedDocuments: vi.fn(),
    }))
    vi.mock('../src/services/deltaTokenService', () => ({
      DeltaTokenService: vi.fn().mockImplementation(function() { return {} }),
    }))
    vi.mock('../src/utilities/webhookSecurity', () => ({
      validateClientState: vi.fn().mockReturnValue(true),
    }))

    await import('../src/functions/sharePointWebhookReceiver')

    const spMod = await import('../src/services/sharePointChangesService')
    getChangedDocuments = spMod.getChangedDocuments as ReturnType<typeof vi.fn>
    const qpMod = await import('../src/services/queuePublisher')
    enqueueDocumentBatch = qpMod.enqueueDocumentBatch as ReturnType<typeof vi.fn>
    const wsMod = await import('../src/utilities/webhookSecurity')
    validateClientState = wsMod.validateClientState as ReturnType<typeof vi.fn>

    ctx = { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
  })

  function makeRequest(opts: {
    body?: unknown
    query?: Record<string, string>
    method?: string
    jsonThrows?: boolean
  } = {}) {
    const { body, query = {}, method = 'POST', jsonThrows = false } = opts
    return {
      method,
      query: {
        get: (key: string) => query[key] ?? null,
      },
      json: jsonThrows
        ? vi.fn().mockRejectedValue(new SyntaxError('bad json'))
        : vi.fn().mockResolvedValue(body),
    }
  }

  it('returns validationToken as plain text during handshake', async () => {
    const req = makeRequest({ query: { validationtoken: 'abc-token-123' } })
    const resp = await handlers['sharePointWebhookReceiver'](req, ctx)
    expect(resp.status).toBe(200)
    expect(resp.headers?.['Content-Type']).toBe('text/plain')
    expect(resp.body).toBe('abc-token-123')
  })

  it('returns 405 for non-POST request without validationtoken', async () => {
    const req = makeRequest({ method: 'GET' })
    const resp = await handlers['sharePointWebhookReceiver'](req, ctx)
    expect(resp.status).toBe(405)
  })

  it('returns 400 for invalid JSON body', async () => {
    const req = makeRequest({ jsonThrows: true })
    const resp = await handlers['sharePointWebhookReceiver'](req, ctx)
    expect(resp.status).toBe(400)
    expect(resp.body).toMatch(/Invalid JSON/)
  })

  it('returns 400 for empty notification payload', async () => {
    const req = makeRequest({ body: { value: [] } })
    const resp = await handlers['sharePointWebhookReceiver'](req, ctx)
    expect(resp.status).toBe(400)
    expect(resp.body).toMatch(/Empty notification/)
  })

  it('returns 202 Accepted for valid notification with no changed docs', async () => {
    getChangedDocuments.mockResolvedValueOnce([])
    const req = makeRequest({ body: { value: [validNotification] } })
    const resp = await handlers['sharePointWebhookReceiver'](req, ctx)
    expect(resp.status).toBe(202)
  })

  it('enqueues one batch per notification (not per document)', async () => {
    getChangedDocuments.mockResolvedValueOnce([
      { documentId: 'doc-1', documentUrl: 'https://dl/doc1.pdf', fileName: 'doc1.pdf' },
      { documentId: 'doc-2', documentUrl: 'https://dl/doc2.docx', fileName: 'doc2.docx' },
    ])
    const req = makeRequest({ body: { value: [validNotification] } })
    await handlers['sharePointWebhookReceiver'](req, ctx)
    expect(enqueueDocumentBatch).toHaveBeenCalledTimes(1)
    const batch = enqueueDocumentBatch.mock.calls[0][0]
    expect(batch.documents).toHaveLength(2)
    expect(batch.tenantId).toBe('tenant-1')
  })

  it('batch contains all changed documents', async () => {
    getChangedDocuments.mockResolvedValueOnce([
      { documentId: 'doc-1', documentUrl: 'https://dl/d1.pdf', fileName: 'd1.pdf' },
      { documentId: 'doc-2', documentUrl: 'https://dl/d2.pdf', fileName: 'd2.pdf' },
    ])
    const req = makeRequest({ body: { value: [validNotification] } })
    await handlers['sharePointWebhookReceiver'](req, ctx)
    const batch = enqueueDocumentBatch.mock.calls[0][0]
    expect(batch.documents[0].documentId).toBe('doc-1')
    expect(batch.documents[1].documentId).toBe('doc-2')
  })

  it('skips notification with invalid clientState (returns 202 anyway)', async () => {
    validateClientState.mockReturnValueOnce(false)
    const req = makeRequest({ body: { value: [validNotification] } })
    const resp = await handlers['sharePointWebhookReceiver'](req, ctx)
    expect(resp.status).toBe(202)
    expect(getChangedDocuments).not.toHaveBeenCalled()
    expect(ctx.warn).toHaveBeenCalled()
  })

  it('processes multiple notifications independently', async () => {
    getChangedDocuments
      .mockResolvedValueOnce([{ documentId: 'a', documentUrl: 'https://dl', fileName: 'a.pdf' }])
      .mockResolvedValueOnce([])
    const req = makeRequest({
      body: {
        value: [
          { ...validNotification, siteUrl: 'https://site1.sharepoint.com' },
          { ...validNotification, siteUrl: 'https://site2.sharepoint.com' },
        ],
      },
    })
    await handlers['sharePointWebhookReceiver'](req, ctx)
    expect(getChangedDocuments).toHaveBeenCalledTimes(2)
    expect(enqueueDocumentBatch).toHaveBeenCalledTimes(1)
  })

  it('returns 202 even when one notification processing throws', async () => {
    getChangedDocuments.mockRejectedValueOnce(new Error('Graph error'))
    const req = makeRequest({ body: { value: [validNotification] } })
    const resp = await handlers['sharePointWebhookReceiver'](req, ctx)
    expect(resp.status).toBe(202)
    expect(ctx.error).toHaveBeenCalledWith(expect.stringContaining('Failed to process notification'))
  })

  it('batch includes notification metadata', async () => {
    getChangedDocuments.mockResolvedValueOnce([
      { documentId: 'doc-x', documentUrl: 'https://dl/doc.pdf', fileName: 'doc.pdf' },
    ])
    const req = makeRequest({ body: { value: [validNotification] } })
    await handlers['sharePointWebhookReceiver'](req, ctx)
    const batch = enqueueDocumentBatch.mock.calls[0][0]
    expect(batch.tenantId).toBe('tenant-1')
    expect(batch.siteUrl).toBe('https://site.sharepoint.com/sites/Test')
    expect(batch.resource).toBe('Lists/abc-123')
    expect(batch.receivedAt).toBeDefined()
  })
})
