import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockDeleteIfExists = vi.fn().mockResolvedValue(undefined)
const mockUpload = vi.fn().mockResolvedValue(undefined)
const mockDownloadToBuffer = vi.fn()
const mockListBlobsFlat = vi.fn()
const mockGetBlockBlobClient = vi.fn().mockReturnValue({
  upload: mockUpload,
  downloadToBuffer: mockDownloadToBuffer,
  deleteIfExists: mockDeleteIfExists,
})
const mockGetContainerClient = vi.fn().mockReturnValue({
  createIfNotExists: vi.fn().mockResolvedValue(undefined),
  getBlockBlobClient: mockGetBlockBlobClient,
  listBlobsFlat: mockListBlobsFlat,
})
const MockBlobServiceClient = {
  fromConnectionString: vi.fn().mockReturnValue({ getContainerClient: mockGetContainerClient }),
  fromMock: true,
}
const MockStorageSharedKeyCredential = vi.fn()
const MockBlobServiceClientConstructor = vi.fn().mockImplementation(function() { return { getContainerClient: mockGetContainerClient } })

vi.mock('@azure/storage-blob', () => ({
  BlobServiceClient: Object.assign(MockBlobServiceClientConstructor, {
    fromConnectionString: MockBlobServiceClient.fromConnectionString,
  }),
  StorageSharedKeyCredential: MockStorageSharedKeyCredential,
}))

vi.mock('../utilities/appConstants', () => ({
  AppConstants: {
    ENV: {
      AZURE_STORAGE_CONNECTION_STRING: 'AZURE_STORAGE_CONNECTION_STRING',
      AZURE_STORAGE_ACCOUNT_NAME: 'AZURE_STORAGE_ACCOUNT_NAME',
      AZURE_STORAGE_ACCOUNT_KEY: 'AZURE_STORAGE_ACCOUNT_KEY',
      AZURE_CHECKPOINT_CONTAINER_NAME: 'AZURE_CHECKPOINT_CONTAINER_NAME',
    },
    DEFAULTS: {},
    HTTP: { APPLICATION_JSON: 'application/json', TEXT_PLAIN: 'text/plain', CONTENT_TYPE: 'Content-Type' },
    BLOB: { CHECKPOINTS_PREFIX: 'checkpoints/', WRITES_PREFIX: 'writes/', LATEST_SUFFIX: '_latest', CHECKPOINT_NS_ROOT: '__root__' },
  },
}))

