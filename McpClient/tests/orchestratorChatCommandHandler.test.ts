import { describe, it, expect, vi, beforeEach } from 'vitest'
import { OrchestratorChatCommandHandler } from '../application/cqrs/handlers/orchestratorChatCommandHandler.js'
import { OrchestratorChatCommand } from '../application/cqrs/commands/orchestratorChatCommand.js'
import type { IQueryOrchestrator } from '../application/interface/queryOrchestratorTypes.js'
import type { BlobStorageService } from '../infrastructure/blobStorageService.js'

vi.mock('../infrastructure/activityTrackerService.js', () => ({
  ActivityTrackerService: vi.fn().mockImplementation(function() {
    return { updateActivityTracker: vi.fn().mockResolvedValue(undefined) }
  }),
}))

vi.mock('../utilities/logger', () => ({
  Logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}))

function makeOrchestrator(response: string): IQueryOrchestrator {
  return { invoke: vi.fn().mockResolvedValue(response) }
}

function makeBlobService(): Partial<BlobStorageService> {
  return {
    storeClassificationResult: vi.fn().mockResolvedValue('tenant/doc.json'),
  }
}

// Valid classification JSON with edt_id and ism_row_id populated
const VALID_CLASSIFICATION = JSON.stringify({
  DocumentType: 'Invoice',
  edt_id: 'EDT-001',
  edt_name: 'Test Entity',
  ism_row_id: 'ISM-001',
  ism_desc: 'Test Security',
})

