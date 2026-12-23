import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const handlers: Record<string, Function> = {}

vi.mock('@azure/functions', () => ({
  app: {
    serviceBusQueue: (name: string, opts: { handler: Function }) => {
      handlers[name] = opts.handler
    },
  },
}))

vi.mock('../src/services/mcpClient', () => ({
  triggerDocumentProcessing: vi.fn().mockResolvedValue(undefined),
}))

describe('documentProcessingWorker', () => {
  let triggerDocumentProcessing: ReturnType<typeof vi.fn>
  let ctx: { log: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    process.env.AZURE_SERVICE_BUS_QUEUE_NAME = 'test-queue'
    process.env.MCP_CONCURRENCY_LIMIT = '10'

    vi.mock('@azure/functions', () => ({
      app: {
        serviceBusQueue: (name: string, opts: { handler: Function }) => {
          handlers[name] = opts.handler
        },
      },
    }))
    vi.mock('../src/services/mcpClient', () => ({
      triggerDocumentProcessing: vi.fn().mockResolvedValue(undefined),
    }))

    await import('../src/functions/documentProcessingWorker')
    const mod = await import('../src/services/mcpClient')
    triggerDocumentProcessing = mod.triggerDocumentProcessing as ReturnType<typeof vi.fn>
    ctx = { log: vi.fn(), error: vi.fn() }
  })

  afterEach(() => {
    delete process.env.AZURE_SERVICE_BUS_QUEUE_NAME
    delete process.env.MCP_CONCURRENCY_LIMIT
  })

  const validBatch = {
    tenantId: 'tenant-1',
    siteUrl: 'https://site.sharepoint.com',
    resource: 'Lists/abc',
    receivedAt: '2024-01-01T00:00:00.000Z',
    documents: [
      { documentId: 'doc-1', documentUrl: 'https://dl/file1.pdf', fileName: 'file1.pdf' },
      { documentId: 'doc-2', documentUrl: 'https://dl/file2.pdf', fileName: 'file2.pdf' },
    ],
  }

  it('throws and logs error for malformed message missing tenantId', async () => {
    const bad = { siteUrl: 'https://site', documents: [{ documentId: 'd1' }] }
    await expect(handlers['documentProcessingWorker'](bad, ctx)).rejects.toThrow('Malformed batch message')
    expect(ctx.error).toHaveBeenCalled()
  })

  it('throws and logs error for malformed message missing siteUrl', async () => {
    const bad = { tenantId: 't1', documents: [{ documentId: 'd1' }] }
    await expect(handlers['documentProcessingWorker'](bad, ctx)).rejects.toThrow('Malformed batch message')
  })

  it('throws and logs error for empty documents array', async () => {
    const bad = { tenantId: 't1', siteUrl: 'https://site', documents: [] }
    await expect(handlers['documentProcessingWorker'](bad, ctx)).rejects.toThrow('Malformed batch message')
  })

  it('calls triggerDocumentProcessing for each document in the batch', async () => {
    await handlers['documentProcessingWorker'](validBatch, ctx)
    expect(triggerDocumentProcessing).toHaveBeenCalledTimes(2)
  })

  it('passes correct McpDocumentRequest for each document', async () => {
    await handlers['documentProcessingWorker'](validBatch, ctx)
    expect(triggerDocumentProcessing).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1',
      siteUrl: 'https://site.sharepoint.com',
      documentId: 'doc-1',
      documentUrl: 'https://dl/file1.pdf',
      fileName: 'file1.pdf',
    }))
  })

  it('logs batch size and tenant on start', async () => {
    await handlers['documentProcessingWorker'](validBatch, ctx)
    expect(ctx.log).toHaveBeenCalledWith(expect.stringContaining('2'))
    expect(ctx.log).toHaveBeenCalledWith(expect.stringContaining('tenant-1'))
  })

  it('logs success after processing', async () => {
    await handlers['documentProcessingWorker'](validBatch, ctx)
    expect(ctx.log).toHaveBeenCalledWith(expect.stringContaining('Successfully processed'))
  })

  it('throws when any document processing fails', async () => {
    triggerDocumentProcessing
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('McpClient error'))

    await expect(handlers['documentProcessingWorker'](validBatch, ctx)).rejects.toThrow(
      'documents failed'
    )
    expect(ctx.error).toHaveBeenCalledWith(expect.stringContaining('Document processing failed in batch'))
  })

  it('processes all docs even when some fail before re-throwing', async () => {
    triggerDocumentProcessing
      .mockRejectedValueOnce(new Error('fail-1'))
      .mockRejectedValueOnce(new Error('fail-2'))

    await expect(handlers['documentProcessingWorker'](validBatch, ctx)).rejects.toThrow('2/2')
    expect(ctx.error).toHaveBeenCalledTimes(2)
  })
})
