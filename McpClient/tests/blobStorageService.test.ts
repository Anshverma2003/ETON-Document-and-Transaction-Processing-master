import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockUpload = vi.fn().mockResolvedValue(undefined)
const mockDownload = vi.fn()
const mockGetBlockBlobClient = vi.fn().mockReturnValue({
  upload: mockUpload,
  download: mockDownload,
})
const mockGetContainerClient = vi.fn().mockReturnValue({
  getBlockBlobClient: mockGetBlockBlobClient,
})
const MockBlobServiceClient = {
  fromConnectionString: vi.fn().mockReturnValue({
    getContainerClient: mockGetContainerClient,
  }),
}

vi.mock('@azure/storage-blob', () => ({
  BlobServiceClient: MockBlobServiceClient,
}))

vi.mock('../utilities/logger', () => ({
  Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

function makeReadableStream(content: string): NodeJS.ReadableStream {
  const { Readable } = require('stream')
  const stream = new Readable()
  stream.push(Buffer.from(content, 'utf-8'))
  stream.push(null)
  return stream
}

describe('BlobStorageService', () => {
  let BlobStorageService: typeof import('../infrastructure/blobStorageService.js').BlobStorageService

  beforeEach(async () => {
    vi.resetModules()
    mockUpload.mockClear()
    mockDownload.mockClear()
    mockGetBlockBlobClient.mockClear()
    vi.mock('@azure/storage-blob', () => ({ BlobServiceClient: MockBlobServiceClient }))
    vi.mock('../utilities/logger', () => ({
      Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    }))
    const mod = await import('../infrastructure/blobStorageService.js')
    BlobStorageService = mod.BlobStorageService
  })

  function makeService() {
    return new BlobStorageService({
      connectionString: 'DefaultEndpointsProtocol=https;AccountName=test;AccountKey=key;EndpointSuffix=core.windows.net',
      containerName: 'test-container',
    })
  }

  describe('storeClassificationResult()', () => {
    it('uploads JSON with path tenantId/filename.json', async () => {
      const service = makeService()
      const blobPath = await service.storeClassificationResult('tenant1', 'doc.pdf', { type: 'invoice' })
      expect(mockGetBlockBlobClient).toHaveBeenCalledWith('tenant1/doc.json')
      expect(mockUpload).toHaveBeenCalledWith(
        expect.stringContaining('"type": "invoice"'),
        expect.any(Number),
        expect.objectContaining({ blobHTTPHeaders: { blobContentType: 'application/json' } })
      )
      expect(blobPath).toBe('tenant1/doc.json')
    })

    it('strips file extension before constructing blob name', async () => {
      const service = makeService()
      await service.storeClassificationResult('t1', 'report.docx', {})
      expect(mockGetBlockBlobClient).toHaveBeenCalledWith('t1/report.json')
    })

    it('throws when upload fails', async () => {
      mockUpload.mockRejectedValueOnce(new Error('upload error'))
      const service = makeService()
      await expect(service.storeClassificationResult('t1', 'f.pdf', {})).rejects.toThrow('upload error')
    })
  })

  describe('getClassificationResult()', () => {
    it('returns parsed JSON from blob', async () => {
      mockDownload.mockResolvedValueOnce({ readableStreamBody: makeReadableStream('{"key":"val"}') })
      const service = makeService()
      const result = await service.getClassificationResult('t1', 'doc.pdf')
      expect(result).toEqual({ key: 'val' })
    })

    it('returns null on 404 error', async () => {
      const err = Object.assign(new Error('not found'), { statusCode: 404 })
      mockDownload.mockRejectedValueOnce(err)
      const service = makeService()
      const result = await service.getClassificationResult('t1', 'missing.pdf')
      expect(result).toBeNull()
    })

    it('throws on non-404 errors', async () => {
      const err = Object.assign(new Error('server error'), { statusCode: 500 })
      mockDownload.mockRejectedValueOnce(err)
      const service = makeService()
      await expect(service.getClassificationResult('t1', 'doc.pdf')).rejects.toThrow('server error')
    })
  })

  describe('getTextBlob()', () => {
    it('returns raw text content', async () => {
      mockDownload.mockResolvedValueOnce({ readableStreamBody: makeReadableStream('Hello World') })
      const service = makeService()
      const text = await service.getTextBlob('some/blob.txt')
      expect(text).toBe('Hello World')
    })

    it('strips TypeScript export wrapper when present', async () => {
      const content = 'export const myPrompt = `This is the prompt body`;'
      mockDownload.mockResolvedValueOnce({ readableStreamBody: makeReadableStream(content) })
      const service = makeService()
      const text = await service.getTextBlob('prompt.ts')
      expect(text).toBe('This is the prompt body')
    })

    it('throws when download fails', async () => {
      mockDownload.mockRejectedValueOnce(new Error('download error'))
      const service = makeService()
      await expect(service.getTextBlob('blob.txt')).rejects.toThrow('download error')
    })
  })
})
