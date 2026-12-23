import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

describe('triggerDocumentProcessing()', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  let triggerDocumentProcessing: typeof import('../src/services/mcpClient').triggerDocumentProcessing

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const mod = await import('../src/services/mcpClient')
    triggerDocumentProcessing = mod.triggerDocumentProcessing
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.MCP_CLIENT_URL
  })

  const baseJob = {
    tenantId: 'tenant-1',
    documentId: 'doc-1',
    siteUrl: 'https://site.sharepoint.com/sites/Test',
    documentUrl: 'https://download.sharepoint.com/file?token=abc',
    fileName: 'test.pdf',
  }

  it('throws when MCP_CLIENT_URL is not set', async () => {
    await expect(triggerDocumentProcessing(baseJob)).rejects.toThrow('MCP_CLIENT_URL is not configured')
  })

  it('sends POST request to MCP_CLIENT_URL/api/chat', async () => {
    process.env.MCP_CLIENT_URL = 'http://mcp-client'
    fetchMock.mockResolvedValueOnce({
      ok: true, status: 200, statusText: 'OK',
      text: vi.fn().mockResolvedValue('{"ok":true}'),
    })
    await triggerDocumentProcessing(baseJob)
    expect(fetchMock).toHaveBeenCalledWith('http://mcp-client/api/chat', expect.objectContaining({ method: 'POST' }))
  })

  it('includes tenantId and documentId in request body metadata', async () => {
    process.env.MCP_CLIENT_URL = 'http://mcp-client'
    fetchMock.mockResolvedValueOnce({
      ok: true, status: 200, statusText: 'OK',
      text: vi.fn().mockResolvedValue('ok'),
    })
    await triggerDocumentProcessing(baseJob)
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.metadata.tenantId).toBe('tenant-1')
    expect(body.metadata.documentId).toBe('doc-1')
    expect(body.sessionId).toBe('doc-1')
  })

  it('throws when response is not ok', async () => {
    process.env.MCP_CLIENT_URL = 'http://mcp-client'
    fetchMock.mockResolvedValueOnce({
      ok: false, status: 500, statusText: 'Internal Server Error',
      text: vi.fn().mockResolvedValue('Server Error'),
    })
    await expect(triggerDocumentProcessing(baseJob)).rejects.toThrow('McpClient returned 500')
  })

  it('constructs full site URL when siteUrl is a relative path', async () => {
    process.env.MCP_CLIENT_URL = 'http://mcp-client'
    fetchMock.mockResolvedValueOnce({
      ok: true, status: 200, statusText: 'OK',
      text: vi.fn().mockResolvedValue('ok'),
    })
    const jobWithPath = { ...baseJob, siteUrl: '/sites/Test' }
    await triggerDocumentProcessing(jobWithPath)
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.metadata.siteUrl).toContain('/sites/Test')
    expect(body.metadata.siteUrl).toMatch(/^https?:\/\//)
  })

  it('uses original siteUrl when it already starts with http', async () => {
    process.env.MCP_CLIENT_URL = 'http://mcp-client'
    fetchMock.mockResolvedValueOnce({
      ok: true, status: 200, statusText: 'OK',
      text: vi.fn().mockResolvedValue('ok'),
    })
    await triggerDocumentProcessing(baseJob)
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.metadata.siteUrl).toBe('https://site.sharepoint.com/sites/Test')
  })

  it('sends Content-Type: application/json header', async () => {
    process.env.MCP_CLIENT_URL = 'http://mcp-client'
    fetchMock.mockResolvedValueOnce({
      ok: true, status: 200, statusText: 'OK',
      text: vi.fn().mockResolvedValue('ok'),
    })
    await triggerDocumentProcessing(baseJob)
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ 'Content-Type': 'application/json' })
  })
})