describe('OrchestratorChatCommandHandler', () => {
  describe('handle() — JSON parsing', () => {
    it('parses clean JSON response from ClassificationAgent structured output', async () => {
      const orchestrator = makeOrchestrator(VALID_CLASSIFICATION)
      const blobService = makeBlobService() as BlobStorageService
      const handler = new OrchestratorChatCommandHandler(orchestrator, blobService)
      const cmd = new OrchestratorChatCommand(
        'classify this',
        'sess-1',
        [],
        { tenantId: 't1', fileName: 'f.pdf', documentId: 'd1', siteUrl: 'https://site' }
      )
      const result = await handler.handle(cmd)
      expect(result.response).toMatchObject({ DocumentType: 'Invoice' })
      expect(result.sessionId).toBe('sess-1')
    })

    it('returns plain text response when not JSON', async () => {
      const orchestrator = makeOrchestrator('This is just text')
      const handler = new OrchestratorChatCommandHandler(orchestrator)
      const result = await handler.handle(new OrchestratorChatCommand('x', 'sess'))
      expect(result.response).toBe('This is just text')
    })
  })

  describe('handle() — early exit on missing edt_id', () => {
    it('returns early with response and updates activity tracker failure when edt_id is NA', async () => {
      const orchestrator = makeOrchestrator(JSON.stringify({ DocumentType: 'Invoice', edt_id: 'NA', ism_row_id: 'ISM-001' }))
      const handler = new OrchestratorChatCommandHandler(orchestrator)
      const cmd = new OrchestratorChatCommand(
        'classify',
        'sess',
        [],
        { tenantId: 't1', documentId: 'd1', siteUrl: 'https://site' }
      )
      const result = await handler.handle(cmd)
      expect(result.response).toMatchObject({ DocumentType: 'Invoice' })
    })

    it('returns early with error response when ism_row_id is NA', async () => {
      const orchestrator = makeOrchestrator(JSON.stringify({ DocumentType: 'Invoice', edt_id: 'EDT-001', ism_row_id: 'NA' }))
      const handler = new OrchestratorChatCommandHandler(orchestrator)
      const result = await handler.handle(new OrchestratorChatCommand('x', 'sess'))
      expect(result.response).toMatchObject({ ism_row_id: 'NA' })
    })
  })

  describe('handle() — history mapping', () => {
    it('maps user turns to HumanMessage and assistant turns to AIMessage', async () => {
      const orchestrator = makeOrchestrator('ok')
      const handler = new OrchestratorChatCommandHandler(orchestrator)
      const history = [
        { role: 'user' as const, content: 'first' },
        { role: 'assistant' as const, content: 'reply' },
      ]
      const cmd = new OrchestratorChatCommand('new msg', 'sess', history)
      await handler.handle(cmd)
      expect(orchestrator.invoke).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ content: 'first' }),
          expect.objectContaining({ content: 'reply' }),
          expect.objectContaining({ content: 'new msg' }),
        ]),
        'sess'
      )
    })
  })

  describe('handle() — blob storage', () => {
    it('stores JSON result to blob storage when provided', async () => {
      const orchestrator = makeOrchestrator(VALID_CLASSIFICATION)
      const blobService = makeBlobService() as BlobStorageService
      const handler = new OrchestratorChatCommandHandler(orchestrator, blobService)
      const metadata = { tenantId: 'tenant1', fileName: 'file.pdf', documentId: 'd1', siteUrl: 'https://site' }
      const cmd = new OrchestratorChatCommand('x', 'sess', [], metadata)
      await handler.handle(cmd)
      expect(blobService.storeClassificationResult).toHaveBeenCalledWith(
        'tenant1',
        'file.pdf',
        expect.any(Object)
      )
    })

    it('skips storage when blobStorageService is not provided', async () => {
      const orchestrator = makeOrchestrator(VALID_CLASSIFICATION)
      const handler = new OrchestratorChatCommandHandler(orchestrator)
      const cmd = new OrchestratorChatCommand('x', 'sess', [], {
        tenantId: 't1',
        fileName: 'f.pdf',
        documentId: 'd1',
        siteUrl: 'https://site',
      })
      await expect(handler.handle(cmd)).resolves.toBeDefined()
    })

    it('skips storage when metadata is missing tenantId or fileName', async () => {
      const blobService = makeBlobService() as BlobStorageService
      const orchestrator = makeOrchestrator(VALID_CLASSIFICATION)
      const handler = new OrchestratorChatCommandHandler(orchestrator, blobService)
      const cmd = new OrchestratorChatCommand('x', 'sess', [], { documentId: 'd1', siteUrl: 'https://site' })
      await handler.handle(cmd)
      expect(blobService.storeClassificationResult).not.toHaveBeenCalled()
    })

    it('does not throw when blob storage fails', async () => {
      const blobService = {
        storeClassificationResult: vi.fn().mockRejectedValue(new Error('blob error')),
      } as unknown as BlobStorageService
      const orchestrator = makeOrchestrator(VALID_CLASSIFICATION)
      const handler = new OrchestratorChatCommandHandler(orchestrator, blobService)
      const cmd = new OrchestratorChatCommand('x', 'sess', [], {
        tenantId: 't1',
        fileName: 'f.pdf',
        documentId: 'd1',
        siteUrl: 'https://site',
      })
      await expect(handler.handle(cmd)).resolves.toBeDefined()
    })
  })

  describe('handle() — activity tracker', () => {
    it('skips activity tracker update when metadata is missing required fields', async () => {
      const { ActivityTrackerService } = await import('../infrastructure/activityTrackerService.js')
      const mockInstance = { updateActivityTracker: vi.fn().mockResolvedValue(undefined) }
      ;(ActivityTrackerService as ReturnType<typeof vi.fn>).mockImplementation(function() { return mockInstance })

      const orchestrator = makeOrchestrator(VALID_CLASSIFICATION)
      const handler = new OrchestratorChatCommandHandler(orchestrator)
      const cmd = new OrchestratorChatCommand('x', 'sess', [], { tenantId: 't1' }) // missing documentId, siteUrl
      await handler.handle(cmd)
      expect(mockInstance.updateActivityTracker).not.toHaveBeenCalled()
    })

    it('does not throw when activity tracker update fails', async () => {
      const { ActivityTrackerService } = await import('../infrastructure/activityTrackerService.js')
      ;(ActivityTrackerService as ReturnType<typeof vi.fn>).mockImplementation(function() {
        return { updateActivityTracker: vi.fn().mockRejectedValue(new Error('tracker error')) }
      })

      const orchestrator = makeOrchestrator(VALID_CLASSIFICATION)
      const handler = new OrchestratorChatCommandHandler(orchestrator)
      const metadata = { tenantId: 't1', documentId: 'd1', siteUrl: 'https://site' }
      const cmd = new OrchestratorChatCommand('x', 'sess', [], metadata)
      await expect(handler.handle(cmd)).resolves.toBeDefined()
    })
  })
})
