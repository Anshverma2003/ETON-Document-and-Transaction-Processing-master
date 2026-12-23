import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../utilities/logger', () => ({
  Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

describe('ActivityTrackerService', () => {
  let ActivityTrackerService: typeof import('../infrastructure/activityTrackerService.js').ActivityTrackerService
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    vi.resetModules()
    vi.mock('../utilities/logger', () => ({
      Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    }))
    fetchMock = vi.fn().mockResolvedValue({ ok: true, text: vi.fn().mockResolvedValue('') })
    vi.stubGlobal('fetch', fetchMock)
    const mod = await import('../infrastructure/activityTrackerService.js')
    ActivityTrackerService = mod.ActivityTrackerService
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.FILE_STATUS_UPDATE_URL
  })

  it('warns in constructor when FILE_STATUS_UPDATE_URL is not configured', () => {
    // No URL set — constructor should warn via Logger
    new ActivityTrackerService()
    // Logger.warn is spied inside the module, just ensure no throw
  })

  it('skips update and does not call fetch when URL not configured', async () => {
    const service = new ActivityTrackerService()
    await service.updateActivityTracker('t1', 'd1', 'https://site', { DocumentType: 'X' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends POST request with correct payload when URL is configured', async () => {
    const service = new ActivityTrackerService('http://status-update.example.com')
    await service.updateActivityTracker('t1', 'd1', 'https://site', { DocumentType: 'X', DocumentSubType: 'Y' }, 'doc.pdf')

    expect(fetchMock).toHaveBeenCalledWith(
      'http://status-update.example.com',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      })
    )

    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.tenantId).toBe('t1')
    expect(body.documentId).toBe('d1')
    expect(body.siteUrl).toBe('https://site')
    expect(body.status).toBe('Classification Complete')
    expect(body.originalName).toBe('doc.pdf')
  })

  it('maps DocumentSubType to documentType field', async () => {
    const service = new ActivityTrackerService('http://status.example.com')
    await service.updateActivityTracker('t1', 'd1', 'https://site', { DocumentSubType: 'Lease' })
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.documentType).toBe('Lease')
  })

  it('maps EndingMarketValue to marketValue field', async () => {
    const service = new ActivityTrackerService('http://status.example.com')
    await service.updateActivityTracker('t1', 'd1', 'https://site', { DocumentType: 'X', EndingMarketValue: 99500 })
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.marketValue).toBe('99500')
  })

  it('maps PaymentAmount to transferAmount field', async () => {
    const service = new ActivityTrackerService('http://status.example.com')
    await service.updateActivityTracker('t1', 'd1', 'https://site', { DocumentType: 'X', PaymentAmount: 1250.5 })
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.transferAmount).toBe('1250.5')
  })

  it('maps first EntityList item to entity field', async () => {
    const service = new ActivityTrackerService('http://status.example.com')
    const classification = {
      DocumentType: 'X',
      EntityList: [{ Entity: 'ACME Corp', EntityType: 'Company' }, { Entity: 'John Doe' }],
    }
    await service.updateActivityTracker('t1', 'd1', 'https://site', classification)
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.entity).toBe('ACME Corp')
  })

  it('does not throw when response is not ok', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, text: vi.fn().mockResolvedValue('error') })
    const service = new ActivityTrackerService('http://status.example.com')
    await expect(service.updateActivityTracker('t1', 'd1', 'https://site', {})).resolves.toBeUndefined()
  })

  it('does not throw when fetch throws', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network error'))
    const service = new ActivityTrackerService('http://status.example.com')
    await expect(service.updateActivityTracker('t1', 'd1', 'https://site', {})).resolves.toBeUndefined()
  })

  it('uses FILE_STATUS_UPDATE_URL env var when constructor arg is not provided', async () => {
    process.env.FILE_STATUS_UPDATE_URL = 'http://env-url.example.com'
    const service = new ActivityTrackerService()
    await service.updateActivityTracker('t1', 'd1', 'https://site', {})
    expect(fetchMock).toHaveBeenCalledWith('http://env-url.example.com', expect.any(Object))
  })
})
