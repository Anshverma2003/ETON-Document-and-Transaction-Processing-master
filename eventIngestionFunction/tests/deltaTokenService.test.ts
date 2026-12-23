import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockTableClient = {
  createTable: vi.fn().mockResolvedValue(undefined),
  getEntity: vi.fn(),
  upsertEntity: vi.fn().mockResolvedValue(undefined),
}

vi.mock('@azure/data-tables', () => ({
  TableClient: {
    fromConnectionString: vi.fn().mockReturnValue(mockTableClient),
  },
  TableEntity: class {},
}))

describe('DeltaTokenService', () => {
  let DeltaTokenService: typeof import('../src/services/deltaTokenService').DeltaTokenService
  let service: InstanceType<typeof DeltaTokenService>

  beforeEach(async () => {
    vi.resetModules()
    vi.mock('@azure/data-tables', () => ({
      TableClient: {
        fromConnectionString: vi.fn().mockReturnValue(mockTableClient),
      },
    }))
    mockTableClient.createTable.mockClear()
    mockTableClient.getEntity.mockClear()
    mockTableClient.upsertEntity.mockClear()

    const mod = await import('../src/services/deltaTokenService')
    DeltaTokenService = mod.DeltaTokenService
    service = new DeltaTokenService()
  })

  afterEach(() => {
    delete process.env.AZURE_STORAGE_CONNECTION_STRING
  })

  describe('getToken()', () => {
    it('throws when AZURE_STORAGE_CONNECTION_STRING is not configured', async () => {
      await expect(service.getToken('tenant1', 'https://site', 'Lists/abc')).rejects.toThrow(
        'AZURE_STORAGE_CONNECTION_STRING is not configured'
      )
    })

    it('creates table on first call', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      mockTableClient.getEntity.mockResolvedValueOnce({ deltaLink: 'https://delta-link' })
      await service.getToken('t1', 'https://site', 'Lists/abc')
      expect(mockTableClient.createTable).toHaveBeenCalled()
    })

    it('returns deltaLink when entity exists', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      mockTableClient.getEntity.mockResolvedValueOnce({ deltaLink: 'https://delta-link-123' })
      const result = await service.getToken('t1', 'https://site', 'Lists/abc')
      expect(result).toBe('https://delta-link-123')
    })

    it('returns null when entity does not exist (ResourceNotFound)', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      mockTableClient.getEntity.mockRejectedValueOnce(new Error('ResourceNotFound'))
      const result = await service.getToken('t1', 'https://site', 'Lists/abc')
      expect(result).toBeNull()
    })

    it('returns null when entity has no deltaLink', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      mockTableClient.getEntity.mockResolvedValueOnce({ deltaLink: undefined })
      const result = await service.getToken('t1', 'https://site', 'Lists/abc')
      expect(result).toBeNull()
    })

    it('re-throws non-ResourceNotFound errors', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      mockTableClient.getEntity.mockRejectedValueOnce(new Error('network timeout'))
      await expect(service.getToken('t1', 'https://site', 'Lists/abc')).rejects.toThrow('network timeout')
    })

    it('encodes siteUrl and resource in the row key', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      mockTableClient.getEntity.mockResolvedValueOnce({ deltaLink: 'link' })
      await service.getToken('t1', 'https://site.sharepoint.com/sites/Test', 'Lists/abc-123')
      const [partKey, rowKey] = mockTableClient.getEntity.mock.calls[0]
      expect(partKey).toBe('t1')
      expect(rowKey).toContain('__')
      expect(rowKey).toContain(encodeURIComponent('https://site.sharepoint.com/sites/Test'))
    })
  })

  describe('saveToken()', () => {
    it('throws when AZURE_STORAGE_CONNECTION_STRING is not configured', async () => {
      await expect(service.saveToken('t1', 'https://site', 'Lists/abc', 'link')).rejects.toThrow(
        'AZURE_STORAGE_CONNECTION_STRING is not configured'
      )
    })

    it('upserts entity with Replace merge type', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      await service.saveToken('t1', 'https://site', 'Lists/abc', 'https://new-delta-link')
      expect(mockTableClient.upsertEntity).toHaveBeenCalledWith(
        expect.objectContaining({
          partitionKey: 't1',
          deltaLink: 'https://new-delta-link',
        }),
        'Replace'
      )
    })

    it('creates table before saving', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      await service.saveToken('t1', 'https://site', 'Lists/abc', 'link')
      expect(mockTableClient.createTable).toHaveBeenCalled()
    })

    it('builds consistent row key for same siteUrl + resource', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'conn'
      await service.saveToken('t1', 'https://site', 'Lists/abc', 'link-a')
      await service.saveToken('t1', 'https://site', 'Lists/abc', 'link-b')

      const rowKey1 = mockTableClient.upsertEntity.mock.calls[0][0].rowKey
      const rowKey2 = mockTableClient.upsertEntity.mock.calls[1][0].rowKey
      expect(rowKey1).toBe(rowKey2)
    })
  })
})
