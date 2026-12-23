import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../src/services/keyVaultService', () => ({
  getTenantCredentials: vi.fn().mockResolvedValue({ username: 'user@test.com', password: 'pass' }),
}))

describe('updateActivityTrackerFull()', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  let updateActivityTrackerFull: typeof import('../src/services/activityTrackerService').updateActivityTrackerFull
  let getTenantCredentials: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.mock('../src/services/keyVaultService', () => ({
      getTenantCredentials: vi.fn().mockResolvedValue({ username: 'user@test.com', password: 'pass' }),
    }))
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const mod = await import('../src/services/activityTrackerService')
    updateActivityTrackerFull = mod.updateActivityTrackerFull
    const kvMod = await import('../src/services/keyVaultService')
    getTenantCredentials = kvMod.getTenantCredentials as ReturnType<typeof vi.fn>
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.SHAREPOINT_CLIENT_ID
    delete process.env.SHAREPOINT_CLIENT_SECRET
    delete process.env.GRAPH_DELEGATED_SCOPES
  })

  const baseUpdate = {
    tenantId: 'tenant-1',
    documentId: 'doc-1',
    siteUrl: 'https://site.sharepoint.com/sites/Test',
    status: 'Done',
  }

  function setupHappyPath(opts: { usedRangeValues?: unknown[][]; usedRangeAddress?: string } = {}) {
    process.env.SHAREPOINT_CLIENT_ID = 'client-id'
    const values = opts.usedRangeValues ?? [
      ['Status', 'Original Name', 'New Name', 'Document Type', '', 'Document ID'],
      ['', '', '', '', '', 'other-doc'],
      ['', '', '', '', '', 'doc-1'],
    ]
    const address = opts.usedRangeAddress ?? 'Sheet1!A1:U3'

    fetchMock
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: 'token', expires_in: 3600 }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 'site-1' }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 'drive-1' }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 'item-1' }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 'session-1', persistChanges: true }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ value: [{ id: 'ws-1', name: 'Sheet1' }] }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ address, values }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({}) })
      .mockResolvedValueOnce({ ok: true })
  }

  it('throws when siteUrl is missing', async () => {
    await expect(
      updateActivityTrackerFull({ tenantId: 't1', documentId: 'd1', status: 'Done' } as any)
    ).rejects.toThrow('Missing siteUrl')
  })

  it('throws when SHAREPOINT_CLIENT_ID is not set', async () => {
    await expect(updateActivityTrackerFull(baseUpdate as any)).rejects.toThrow('Missing SHAREPOINT_CLIENT_ID')
  })

  it('completes successfully and calls writeFullRow for an existing row', async () => {
    setupHappyPath()
    await expect(updateActivityTrackerFull(baseUpdate as any)).resolves.toBeUndefined()
    expect(fetchMock.mock.calls[7][0]).toContain('A3:U3')
  })

  it('writes to row 2 when spreadsheet has no data rows', async () => {
    setupHappyPath({ usedRangeValues: [], usedRangeAddress: 'Sheet1!A1:U1' })
    await updateActivityTrackerFull(baseUpdate as any)
    expect(fetchMock.mock.calls[7][0]).toContain('A2:U2')
  })

  it('appends a new row when documentId is not found in existing rows', async () => {
    setupHappyPath({
      usedRangeValues: [['headers'], ['', '', '', '', '', 'other-doc']],
      usedRangeAddress: 'Sheet1!A1:U2',
    })
    await updateActivityTrackerFull({ ...baseUpdate, documentId: 'new-doc' } as any)
    expect(fetchMock.mock.calls[7][0]).toContain('A3:U3')
  })

  it('closes workbook session in finally block even when write fails', async () => {
    process.env.SHAREPOINT_CLIENT_ID = 'client-id'
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: 'token', expires_in: 3600 }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 'site-1' }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 'drive-1' }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 'item-1' }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 'session-1', persistChanges: true }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ value: [{ id: 'ws-1', name: 'Sheet1' }] }) })
      .mockResolvedValueOnce({ ok: false, status: 500, statusText: 'Error', text: vi.fn().mockResolvedValue('err') })
      .mockResolvedValueOnce({ ok: true })
    await expect(updateActivityTrackerFull(baseUpdate as any)).rejects.toThrow()
    expect(fetchMock).toHaveBeenCalledTimes(8)
  })

  it('includes status in the row data sent to writeFullRow', async () => {
    setupHappyPath()
    await updateActivityTrackerFull({ ...baseUpdate, status: 'Classifying' } as any)
    const writeBody = JSON.parse(fetchMock.mock.calls[7][1].body)
    expect(writeBody.values[0][0]).toBe('Classifying')
  })

  it('gets token from AAD using SHAREPOINT_CLIENT_ID', async () => {
    setupHappyPath()
    await updateActivityTrackerFull(baseUpdate as any)
    const tokenCall = fetchMock.mock.calls[0]
    expect(tokenCall[0]).toContain('oauth2/v2.0/token')
    const body = new URLSearchParams(tokenCall[1].body)
    expect(body.get('client_id')).toBe('client-id')
  })

  it('uses usedRange returning null (404) and writes to row 2', async () => {
    process.env.SHAREPOINT_CLIENT_ID = 'client-id'
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ access_token: 'token', expires_in: 3600 }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 'site-1' }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 'drive-1' }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 'item-1' }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ id: 'session-1', persistChanges: true }) })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({ value: [{ id: 'ws-1', name: 'Sheet1' }] }) })
      .mockResolvedValueOnce({ ok: true, status: 404 })
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({}) })
      .mockResolvedValueOnce({ ok: true })
    await updateActivityTrackerFull(baseUpdate as any)
    expect(fetchMock.mock.calls[7][0]).toContain('A2:U2')
  })
})
