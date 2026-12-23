import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { callFileStatusUpdate } from '../src/utilities/statusUpdateHelper'

describe('callFileStatusUpdate()', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.FILE_STATUS_UPDATE_URL
  })

  it('skips fetch when FILE_STATUS_UPDATE_URL is not configured', async () => {
    delete process.env.FILE_STATUS_UPDATE_URL
    await callFileStatusUpdate({ tenantId: 't1', documentId: 'd1', siteUrl: 'https://site', status: 'Ready' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends POST request with correct headers and body', async () => {
    process.env.FILE_STATUS_UPDATE_URL = 'http://status.example.com/update'
    const update = { tenantId: 't1', documentId: 'd1', siteUrl: 'https://site', status: 'Processing' }
    await callFileStatusUpdate(update)

    expect(fetchMock).toHaveBeenCalledWith(
      'http://status.example.com/update',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(update),
      })
    )
  })

  it('does not throw when response is not ok', async () => {
    process.env.FILE_STATUS_UPDATE_URL = 'http://status.example.com/update'
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, text: vi.fn().mockResolvedValue('err') })
    const update = { tenantId: 't1', documentId: 'd1', siteUrl: 'https://site', status: 'Fail' }
    await expect(callFileStatusUpdate(update)).resolves.toBeUndefined()
  })

  it('does not throw when fetch throws a network error', async () => {
    process.env.FILE_STATUS_UPDATE_URL = 'http://status.example.com/update'
    fetchMock.mockRejectedValueOnce(new Error('network failure'))
    await expect(
      callFileStatusUpdate({ tenantId: 't1', documentId: 'd1', siteUrl: 'https://site', status: 'X' })
    ).resolves.toBeUndefined()
  })

  it('passes all optional fields in the body', async () => {
    process.env.FILE_STATUS_UPDATE_URL = 'http://status.example.com/update'
    const update = {
      tenantId: 't1',
      documentId: 'd1',
      siteUrl: 'https://site',
      status: 'Done',
      originalName: 'doc.pdf',
      remarks: 'processed ok',
      documentUrl: 'https://download.url',
    }
    await callFileStatusUpdate(update)
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.originalName).toBe('doc.pdf')
    expect(body.remarks).toBe('processed ok')
  })
})
