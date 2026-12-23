import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { mockSendMessages, mockSenderClose, mockClientClose, mockCreateSender, MockServiceBusClient } = vi.hoisted(() => {
  const mockSendMessages = vi.fn().mockResolvedValue(undefined)
  const mockSenderClose = vi.fn().mockResolvedValue(undefined)
  const mockClientClose = vi.fn().mockResolvedValue(undefined)
  const mockCreateSender = vi.fn()
  const MockServiceBusClient = vi.fn()
  return { mockSendMessages, mockSenderClose, mockClientClose, mockCreateSender, MockServiceBusClient }
})

vi.mock('@azure/service-bus', () => ({ ServiceBusClient: MockServiceBusClient }))

describe('queuePublisher', () => {
  let enqueueDocumentBatch: typeof import('../src/services/queuePublisher').enqueueDocumentBatch
  let enqueueActivityTrackerUpdate: typeof import('../src/services/queuePublisher').enqueueActivityTrackerUpdate

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()

    mockCreateSender.mockReturnValue({ sendMessages: mockSendMessages, close: mockSenderClose })
    MockServiceBusClient.mockImplementation(function() {
      return { createSender: mockCreateSender, close: mockClientClose }
    })

    vi.mock('@azure/service-bus', () => ({ ServiceBusClient: MockServiceBusClient }))
    const mod = await import('../src/services/queuePublisher')
    enqueueDocumentBatch = mod.enqueueDocumentBatch
    enqueueActivityTrackerUpdate = mod.enqueueActivityTrackerUpdate
  })

  afterEach(() => {
    delete process.env.AZURE_SERVICE_BUS_CONNECTION_STRING
    delete process.env.DOCUMENT_QUEUE_NAME
    delete process.env.ACTIVITY_TRACKER_QUEUE_NAME
  })

  const batch = {
    tenantId: 't1',
    siteUrl: 'https://site',
    resource: 'Lists/abc',
    receivedAt: '2024-01-01T00:00:00.000Z',
    documents: [
      { documentId: 'doc-1', documentUrl: 'https://dl/file.pdf', fileName: 'file.pdf' },
    ],
  }

  describe('enqueueDocumentBatch()', () => {
    it('throws when DOCUMENT_QUEUE_NAME is missing', async () => {
      process.env.AZURE_SERVICE_BUS_CONNECTION_STRING = 'conn'
      await expect(enqueueDocumentBatch(batch)).rejects.toThrow('DOCUMENT_QUEUE_NAME must be set')
    })

    it('throws when AZURE_SERVICE_BUS_CONNECTION_STRING is missing', async () => {
      process.env.DOCUMENT_QUEUE_NAME = 'doc-queue'
      await expect(enqueueDocumentBatch(batch)).rejects.toThrow('AZURE_SERVICE_BUS_CONNECTION_STRING must be set')
    })

    it('sends batch message to the document queue', async () => {
      process.env.AZURE_SERVICE_BUS_CONNECTION_STRING = 'conn'
      process.env.DOCUMENT_QUEUE_NAME = 'doc-queue'
      await enqueueDocumentBatch(batch)
      expect(MockServiceBusClient).toHaveBeenCalledWith('conn')
      expect(mockCreateSender).toHaveBeenCalledWith('doc-queue')
      expect(mockSendMessages).toHaveBeenCalledWith(expect.objectContaining({
        body: batch,
        sessionId: 't1',
        contentType: 'application/json',
        subject: 'document-processing-batch',
      }))
    })

    it('closes sender after sending', async () => {
      process.env.AZURE_SERVICE_BUS_CONNECTION_STRING = 'conn'
      process.env.DOCUMENT_QUEUE_NAME = 'doc-queue'
      await enqueueDocumentBatch(batch)
      expect(mockSenderClose).toHaveBeenCalled()
    })

    it('does not close the shared client after sending', async () => {
      process.env.AZURE_SERVICE_BUS_CONNECTION_STRING = 'conn'
      process.env.DOCUMENT_QUEUE_NAME = 'doc-queue'
      await enqueueDocumentBatch(batch)
      expect(mockClientClose).not.toHaveBeenCalled()
    })

    it('closes sender even when send throws', async () => {
      process.env.AZURE_SERVICE_BUS_CONNECTION_STRING = 'conn'
      process.env.DOCUMENT_QUEUE_NAME = 'doc-queue'
      mockSendMessages.mockRejectedValueOnce(new Error('Bus error'))
      await expect(enqueueDocumentBatch(batch)).rejects.toThrow('Bus error')
      expect(mockSenderClose).toHaveBeenCalled()
    })

    it('reuses the same ServiceBusClient across multiple calls', async () => {
      process.env.AZURE_SERVICE_BUS_CONNECTION_STRING = 'conn'
      process.env.DOCUMENT_QUEUE_NAME = 'doc-queue'
      await enqueueDocumentBatch(batch)
      await enqueueDocumentBatch(batch)
      expect(MockServiceBusClient).toHaveBeenCalledTimes(1)
    })
  })

  describe('enqueueActivityTrackerUpdate()', () => {
    const update = {
      tenantId: 't1',
      documentId: 'd1',
      siteUrl: 'https://site',
      status: 'Done',
    }

    it('throws when ACTIVITY_TRACKER_QUEUE_NAME is missing', async () => {
      process.env.AZURE_SERVICE_BUS_CONNECTION_STRING = 'conn'
      await expect(enqueueActivityTrackerUpdate(update as any)).rejects.toThrow(
        'ACTIVITY_TRACKER_QUEUE_NAME must be set'
      )
    })

    it('throws when AZURE_SERVICE_BUS_CONNECTION_STRING is missing', async () => {
      process.env.ACTIVITY_TRACKER_QUEUE_NAME = 'tracker-queue'
      await expect(enqueueActivityTrackerUpdate(update as any)).rejects.toThrow(
        'AZURE_SERVICE_BUS_CONNECTION_STRING must be set'
      )
    })

    it('sends message to the activity tracker queue', async () => {
      process.env.AZURE_SERVICE_BUS_CONNECTION_STRING = 'conn'
      process.env.ACTIVITY_TRACKER_QUEUE_NAME = 'tracker-queue'
      await enqueueActivityTrackerUpdate(update as any)
      expect(mockCreateSender).toHaveBeenCalledWith('tracker-queue')
      expect(mockSendMessages).toHaveBeenCalledWith(expect.objectContaining({
        body: update,
        sessionId: 't1',
        subject: 'activity-tracker-update',
      }))
    })

    it('closes sender after sending', async () => {
      process.env.AZURE_SERVICE_BUS_CONNECTION_STRING = 'conn'
      process.env.ACTIVITY_TRACKER_QUEUE_NAME = 'tracker-queue'
      await enqueueActivityTrackerUpdate(update as any)
      expect(mockSenderClose).toHaveBeenCalled()
    })

    it('does not close the shared client after sending', async () => {
      process.env.AZURE_SERVICE_BUS_CONNECTION_STRING = 'conn'
      process.env.ACTIVITY_TRACKER_QUEUE_NAME = 'tracker-queue'
      await enqueueActivityTrackerUpdate(update as any)
      expect(mockClientClose).not.toHaveBeenCalled()
    })

    it('closes sender even when send throws', async () => {
      process.env.AZURE_SERVICE_BUS_CONNECTION_STRING = 'conn'
      process.env.ACTIVITY_TRACKER_QUEUE_NAME = 'tracker-queue'
      mockSendMessages.mockRejectedValueOnce(new Error('Bus error'))
      await expect(enqueueActivityTrackerUpdate(update as any)).rejects.toThrow('Bus error')
      expect(mockSenderClose).toHaveBeenCalled()
    })
  })
})
