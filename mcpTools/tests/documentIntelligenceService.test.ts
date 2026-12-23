import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { extractContent } from '../src/services/documentIntelligenceService'

describe('extractContent()', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    // speed up polling by not actually waiting
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    delete process.env.DOCUMENT_INTELLIGENCE_ENDPOINT
    delete process.env.DOCUMENT_INTELLIGENCE_KEY
  })

  function setEnv() {
    process.env.DOCUMENT_INTELLIGENCE_ENDPOINT = 'https://di.cognitive.azure.com'
    process.env.DOCUMENT_INTELLIGENCE_KEY = 'test-key'
  }

  const validRequest = {
    tenantId: 'tenant1',
    documentId: 'doc-1',
    fileName: 'test.pdf',
    contentBase64: 'base64data==',
  }

  it('throws when DOCUMENT_INTELLIGENCE_ENDPOINT is missing', async () => {
    process.env.DOCUMENT_INTELLIGENCE_KEY = 'key'
    await expect(extractContent(validRequest)).rejects.toThrow(
      'Missing Document Intelligence credentials'
    )
  })

  it('throws when DOCUMENT_INTELLIGENCE_KEY is missing', async () => {
    process.env.DOCUMENT_INTELLIGENCE_ENDPOINT = 'https://di.example.com'
    await expect(extractContent(validRequest)).rejects.toThrow(
      'Missing Document Intelligence credentials'
    )
  })

  it('throws when submission response is not ok', async () => {
    setEnv()
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      text: vi.fn().mockResolvedValue('Invalid input'),
    })
    await expect(extractContent(validRequest)).rejects.toThrow(
      'Document Intelligence submission failed: 400 Bad Request'
    )
  })

  it('throws when Operation-Location header is missing', async () => {
    setEnv()
    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: { get: vi.fn().mockReturnValue(null) },
    })
    await expect(extractContent(validRequest)).rejects.toThrow(
      'Document Intelligence did not return an Operation-Location header'
    )
  })

  it('returns extracted content when analysis succeeds', async () => {
    setEnv()
    // submission response
    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: { get: vi.fn().mockReturnValue('https://di.example.com/operations/op-1') },
    })
    // poll response — succeeded immediately
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: vi.fn().mockResolvedValue({
        status: 'succeeded',
        analyzeResult: {
          content: '# Document Content',
          pages: [{ pageNumber: 1 }, { pageNumber: 2 }],
        },
      }),
    })

    const promise = extractContent(validRequest)
    await vi.runAllTimersAsync()
    const result = await promise

    expect(result.documentId).toBe('doc-1')
    expect(result.tenantId).toBe('tenant1')
    expect(result.fileName).toBe('test.pdf')
    expect(result.contentMarkdown).toBe('# Document Content')
    expect(result.pageCount).toBe(2)
    expect(result.extractedAt).toBeDefined()
  })

  it('throws when analysis status is "failed"', async () => {
    setEnv()
    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: { get: vi.fn().mockReturnValue('https://di.example.com/operations/op-1') },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: vi.fn().mockResolvedValue({
        status: 'failed',
        error: { code: 'E001', message: 'Analysis failed due to bad input' },
      }),
    })

    const promise = extractContent(validRequest)
    await Promise.all([vi.runAllTimersAsync(), expect(promise).rejects.toThrow('Document Intelligence analysis failed: Analysis failed due to bad input')])
  })

  it('throws when polling returns non-ok status', async () => {
    setEnv()
    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: { get: vi.fn().mockReturnValue('https://di.example.com/operations/op-1') },
    })
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
    })

    const promise = extractContent(validRequest)
    await Promise.all([vi.runAllTimersAsync(), expect(promise).rejects.toThrow('Failed to poll Document Intelligence result')])
  })

  it('throws when succeeded but analyzeResult is missing', async () => {
    setEnv()
    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: { get: vi.fn().mockReturnValue('https://di.example.com/operations/op-1') },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: vi.fn().mockResolvedValue({ status: 'succeeded' }), // no analyzeResult
    })

    const promise = extractContent(validRequest)
    await Promise.all([vi.runAllTimersAsync(), expect(promise).rejects.toThrow('Document Intelligence returned no analyzeResult')])
  })

  it('polls multiple times when status is "running"', async () => {
    setEnv()
    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: { get: vi.fn().mockReturnValue('https://di.example.com/operations/op-1') },
    })
    // First poll: running
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: vi.fn().mockResolvedValue({ status: 'running' }),
    })
    // Second poll: succeeded
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: vi.fn().mockResolvedValue({
        status: 'succeeded',
        analyzeResult: { content: 'Content', pages: [{ pageNumber: 1 }] },
      }),
    })

    const promise = extractContent(validRequest)
    await vi.runAllTimersAsync()
    const result = await promise
    expect(result.pageCount).toBe(1)
    // 1 submission + 2 polls = 3 fetch calls
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})
