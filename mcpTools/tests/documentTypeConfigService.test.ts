import { describe, it, expect, vi, beforeEach } from 'vitest'

function makeReadableStream(content: string): NodeJS.ReadableStream {
  const { Readable } = require('stream')
  const s = new Readable()
  s.push(Buffer.from(content))
  s.push(null)
  return s
}

const mockBlockBlobClient = { download: vi.fn() }
const mockContainerClient = { getBlockBlobClient: vi.fn().mockReturnValue(mockBlockBlobClient) }
const MockBlobServiceClient = {
  fromConnectionString: vi.fn().mockReturnValue({
    getContainerClient: vi.fn().mockReturnValue(mockContainerClient),
  }),
}

vi.mock('@azure/storage-blob', () => ({
  BlobServiceClient: MockBlobServiceClient,
  ContainerClient: vi.fn(),
}))

const SAMPLE_DOC_TYPES = [
  {
    ContentTypeID: 1,
    ContentType: 'Invoice',
    SubTypes: [
      { SubTypeID: 10, SubType: 'Invoice A' },
      { SubTypeID: 11, SubType: 'Invoice B' },
    ],
  },
  {
    ContentTypeID: 2,
    ContentType: 'Contract',
    SubTypes: [
      { SubTypeID: 20, SubType: 'Service Contract' },
    ],
  },
]

describe('DocumentTypeConfigService', () => {
  let DocumentTypeConfigService: typeof import('../src/services/documentTypeConfigService').DocumentTypeConfigService
  let service: InstanceType<typeof DocumentTypeConfigService>

  beforeEach(async () => {
    vi.resetModules()
    vi.mock('@azure/storage-blob', () => ({
      BlobServiceClient: MockBlobServiceClient,
      ContainerClient: vi.fn(),
    }))
    mockBlockBlobClient.download.mockClear()
    mockContainerClient.getBlockBlobClient.mockClear()

    const mod = await import('../src/services/documentTypeConfigService')
    DocumentTypeConfigService = mod.DocumentTypeConfigService
    service = new DocumentTypeConfigService('conn-string', 'container')
  })

  function mockDownload(data: unknown) {
    mockBlockBlobClient.download.mockResolvedValueOnce({
      readableStreamBody: makeReadableStream(JSON.stringify(data)),
    })
  }

  function mockDownload404() {
    const err = new Error('BlobNotFound') as any
    err.statusCode = 404
    mockBlockBlobClient.download.mockRejectedValueOnce(err)
  }

  describe('getAllDocumentTypes()', () => {
    it('returns ContentTypeID and ContentType for each type', async () => {
      mockDownload(SAMPLE_DOC_TYPES)
      const result = await service.getAllDocumentTypes('tenant1')
      expect(result).toHaveLength(2)
      expect(result[0]).toEqual({ ContentTypeID: 1, ContentType: 'Invoice' })
      expect(result[1]).toEqual({ ContentTypeID: 2, ContentType: 'Contract' })
    })

    it('does not include SubTypes in the result', async () => {
      mockDownload(SAMPLE_DOC_TYPES)
      const result = await service.getAllDocumentTypes('tenant1')
      for (const item of result) {
        expect((item as any).SubTypes).toBeUndefined()
      }
    })

    it('fetches from correct blob path', async () => {
      mockDownload(SAMPLE_DOC_TYPES)
      await service.getAllDocumentTypes('myTenant')
      expect(mockContainerClient.getBlockBlobClient).toHaveBeenCalledWith('myTenant/DocTypes_and_SubTypes.json')
    })

    it('throws with tenant message on 404', async () => {
      mockDownload404()
      await expect(service.getAllDocumentTypes('missingTenant')).rejects.toThrow(
        'Document types configuration not found for tenant: missingTenant'
      )
    })

    it('re-throws non-404 errors', async () => {
      mockBlockBlobClient.download.mockRejectedValueOnce(new Error('network timeout'))
      await expect(service.getAllDocumentTypes('tenant1')).rejects.toThrow('network timeout')
    })
  })

  describe('getSubTypesForDocumentType()', () => {
    it('returns subtypes for matching ContentTypeID', async () => {
      mockDownload(SAMPLE_DOC_TYPES)
      const result = await service.getSubTypesForDocumentType('tenant1', 1)
      expect(result).toHaveLength(2)
      expect(result[0]).toEqual({ SubTypeID: 10, SubType: 'Invoice A' })
    })

    it('returns empty array when ContentTypeID not found', async () => {
      mockDownload(SAMPLE_DOC_TYPES)
      const result = await service.getSubTypesForDocumentType('tenant1', 999)
      expect(result).toEqual([])
    })

    it('returns empty array when matching docType has no SubTypes', async () => {
      mockDownload([{ ContentTypeID: 5, ContentType: 'Other' }])
      const result = await service.getSubTypesForDocumentType('tenant1', 5)
      expect(result).toEqual([])
    })

    it('throws with tenant message on 404', async () => {
      mockDownload404()
      await expect(service.getSubTypesForDocumentType('missing', 1)).rejects.toThrow(
        'Document types configuration not found for tenant: missing'
      )
    })
  })

  describe('getAllSubTypes()', () => {
    it('returns flat list of all subtypes across all document types', async () => {
      mockDownload(SAMPLE_DOC_TYPES)
      const result = await service.getAllSubTypes('tenant1')
      expect(result).toHaveLength(3)
      expect(result).toContainEqual({ SubTypeID: 10, SubType: 'Invoice A' })
      expect(result).toContainEqual({ SubTypeID: 20, SubType: 'Service Contract' })
    })

    it('returns empty array when no subtypes exist', async () => {
      mockDownload([{ ContentTypeID: 1, ContentType: 'Empty', SubTypes: [] }])
      const result = await service.getAllSubTypes('tenant1')
      expect(result).toEqual([])
    })

    it('skips document types without SubTypes array', async () => {
      mockDownload([{ ContentTypeID: 1, ContentType: 'NoSubs' }])
      const result = await service.getAllSubTypes('tenant1')
      expect(result).toEqual([])
    })

    it('throws with tenant message on 404', async () => {
      mockDownload404()
      await expect(service.getAllSubTypes('missing')).rejects.toThrow(
        'Document types configuration not found for tenant: missing'
      )
    })
  })

  describe('getDocumentTypeFromSubType()', () => {
    it('returns parent document type info for matching SubTypeID', async () => {
      mockDownload(SAMPLE_DOC_TYPES)
      const result = await service.getDocumentTypeFromSubType('tenant1', 20)
      expect(result).toEqual({ ContentTypeID: 2, ContentType: 'Contract' })
    })

    it('returns null when SubTypeID is not found', async () => {
      mockDownload(SAMPLE_DOC_TYPES)
      const result = await service.getDocumentTypeFromSubType('tenant1', 999)
      expect(result).toBeNull()
    })

    it('also matches camelCase subTypeId field', async () => {
      mockDownload([{
        ContentTypeID: 3,
        ContentType: 'Report',
        SubTypes: [{ subTypeId: 30, SubType: 'Annual' }],
      }])
      const result = await service.getDocumentTypeFromSubType('tenant1', 30)
      expect(result?.ContentTypeID).toBe(3)
    })

    it('throws with tenant message on 404', async () => {
      mockDownload404()
      await expect(service.getDocumentTypeFromSubType('missing', 1)).rejects.toThrow(
        'Document types configuration not found for tenant: missing'
      )
    })
  })
})
