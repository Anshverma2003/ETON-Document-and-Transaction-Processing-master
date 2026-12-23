import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

function makeReadableStream(content: string): NodeJS.ReadableStream {
  const { Readable } = require('stream')
  const s = new Readable()
  s.push(Buffer.from(content))
  s.push(null)
  return s
}

const mockBlobClient = {
  download: vi.fn(),
}
const mockContainerClient = {
  getBlobClient: vi.fn().mockReturnValue(mockBlobClient),
  listBlobsFlat: vi.fn(),
}
const MockBlobServiceClient = {
  fromConnectionString: vi.fn().mockReturnValue({
    getContainerClient: vi.fn().mockReturnValue(mockContainerClient),
  }),
}

vi.mock('@azure/storage-blob', () => ({
  BlobServiceClient: MockBlobServiceClient,
}))

describe('blobStorageService', () => {
  let getTenantPrompt: typeof import('../src/services/blobStorageService').getTenantPrompt
  let getValidTagsConfig: typeof import('../src/services/blobStorageService').getValidTagsConfig

  beforeEach(async () => {
    vi.resetModules()
    mockBlobClient.download.mockClear()
    mockContainerClient.listBlobsFlat.mockClear()
    vi.mock('@azure/storage-blob', () => ({ BlobServiceClient: MockBlobServiceClient }))
    const mod = await import('../src/services/blobStorageService')
    getTenantPrompt = mod.getTenantPrompt
    getValidTagsConfig = mod.getValidTagsConfig
  })

  afterEach(() => {
    delete process.env.AZURE_STORAGE_CONNECTION_STRING
    delete process.env.CLASSIFICATION_PROMPTS_CONTAINER_NAME
    delete process.env.BASE_PROMPT_BLOB_NAME
    delete process.env.TENANT_CONFIGS_CONTAINER_NAME
    delete process.env.VALID_TAGS_BLOB_NAME
  })

  describe('getTenantPrompt()', () => {
    it('throws when AZURE_STORAGE_CONNECTION_STRING is missing', async () => {
      await expect(getTenantPrompt({ tenantId: 't1' })).rejects.toThrow(
        'Missing blob storage configuration'
      )
    })

    it('throws when container or base prompt blob name missing', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      await expect(getTenantPrompt({ tenantId: 't1' })).rejects.toThrow(
        'Missing blob storage configuration'
      )
    })

    it('returns base prompt when no tenant-specific blobs exist', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      process.env.CLASSIFICATION_PROMPTS_CONTAINER_NAME = 'prompts'
      process.env.BASE_PROMPT_BLOB_NAME = 'base-prompt.md'

      mockBlobClient.download.mockResolvedValueOnce({
        readableStreamBody: makeReadableStream('Base Prompt Content'),
      })

      async function* emptyIterator() {}
      mockContainerClient.listBlobsFlat.mockReturnValueOnce(emptyIterator())

      const result = await getTenantPrompt({ tenantId: 'tenant1' })
      expect(result.systemPrompt).toBe('Base Prompt Content')
      expect(result.tenantId).toBe('tenant1')
      expect(result.retrievedAt).toBeDefined()
    })

    it('concatenates base prompt with tenant-specific blobs', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      process.env.CLASSIFICATION_PROMPTS_CONTAINER_NAME = 'prompts'
      process.env.BASE_PROMPT_BLOB_NAME = 'base-prompt.md'

      mockBlobClient.download
        .mockResolvedValueOnce({ readableStreamBody: makeReadableStream('Base') })
        .mockResolvedValueOnce({ readableStreamBody: makeReadableStream('Tenant Rules') })

      async function* mockBlobs() {
        yield { name: 'tenant1/rules.md' }
      }
      mockContainerClient.listBlobsFlat.mockReturnValueOnce(mockBlobs())

      const result = await getTenantPrompt({ tenantId: 'tenant1' })
      expect(result.systemPrompt).toContain('Base')
      expect(result.systemPrompt).toContain('Tenant Rules')
      expect(result.systemPrompt).toContain('---')
    })

    it('only includes .md blobs from tenant prefix', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      process.env.CLASSIFICATION_PROMPTS_CONTAINER_NAME = 'prompts'
      process.env.BASE_PROMPT_BLOB_NAME = 'base.md'

      mockBlobClient.download
        .mockResolvedValueOnce({ readableStreamBody: makeReadableStream('Base') })
        .mockResolvedValueOnce({ readableStreamBody: makeReadableStream('MD content') })

      async function* mockBlobs() {
        yield { name: 'tenant1/rules.md' }
        yield { name: 'tenant1/config.json' }
      }
      mockContainerClient.listBlobsFlat.mockReturnValueOnce(mockBlobs())

      const result = await getTenantPrompt({ tenantId: 'tenant1' })
      expect(mockBlobClient.download).toHaveBeenCalledTimes(2)
    })

    it('throws when base prompt blob download fails', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      process.env.CLASSIFICATION_PROMPTS_CONTAINER_NAME = 'prompts'
      process.env.BASE_PROMPT_BLOB_NAME = 'base.md'

      mockBlobClient.download.mockResolvedValueOnce({ readableStreamBody: null })
      async function* empty() {}
      mockContainerClient.listBlobsFlat.mockReturnValueOnce(empty())

      await expect(getTenantPrompt({ tenantId: 't1' })).rejects.toThrow('returned no readable stream')
    })
  })

  describe('getValidTagsConfig()', () => {
    it('throws when AZURE_STORAGE_CONNECTION_STRING is missing', async () => {
      await expect(getValidTagsConfig('t1')).rejects.toThrow('Missing blob storage configuration')
    })

    it('throws when TENANT_CONFIGS_CONTAINER_NAME or VALID_TAGS_BLOB_NAME is missing', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      await expect(getValidTagsConfig('t1')).rejects.toThrow('Missing blob storage configuration')
    })

    it('returns parsed config from blob', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      process.env.TENANT_CONFIGS_CONTAINER_NAME = 'configs'
      process.env.VALID_TAGS_BLOB_NAME = 'valid-tags.json'

      const configData = { tags: ['tag1', 'tag2'] }
      mockBlobClient.download.mockResolvedValueOnce({
        readableStreamBody: makeReadableStream(JSON.stringify(configData)),
      })

      const result = await getValidTagsConfig('tenant1')
      expect(result.tenantId).toBe('tenant1')
      expect(result.fileName).toBe('valid-tags.json')
      expect(result.content).toEqual(configData)
      expect(result.retrievedAt).toBeDefined()
    })

    it('uses tenantId as prefix in blob path', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      process.env.TENANT_CONFIGS_CONTAINER_NAME = 'configs'
      process.env.VALID_TAGS_BLOB_NAME = 'tags.json'

      mockBlobClient.download.mockResolvedValueOnce({
        readableStreamBody: makeReadableStream('{}'),
      })

      await getValidTagsConfig('myTenant')
      expect(mockContainerClient.getBlobClient).toHaveBeenCalledWith('myTenant/tags.json')
    })
  })
})
