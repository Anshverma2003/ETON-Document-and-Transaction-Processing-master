import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../src/services/documentIntelligenceService', () => ({
  extractContent: vi.fn().mockResolvedValue({
    documentId: 'doc-1',
    fileName: 'test.pdf',
    tenantId: 'tenant1',
    contentMarkdown: '# Extracted Content',
    pageCount: 3,
    extractedAt: '2024-01-01T00:00:00.000Z',
  }),
}))

describe('fetchDocument()', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  let fetchDocument: typeof import('../src/services/sharePointService').fetchDocument

  beforeEach(async () => {
    vi.resetModules()
    vi.mock('../src/services/documentIntelligenceService', () => ({
      extractContent: vi.fn().mockResolvedValue({
        documentId: 'doc-1',
        fileName: 'test.pdf',
        tenantId: 'tenant1',
        contentMarkdown: '# Extracted Content',
        pageCount: 3,
        extractedAt: '2024-01-01T00:00:00.000Z',
      }),
    }))

    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const mod = await import('../src/services/sharePointService')
    fetchDocument = mod.fetchDocument
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const baseRequest = {
    tenantId: 'tenant1',
    documentId: 'doc-1',
    documentUrl: 'https://download.sharepoint.com/file?token=abc',
    fileName: 'test.pdf',
  }

  it('throws when documentUrl is missing', async () => {
    await expect(
      fetchDocument({ tenantId: 'tenant1', documentId: 'doc-1', documentUrl: '' })
    ).rejects.toThrow('documentUrl is required')
  })

  it('throws when download request fails', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403, statusText: 'Forbidden' })
    await expect(fetchDocument(baseRequest)).rejects.toThrow('Failed to download document')
  })

  it('returns text content for text/plain content type', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: { get: vi.fn().mockReturnValue('text/plain') },
      text: vi.fn().mockResolvedValue('Hello plain text'),
    })

    const result = await fetchDocument(baseRequest)
    expect(result.contentMarkdown).toBe('Hello plain text')
    expect(result.documentId).toBe('doc-1')
  })

  it('returns text content for application/json content type', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: { get: vi.fn().mockReturnValue('application/json') },
      text: vi.fn().mockResolvedValue('{"key":"value"}'),
    })

    const result = await fetchDocument(baseRequest)
    expect(result.contentMarkdown).toBe('{"key":"value"}')
  })

  it('uses Document Intelligence for binary (PDF) content', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: { get: vi.fn().mockReturnValue('application/pdf') },
      arrayBuffer: vi.fn().mockResolvedValue(new ArrayBuffer(8)),
    })

    const { extractContent } = await import('../src/services/documentIntelligenceService')
    const result = await fetchDocument(baseRequest)

    expect(extractContent).toHaveBeenCalled()
    expect(result.contentMarkdown).toBe('# Extracted Content')
    expect(result.pageCount).toBe(3)
  })

  it('uses Document Intelligence for DOCX content', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: { get: vi.fn().mockReturnValue('application/vnd.openxmlformats-officedocument.wordprocessingml.document') },
      arrayBuffer: vi.fn().mockResolvedValue(new ArrayBuffer(8)),
    })

    const { extractContent } = await import('../src/services/documentIntelligenceService')
    await fetchDocument(baseRequest)
    expect(extractContent).toHaveBeenCalled()
  })

  it('falls back to documentId as fileName when fileName not in request', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: { get: vi.fn().mockReturnValue('text/plain') },
      text: vi.fn().mockResolvedValue('content'),
    })

    const result = await fetchDocument({
      tenantId: 'tenant1',
      documentId: 'doc-xyz',
      documentUrl: 'https://download.sharepoint.com/file',
    })
    expect(result.fileName).toBe('doc-xyz')
  })

  it('uses request.fileName when provided', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: { get: vi.fn().mockReturnValue('text/plain') },
      text: vi.fn().mockResolvedValue('content'),
    })

    const result = await fetchDocument({ ...baseRequest, fileName: 'my-custom-name.txt' })
    expect(result.fileName).toBe('my-custom-name.txt')
  })

  it('uses fallback content type when header is missing', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: { get: vi.fn().mockReturnValue(null) },
      arrayBuffer: vi.fn().mockResolvedValue(new ArrayBuffer(8)),
    })

    const { extractContent } = await import('../src/services/documentIntelligenceService')
    const result = await fetchDocument(baseRequest)
    expect(extractContent).toHaveBeenCalled()
    expect(result.contentType).toBe('application/octet-stream')
  })

  it('includes correct metadata in response', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: { get: vi.fn().mockReturnValue('text/plain') },
      text: vi.fn().mockResolvedValue('text'),
    })

    const result = await fetchDocument(baseRequest)
    expect(result.tenantId).toBe('tenant1')
    expect(result.fetchedAt).toBeDefined()
    expect(new Date(result.fetchedAt).toISOString()).toBe(result.fetchedAt)
  })
})
