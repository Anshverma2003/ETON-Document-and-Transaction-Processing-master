import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers: Record<string, Function> = {}

vi.mock('@azure/functions', () => ({
  app: {
    serviceBusQueue: (name: string, opts: { handler: Function }) => {
      handlers[name] = opts.handler
    },
  },
}))

vi.mock('../src/services/activityTrackerService', () => ({
  updateActivityTrackerFull: vi.fn().mockResolvedValue(undefined),
}))

describe('activityTrackerQueueConsumer', () => {
  let updateActivityTrackerFull: ReturnType<typeof vi.fn>
  let ctx: { log: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    process.env.ACTIVITY_TRACKER_QUEUE_NAME = 'tracker-queue'

    vi.mock('@azure/functions', () => ({
      app: {
        serviceBusQueue: (name: string, opts: { handler: Function }) => {
          handlers[name] = opts.handler
        },
      },
    }))
    vi.mock('../src/services/activityTrackerService', () => ({
      updateActivityTrackerFull: vi.fn().mockResolvedValue(undefined),
    }))

    await import('../src/functions/activityTrackerQueueConsumer')
    const mod = await import('../src/services/activityTrackerService')
    updateActivityTrackerFull = mod.updateActivityTrackerFull as ReturnType<typeof vi.fn>
    ctx = { log: vi.fn(), error: vi.fn() }
  })

  const validUpdate = {
    tenantId: 'tenant-1',
    documentId: 'doc-1',
    siteUrl: 'https://site.sharepoint.com/sites/Test',
    status: 'Done',
  }

  it('calls updateActivityTrackerFull for a valid message', async () => {
    await handlers['activityTrackerQueueConsumer'](validUpdate, ctx)
    expect(updateActivityTrackerFull).toHaveBeenCalledWith(validUpdate)
  })

  it('throws and logs error for malformed message missing tenantId', async () => {
    const bad = { documentId: 'd1', siteUrl: 'https://site' }
    await expect(handlers['activityTrackerQueueConsumer'](bad, ctx)).rejects.toThrow('Malformed message')
    expect(ctx.error).toHaveBeenCalled()
  })

  it('throws and logs error for malformed message missing documentId', async () => {
    const bad = { tenantId: 't1', siteUrl: 'https://site' }
    await expect(handlers['activityTrackerQueueConsumer'](bad, ctx)).rejects.toThrow('Malformed message')
  })

  it('throws and logs error for malformed message missing siteUrl', async () => {
    const bad = { tenantId: 't1', documentId: 'd1' }
    await expect(handlers['activityTrackerQueueConsumer'](bad, ctx)).rejects.toThrow('Malformed message')
  })

  it('logs processing start and success', async () => {
    await handlers['activityTrackerQueueConsumer'](validUpdate, ctx)
    expect(ctx.log).toHaveBeenCalledWith(expect.stringContaining('doc-1'))
    expect(ctx.log).toHaveBeenCalledWith(expect.stringContaining('Activity tracker updated'))
  })

  it('re-throws when updateActivityTrackerFull fails', async () => {
    updateActivityTrackerFull.mockRejectedValueOnce(new Error('Graph error'))
    await expect(handlers['activityTrackerQueueConsumer'](validUpdate, ctx)).rejects.toThrow('Graph error')
    expect(ctx.error).toHaveBeenCalledWith(expect.stringContaining('Failed to update activity tracker'))
  })
})
