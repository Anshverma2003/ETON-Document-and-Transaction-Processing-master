import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'

const handlers: Record<string, Function> = {}

vi.mock('@azure/functions', () => ({
  app: {
    http: (_name: string, opts: { handler: Function }) => {
      handlers['getTenantSpecificDetails'] = opts.handler
    },
  },
}))

vi.mock('../src/services/blobStorageService', () => ({
  getTenantPrompt: vi.fn(),
}))

vi.mock('../src/services/documentTypeConfigService', () => ({
  DocumentTypeConfigService: vi.fn().mockImplementation(function () {
    return { getAllDocumentTypesWithSubTypes: vi.fn() }
  }),
}))

vi.mock('../src/utilities/statusUpdateHelper', () => ({
  callFileStatusUpdate: vi.fn().mockResolvedValue(undefined),
}))

describe('getTenantSpecificDetailsTool', () => {
  let getTenantPrompt: ReturnType<typeof vi.fn>
  let DocumentTypeConfigService: ReturnType<typeof vi.fn>
  let callFileStatusUpdate: ReturnType<typeof vi.fn>
  let ctx: { log: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }

  beforeAll(async () => {
    await import('../src/functions/getTenantSpecificDetailsTool')
    const blobMod = await import('../src/services/blobStorageService')
    getTenantPrompt = blobMod.getTenantPrompt as ReturnType<typeof vi.fn>
    const dtcMod = await import('../src/services/documentTypeConfigService')
    DocumentTypeConfigService = dtcMod.DocumentTypeConfigService as ReturnType<typeof vi.fn>
    const suMod = await import('../src/utilities/statusUpdateHelper')
    callFileStatusUpdate = suMod.callFileStatusUpdate as ReturnType<typeof vi.fn>
  })

  beforeEach(() => {
    vi.clearAllMocks()
    DocumentTypeConfigService.mockImplementation(function () {
      return { getAllDocumentTypesWithSubTypes: vi.fn() }
    })
    ctx = { log: vi.fn(), error: vi.fn() }
  })

  afterEach(() => {
    delete process.env.AZURE_STORAGE_CONNECTION_STRING
    delete process.env.TENANT_CONFIGS_CONTAINER_NAME
  })

  function makeRequest(body: unknown) {
    return {
      json: body instanceof Error
        ? vi.fn().mockRejectedValue(body)
        : vi.fn().mockResolvedValue(body),
    }
  }

  it('returns 400 for invalid JSON body', async () => {
    const resp = await handlers['getTenantSpecificDetails'](makeRequest(new SyntaxError('bad')), ctx)
    expect(resp.status).toBe(400)
    expect(resp.jsonBody.error).toMatch(/Invalid JSON/)
  })

  it('returns 400 when tenantId is missing', async () => {
    const resp = await handlers['getTenantSpecificDetails'](
      makeRequest({ documentId: 'd1', siteUrl: 'https://site' }), ctx
    )
    expect(resp.status).toBe(400)
    expect(resp.jsonBody.error).toMatch(/Missing required fields/)
  })

  it('returns 400 when documentId is missing', async () => {
    const resp = await handlers['getTenantSpecificDetails'](
      makeRequest({ tenantId: 't1', siteUrl: 'https://site' }), ctx
    )
    expect(resp.status).toBe(400)
  })

  it('returns 400 when siteUrl is missing', async () => {
    const resp = await handlers['getTenantSpecificDetails'](
      makeRequest({ tenantId: 't1', documentId: 'd1' }), ctx
    )
    expect(resp.status).toBe(400)
  })

  it('returns 500 when storage env vars are missing', async () => {
    const resp = await handlers['getTenantSpecificDetails'](
      makeRequest({ tenantId: 't1', documentId: 'd1', siteUrl: 'https://site' }), ctx
    )
    expect(resp.status).toBe(500)
    expect(resp.jsonBody.error).toMatch(/Storage configuration missing/)
  })

  it('returns 200 with promptResult and documentTypes on success', async () => {
    process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
    process.env.TENANT_CONFIGS_CONTAINER_NAME = 'configs'

    const promptResult = { systemPrompt: 'Use this prompt', tenantId: 't1', retrievedAt: '2024-01-01' }
    const documentTypes = [{ ContentTypeID: 1, ContentType: 'Invoice', SubTypes: [] }]

    const mockGetAll = vi.fn().mockResolvedValueOnce(documentTypes)
    DocumentTypeConfigService.mockImplementationOnce(function () {
      return { getAllDocumentTypesWithSubTypes: mockGetAll }
    })
    getTenantPrompt.mockResolvedValueOnce(promptResult)

    const body = { tenantId: 't1', documentId: 'd1', siteUrl: 'https://site' }
    const resp = await handlers['getTenantSpecificDetails'](makeRequest(body), ctx)

    expect(resp.status).toBe(200)
    expect(resp.jsonBody.systemPrompt).toBe('Use this prompt')
    expect(resp.jsonBody.documentTypes).toEqual(documentTypes)
  })

  it('sends Classifying status update before fetching data', async () => {
    process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
    process.env.TENANT_CONFIGS_CONTAINER_NAME = 'configs'

    const mockGetAll = vi.fn().mockResolvedValueOnce([])
    DocumentTypeConfigService.mockImplementationOnce(function () {
      return { getAllDocumentTypesWithSubTypes: mockGetAll }
    })
    getTenantPrompt.mockResolvedValueOnce({ systemPrompt: 'p', tenantId: 't1', retrievedAt: '' })

    const body = { tenantId: 't1', documentId: 'd1', siteUrl: 'https://site', documentUrl: 'https://dl', originalName: 'doc.pdf' }
    await handlers['getTenantSpecificDetails'](makeRequest(body), ctx)

    expect(callFileStatusUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: 'Classifying' }))
    expect(callFileStatusUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: 'Classification Data Retrieved' }))
  })

  it('returns 500 and sends Classification Failed status on error', async () => {
    process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
    process.env.TENANT_CONFIGS_CONTAINER_NAME = 'configs'

    getTenantPrompt.mockRejectedValueOnce(new Error('blob error'))

    const body = { tenantId: 't1', documentId: 'd1', siteUrl: 'https://site' }
    const resp = await handlers['getTenantSpecificDetails'](makeRequest(body), ctx)

    expect(resp.status).toBe(500)
    expect(callFileStatusUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: 'Classification Failed' }))
  })

  it('does not send failure status update when body was not parsed', async () => {
    const resp = await handlers['getTenantSpecificDetails'](makeRequest(new SyntaxError('bad')), ctx)
    expect(resp.status).toBe(400)
    expect(callFileStatusUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'Classification Failed' }))
  })
})
