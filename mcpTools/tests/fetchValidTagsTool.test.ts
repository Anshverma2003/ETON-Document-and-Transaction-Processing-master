import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers: Record<string, Function> = {}

vi.mock('@azure/functions', () => ({
  app: {
    http: (_name: string, opts: { handler: Function }) => {
      handlers['fetchValidTags'] = opts.handler
    },
  },
}))

vi.mock('../src/services/blobStorageService', () => ({
  getValidTagsConfig: vi.fn(),
}))

describe('fetchValidTagsTool', () => {
  let getValidTagsConfig: ReturnType<typeof vi.fn>
  let ctx: { log: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }

  beforeEach(async () => {
    vi.resetModules()
    vi.mock('@azure/functions', () => ({
      app: {
        http: (_name: string, opts: { handler: Function }) => {
          handlers['fetchValidTags'] = opts.handler
        },
      },
    }))
    vi.mock('../src/services/blobStorageService', () => ({
      getValidTagsConfig: vi.fn(),
    }))

    await import('../src/functions/fetchValidTagsTool')
    const blobMod = await import('../src/services/blobStorageService')
    getValidTagsConfig = blobMod.getValidTagsConfig as ReturnType<typeof vi.fn>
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
    const resp = await handlers['fetchValidTags'](makeRequest(new SyntaxError('bad')), ctx)
    expect(resp.status).toBe(400)
    expect(resp.jsonBody.error).toMatch(/Invalid JSON/)
  })

  it('returns 400 when tenantId is missing', async () => {
    const resp = await handlers['fetchValidTags'](makeRequest({}), ctx)
    expect(resp.status).toBe(400)
    expect(resp.jsonBody.error).toMatch(/Missing required field: tenantId/)
  })

  it('returns 200 with valid tags config on success', async () => {
    const config = { tenantId: 't1', fileName: 'tags.json', content: { tags: ['A', 'B'] }, retrievedAt: '2024-01-01' }
    getValidTagsConfig.mockResolvedValueOnce(config)

    const resp = await handlers['fetchValidTags'](makeRequest({ tenantId: 't1' }), ctx)
    expect(resp.status).toBe(200)
    expect(resp.jsonBody).toEqual(config)
    expect(getValidTagsConfig).toHaveBeenCalledWith('t1')
  })

  it('returns 500 when getValidTagsConfig throws', async () => {
    getValidTagsConfig.mockRejectedValueOnce(new Error('blob not found'))
    const resp = await handlers['fetchValidTags'](makeRequest({ tenantId: 'missing-tenant' }), ctx)
    expect(resp.status).toBe(500)
    expect(resp.jsonBody.error).toMatch(/Internal server error/)
  })

  it('succeeds and returns 200 for valid tenantId', async () => {
    const config = { tenantId: 't1', fileName: 'tags.json', content: {}, retrievedAt: '' }
    getValidTagsConfig.mockResolvedValueOnce(config)
    const resp = await handlers['fetchValidTags'](makeRequest({ tenantId: 't1' }), ctx)
    expect(resp.status).toBe(200)
    expect(resp.jsonBody).toEqual(config)
  })
})
