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
  enqueueActivityTrackerUpdate: vi.fn(),
  enqueueDocumentBatch: vi.fn(),
}))

describe('activityStatusUpdateHandler', () => {
  let enqueueActivityTrackerUpdate: ReturnType<typeof vi.fn>
  let ctx: { log: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }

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
      enqueueActivityTrackerUpdate: vi.fn(),
      enqueueDocumentBatch: vi.fn(),
    }))
    await import('../src/functions/activityStatusUpdateHandler')
    const qpMod = await import('../src/services/queuePublisher')
    enqueueActivityTrackerUpdate = qpMod.enqueueActivityTrackerUpdate as ReturnType<typeof vi.fn>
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
    const resp = await handlers['activityStatusUpdateHandler'](makeRequest(new SyntaxError('bad')), ctx)
    expect(resp.status).toBe(400)
    expect(resp.jsonBody.error).toMatch(/Invalid JSON/)
  })

  it('returns 400 when tenantId is missing', async () => {
    const resp = await handlers['activityStatusUpdateHandler'](
      makeRequest({ documentId: 'd1', siteUrl: 'https://site', status: 'Done' }), ctx
    )
    expect(resp.status).toBe(400)
    expect(resp.jsonBody.error).toMatch(/Missing required fields/)
  })

  it('returns 400 when documentId is missing', async () => {
    const resp = await handlers['activityStatusUpdateHandler'](
      makeRequest({ tenantId: 't1', siteUrl: 'https://site', status: 'Done' }), ctx
    )
    expect(resp.status).toBe(400)
  })

  it('returns 400 when siteUrl is missing', async () => {
    const resp = await handlers['activityStatusUpdateHandler'](
      makeRequest({ tenantId: 't1', documentId: 'd1', status: 'Done' }), ctx
    )
    expect(resp.status).toBe(400)
  })

  it('returns 200 with enqueued response on success', async () => {
    enqueueActivityTrackerUpdate.mockResolvedValueOnce(undefined)
    const body = { tenantId: 't1', documentId: 'd1', siteUrl: 'https://site', status: 'Read Complete', timestamp: '2024-01-01T00:00:00.000Z' }
    const resp = await handlers['activityStatusUpdateHandler'](makeRequest(body), ctx)

    expect(resp.status).toBe(200)
    expect(resp.jsonBody.documentId).toBe('d1')
    expect(resp.jsonBody.status).toBe('Read Complete')
    expect(resp.jsonBody.enqueued).toBe(true)
    expect(resp.jsonBody.enqueuedAt).toBeDefined()
  })

  it('adds timestamp when not provided in body', async () => {
    enqueueActivityTrackerUpdate.mockResolvedValueOnce(undefined)
    const body = { tenantId: 't1', documentId: 'd1', siteUrl: 'https://site', status: 'Processing' }
    await handlers['activityStatusUpdateHandler'](makeRequest(body), ctx)

    const passedBody = enqueueActivityTrackerUpdate.mock.calls[0][0]
    expect(passedBody.timestamp).toBeDefined()
    expect(new Date(passedBody.timestamp).toISOString()).toBe(passedBody.timestamp)
  })

  it('does not overwrite existing timestamp', async () => {
    enqueueActivityTrackerUpdate.mockResolvedValueOnce(undefined)
    const body = { tenantId: 't1', documentId: 'd1', siteUrl: 'https://site', status: 'Done', timestamp: '2020-01-01T00:00:00.000Z' }
    await handlers['activityStatusUpdateHandler'](makeRequest(body), ctx)

    const passedBody = enqueueActivityTrackerUpdate.mock.calls[0][0]
    expect(passedBody.timestamp).toBe('2020-01-01T00:00:00.000Z')
  })

  it('returns 500 when enqueue throws', async () => {
    enqueueActivityTrackerUpdate.mockRejectedValueOnce(new Error('Service Bus error'))
    const body = { tenantId: 't1', documentId: 'd1', siteUrl: 'https://site', status: 'Done' }
    const resp = await handlers['activityStatusUpdateHandler'](makeRequest(body), ctx)

    expect(resp.status).toBe(500)
    expect(resp.jsonBody.error).toMatch(/Internal server error/)
    expect(ctx.error).toHaveBeenCalled()
  })

  it('logs triggered message on handler entry', async () => {
    enqueueActivityTrackerUpdate.mockResolvedValueOnce(undefined)
    const body = { tenantId: 't1', documentId: 'd1', siteUrl: 'https://site', status: 'Done' }
    await handlers['activityStatusUpdateHandler'](makeRequest(body), ctx)
    expect(ctx.log).toHaveBeenCalledWith('activityStatusUpdateHandler triggered')
  })
})