describe('AzureBlobCheckpointer', () => {
  let AzureBlobCheckpointer: typeof import('../infrastructure/checkpointing/azureBlobCheckpointer.js').AzureBlobCheckpointer

  beforeEach(async () => {
    vi.resetModules()
    mockDownloadToBuffer.mockClear()
    mockUpload.mockClear()
    mockDeleteIfExists.mockClear()
    mockListBlobsFlat.mockReset()
    MockBlobServiceClient.fromConnectionString.mockClear()
    MockBlobServiceClientConstructor.mockClear()
    MockStorageSharedKeyCredential.mockClear()

    vi.mock('@azure/storage-blob', () => ({
      BlobServiceClient: Object.assign(MockBlobServiceClientConstructor, {
        fromConnectionString: MockBlobServiceClient.fromConnectionString,
      }),
      StorageSharedKeyCredential: MockStorageSharedKeyCredential,
    }))
    vi.mock('../utilities/appConstants', () => ({
      AppConstants: {
        ENV: {
          AZURE_STORAGE_CONNECTION_STRING: 'AZURE_STORAGE_CONNECTION_STRING',
          AZURE_STORAGE_ACCOUNT_NAME: 'AZURE_STORAGE_ACCOUNT_NAME',
          AZURE_STORAGE_ACCOUNT_KEY: 'AZURE_STORAGE_ACCOUNT_KEY',
          AZURE_CHECKPOINT_CONTAINER_NAME: 'AZURE_CHECKPOINT_CONTAINER_NAME',
        },
        DEFAULTS: {},
        HTTP: { APPLICATION_JSON: 'application/json', TEXT_PLAIN: 'text/plain', CONTENT_TYPE: 'Content-Type' },
        BLOB: { CHECKPOINTS_PREFIX: 'checkpoints/', WRITES_PREFIX: 'writes/', LATEST_SUFFIX: '_latest', CHECKPOINT_NS_ROOT: '__root__' },
      },
    }))

    const mod = await import('../infrastructure/checkpointing/azureBlobCheckpointer.js')
    AzureBlobCheckpointer = mod.AzureBlobCheckpointer
  })

  afterEach(() => {
    delete process.env.AZURE_STORAGE_CONNECTION_STRING
    delete process.env.AZURE_STORAGE_ACCOUNT_NAME
    delete process.env.AZURE_STORAGE_ACCOUNT_KEY
    delete process.env.AZURE_CHECKPOINT_CONTAINER_NAME
  })

  describe('fromEnv()', () => {
    it('throws when AZURE_CHECKPOINT_CONTAINER_NAME is missing', async () => {
      await expect(AzureBlobCheckpointer.fromEnv()).rejects.toThrow('AZURE_CHECKPOINT_CONTAINER_NAME')
    })

    it('uses connection string when AZURE_STORAGE_CONNECTION_STRING is set', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'DefaultEndpointsProtocol=https;AccountName=test;AccountKey=a==;EndpointSuffix=core.windows.net'
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      await AzureBlobCheckpointer.fromEnv()
      expect(MockBlobServiceClient.fromConnectionString).toHaveBeenCalledWith(
        expect.stringContaining('AccountName=test')
      )
    })

    it('uses account name + key credentials when connection string is absent', async () => {
      process.env.AZURE_STORAGE_ACCOUNT_NAME = 'myaccount'
      process.env.AZURE_STORAGE_ACCOUNT_KEY = 'mykey=='
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      await AzureBlobCheckpointer.fromEnv()
      expect(MockStorageSharedKeyCredential).toHaveBeenCalledWith('myaccount', 'mykey==')
      expect(MockBlobServiceClientConstructor).toHaveBeenCalledWith(
        'https://myaccount.blob.core.windows.net',
        expect.anything()
      )
    })

    it('throws when neither connection string nor account credentials are set', async () => {
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      await expect(AzureBlobCheckpointer.fromEnv()).rejects.toThrow('Azure Blob Storage is not configured')
    })

    it('returns an AzureBlobCheckpointer instance', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'DefaultEndpointsProtocol=https;AccountName=test;AccountKey=a==;EndpointSuffix=core.windows.net'
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      const checkpointer = await AzureBlobCheckpointer.fromEnv()
      expect(checkpointer).toBeInstanceOf(AzureBlobCheckpointer)
    })
  })

  describe('getTuple()', () => {
    async function makeCheckpointer() {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'DefaultEndpointsProtocol=https;AccountName=test;AccountKey=a==;EndpointSuffix=core.windows.net'
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      return AzureBlobCheckpointer.fromEnv()
    }

    it('returns undefined when threadId is not in config', async () => {
      const c = await makeCheckpointer()
      const result = await c.getTuple({ configurable: {} })
      expect(result).toBeUndefined()
    })

    it('returns undefined when latest blob does not exist', async () => {
      mockDownloadToBuffer.mockRejectedValueOnce(new Error('BlobNotFound'))
      const c = await makeCheckpointer()
      const result = await c.getTuple({ configurable: { thread_id: 'thread-1' } })
      expect(result).toBeUndefined()
    })
  })

  describe('put()', () => {
    it('throws when threadId is missing', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'DefaultEndpointsProtocol=https;AccountName=test;AccountKey=a==;EndpointSuffix=core.windows.net'
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      const c = await AzureBlobCheckpointer.fromEnv()
      await expect(
        c.put({ configurable: {} }, { id: 'cp-1', channel_values: {}, channel_versions: {}, versions_seen: {} } as any, {}, {})
      ).rejects.toThrow('Missing thread_id')
    })
  })

  describe('putWrites()', () => {
    it('throws when threadId or checkpointId is missing', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'DefaultEndpointsProtocol=https;AccountName=test;AccountKey=a==;EndpointSuffix=core.windows.net'
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      const c = await AzureBlobCheckpointer.fromEnv()
      await expect(c.putWrites({ configurable: {} }, [], 'task-1')).rejects.toThrow()
    })
  })

  describe('getTuple() — success path with explicit checkpointId', () => {
    it('returns undefined when checkpoint blob download fails', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'DefaultEndpointsProtocol=https;AccountName=test;AccountKey=a==;EndpointSuffix=core.windows.net'
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      const c = await AzureBlobCheckpointer.fromEnv()
      ;(c as any).serde = {
        loadsTyped: vi.fn().mockRejectedValue(new Error('serde fail')),
        dumpsTyped: vi.fn(),
      }
      // downloadToBuffer succeeds but JSON parse fails via corrupt data
      mockDownloadToBuffer.mockResolvedValueOnce(Buffer.from('not-valid-json'))
      const result = await c.getTuple({ configurable: { thread_id: 'thread-1', checkpoint_id: 'cp-1' } })
      expect(result).toBeUndefined()
    })

    it('returns a CheckpointTuple when checkpoint blob is valid', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'DefaultEndpointsProtocol=https;AccountName=test;AccountKey=a==;EndpointSuffix=core.windows.net'
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      const c = await AzureBlobCheckpointer.fromEnv()
      const fakeCheckpoint = { id: 'cp-1', channel_values: {}, channel_versions: {}, versions_seen: {} }
      const fakeMetadata = { source: 'input', step: 0, writes: null, parents: {} }
      const storedData = {
        checkpointId: 'cp-1',
        parentCheckpointId: 'cp-0',
        lastModified: '2024-01-01',
        checkpoint: ['json', Buffer.from(JSON.stringify(fakeCheckpoint)).toString('base64')],
        metadata: ['json', Buffer.from(JSON.stringify(fakeMetadata)).toString('base64')],
      }
      ;(c as any).serde = {
        loadsTyped: vi.fn().mockResolvedValue(fakeCheckpoint),
        dumpsTyped: vi.fn(),
      }
      // getTuple reads checkpoint blob
      mockDownloadToBuffer.mockResolvedValueOnce(Buffer.from(JSON.stringify(storedData)))
      // loadWrites: listBlobsFlat returns empty
      mockListBlobsFlat.mockReturnValueOnce((async function*() {})())
      const result = await c.getTuple({ configurable: { thread_id: 'thread-1', checkpoint_id: 'cp-1' } })
      expect(result).toBeDefined()
      expect(result!.config.configurable?.thread_id).toBe('thread-1')
      expect(result!.config.configurable?.checkpoint_id).toBe('cp-1')
      expect(result!.parentConfig?.configurable?.checkpoint_id).toBe('cp-0')
    })
  })

  describe('put() — success path', () => {
    it('uploads checkpoint blob and latest pointer, returns updated config', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'DefaultEndpointsProtocol=https;AccountName=test;AccountKey=a==;EndpointSuffix=core.windows.net'
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      const c = await AzureBlobCheckpointer.fromEnv()
      ;(c as any).serde = {
        loadsTyped: vi.fn(),
        dumpsTyped: vi.fn().mockResolvedValue(['json', new Uint8Array([1, 2, 3])]),
      }
      const checkpoint = { id: 'cp-new', channel_values: {}, channel_versions: {}, versions_seen: {} }
      const config = await c.put(
        { configurable: { thread_id: 'thread-1', checkpoint_ns: '', checkpoint_id: 'cp-prev' } },
        checkpoint as any,
        { source: 'input', step: 1, writes: null, parents: {} },
        {}
      )
      expect(mockUpload).toHaveBeenCalledTimes(2)
      expect(config.configurable?.thread_id).toBe('thread-1')
      expect(config.configurable?.checkpoint_id).toBe('cp-new')
    })
  })

  describe('putWrites() — success path', () => {
    it('uploads a write blob for each pending write', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'DefaultEndpointsProtocol=https;AccountName=test;AccountKey=a==;EndpointSuffix=core.windows.net'
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      const c = await AzureBlobCheckpointer.fromEnv()
      ;(c as any).serde = {
        loadsTyped: vi.fn(),
        dumpsTyped: vi.fn().mockResolvedValue(['json', new Uint8Array([1])]),
      }
      await c.putWrites(
        { configurable: { thread_id: 'thread-1', checkpoint_ns: '', checkpoint_id: 'cp-1' } },
        [['messages', { content: 'hello' }], ['metadata', {}]],
        'task-abc'
      )
      expect(mockUpload).toHaveBeenCalledTimes(2)
    })
  })

  describe('list()', () => {
    it('returns empty when threadId is missing from config', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'DefaultEndpointsProtocol=https;AccountName=test;AccountKey=a==;EndpointSuffix=core.windows.net'
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      const c = await AzureBlobCheckpointer.fromEnv()
      const results: unknown[] = []
      for await (const item of c.list({ configurable: {} })) {
        results.push(item)
      }
      expect(results).toHaveLength(0)
    })

    it('yields CheckpointTuples for listed blobs', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'DefaultEndpointsProtocol=https;AccountName=test;AccountKey=a==;EndpointSuffix=core.windows.net'
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      const c = await AzureBlobCheckpointer.fromEnv()
      const fakeCheckpoint = { id: 'cp-1', channel_values: {}, channel_versions: {}, versions_seen: {} }
      const fakeMetadata = { source: 'input', step: 0, writes: null, parents: {} }
      const storedData = {
        checkpointId: 'cp-1',
        parentCheckpointId: null,
        lastModified: '2024-01-01',
        checkpoint: ['json', Buffer.from(JSON.stringify(fakeCheckpoint)).toString('base64')],
        metadata: ['json', Buffer.from(JSON.stringify(fakeMetadata)).toString('base64')],
      }
      ;(c as any).serde = {
        loadsTyped: vi.fn().mockResolvedValue(fakeCheckpoint),
        dumpsTyped: vi.fn(),
      }
      mockListBlobsFlat.mockReturnValueOnce((async function*() {
        yield { name: 'checkpoints/thread-1/__root__/cp-1.json' }
      })())
      mockDownloadToBuffer.mockResolvedValueOnce(Buffer.from(JSON.stringify(storedData)))
      const results: unknown[] = []
      for await (const item of c.list({ configurable: { thread_id: 'thread-1' } })) {
        results.push(item)
      }
      expect(results).toHaveLength(1)
    })

    it('respects the limit option', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'DefaultEndpointsProtocol=https;AccountName=test;AccountKey=a==;EndpointSuffix=core.windows.net'
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      const c = await AzureBlobCheckpointer.fromEnv()
      ;(c as any).serde = { loadsTyped: vi.fn().mockResolvedValue({}), dumpsTyped: vi.fn() }
      const storedData = { checkpointId: 'cp-x', parentCheckpointId: null, lastModified: '', checkpoint: ['json', ''], metadata: ['json', ''] }
      mockListBlobsFlat.mockReturnValueOnce((async function*() {
        yield { name: 'checkpoints/thread-1/__root__/cp-b.json' }
        yield { name: 'checkpoints/thread-1/__root__/cp-a.json' }
      })())
      mockDownloadToBuffer.mockResolvedValue(Buffer.from(JSON.stringify(storedData)))
      const results: unknown[] = []
      for await (const item of c.list({ configurable: { thread_id: 'thread-1' } }, { limit: 1 })) {
        results.push(item)
      }
      expect(results).toHaveLength(1)
    })

    it('skips blobs that end with _latest', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'DefaultEndpointsProtocol=https;AccountName=test;AccountKey=a==;EndpointSuffix=core.windows.net'
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      const c = await AzureBlobCheckpointer.fromEnv()
      ;(c as any).serde = { loadsTyped: vi.fn().mockResolvedValue({}), dumpsTyped: vi.fn() }
      mockListBlobsFlat.mockReturnValueOnce((async function*() {
        yield { name: 'checkpoints/thread-1/__root__/_latest' }
      })())
      const results: unknown[] = []
      for await (const item of c.list({ configurable: { thread_id: 'thread-1' } })) {
        results.push(item)
      }
      expect(results).toHaveLength(0)
    })
  })

  describe('deleteThread()', () => {
    it('deletes all checkpoint and writes blobs for a threadId', async () => {
      process.env.AZURE_STORAGE_CONNECTION_STRING = 'DefaultEndpointsProtocol=https;AccountName=test;AccountKey=a==;EndpointSuffix=core.windows.net'
      process.env.AZURE_CHECKPOINT_CONTAINER_NAME = 'checkpoints'
      const c = await AzureBlobCheckpointer.fromEnv()
      mockListBlobsFlat
        .mockReturnValueOnce((async function*() { yield { name: 'checkpoints/thread-1/__root__/cp-1.json' } })())
        .mockReturnValueOnce((async function*() { yield { name: 'writes/thread-1/__root__/cp-1/task_0.json' } })())
      await c.deleteThread('thread-1')
      expect(mockDeleteIfExists).toHaveBeenCalledTimes(2)
    })
  })
})
