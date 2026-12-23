import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { getChangedDocuments } from '../src/services/SharePointChangesService'

describe('getChangedDocuments()', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  const mockDeltaTokenService = {
    getToken: vi.fn(),
    saveToken: vi.fn().mockResolvedValue(undefined),
  }

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    process.env.SHAREPOINT_CLIENT_ID = 'client-id'
    process.env.SHAREPOINT_CLIENT_SECRET = 'client-secret'
    mockDeltaTokenService.getToken.mockReset()
    mockDeltaTokenService.saveToken.mockReset()
    mockDeltaTokenService.saveToken.mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.SHAREPOINT_CLIENT_ID
    delete process.env.SHAREPOINT_CLIENT_SECRET
  })

  function mockToken() {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: vi.fn().mockResolvedValue({ access_token: 'bearer-token' }),
    })
  }

  function mockSite(siteId = 'site-123') {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: vi.fn().mockResolvedValue({ id: siteId }),
    })
  }

  function mockDelta(items: any[], deltaLink = 'https://graph.microsoft.com/delta?token=new') {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: vi.fn().mockResolvedValue({
        value: items,
        '@odata.deltaLink': deltaLink,
      }),
    })
  }

  function mockItem(item: any) {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: vi.fn().mockResolvedValue(item),
    })
  }

  it('throws when tenantId is empty', async () => {
    await expect(
      getChangedDocuments('https://site', 'Lists/abc', '', mockDeltaTokenService)
    ).rejects.toThrow('tenantId is required')
  })

  it('throws when SHAREPOINT_CLIENT_ID is missing', async () => {
    delete process.env.SHAREPOINT_CLIENT_ID
    await expect(
      getChangedDocuments('https://site', 'Lists/abc', 't1', mockDeltaTokenService)
    ).rejects.toThrow('Missing SharePoint credentials')
  })

  it('throws when SHAREPOINT_CLIENT_SECRET is missing', async () => {
    delete process.env.SHAREPOINT_CLIENT_SECRET
    await expect(
      getChangedDocuments('https://site', 'Lists/abc', 't1', mockDeltaTokenService)
    ).rejects.toThrow('Missing SharePoint credentials')
  })

  it('throws when token acquisition fails', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401, statusText: 'Unauthorized' })
    await expect(
      getChangedDocuments('https://site.sharepoint.com/sites/T', 'Lists/abc', 't1', mockDeltaTokenService)
    ).rejects.toThrow('Failed to acquire Azure AD token')
  })

  it('throws when site resolution fails', async () => {
    mockToken()
    fetchMock.mockResolvedValueOnce({ ok: false, status: 404, statusText: 'Not Found', text: vi.fn().mockResolvedValue('Not Found') })
    await expect(
      getChangedDocuments('https://site.sharepoint.com/sites/T', 'Lists/abc', 't1', mockDeltaTokenService)
    ).rejects.toThrow('Failed to resolve site')
  })

  it('throws when delta fetch fails', async () => {
    mockToken()
    mockSite()
    mockDeltaTokenService.getToken.mockResolvedValueOnce(null)
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503, statusText: 'Unavailable' })
    await expect(
      getChangedDocuments('https://tenant.sharepoint.com/sites/T', 'Lists/list-id', 't1', mockDeltaTokenService)
    ).rejects.toThrow('Failed to get delta')
  })

  it('returns empty array when no items are changed', async () => {
    mockToken()
    mockSite()
    mockDeltaTokenService.getToken.mockResolvedValueOnce(null)
    mockDelta([])

    const result = await getChangedDocuments(
      'https://tenant.sharepoint.com/sites/T', 'Lists/list-id', 't1', mockDeltaTokenService
    )
    expect(result).toEqual([])
  })

  it('saves new delta token when deltaLink is present in response', async () => {
    mockToken()
    mockSite()
    mockDeltaTokenService.getToken.mockResolvedValueOnce(null)
    mockDelta([], 'https://graph.microsoft.com/delta?new=true')

    await getChangedDocuments(
      'https://tenant.sharepoint.com/sites/T', 'Lists/list-id', 't1', mockDeltaTokenService
    )
    expect(mockDeltaTokenService.saveToken).toHaveBeenCalledWith(
      't1',
      'https://tenant.sharepoint.com/sites/T',
      'Lists/list-id',
      'https://graph.microsoft.com/delta?new=true'
    )
  })

  it('uses stored delta link from token service when available', async () => {
    const storedLink = 'https://graph.microsoft.com/delta?token=stored'
    mockToken()
    mockSite()
    mockDeltaTokenService.getToken.mockResolvedValueOnce(storedLink)
    mockDelta([])

    await getChangedDocuments(
      'https://tenant.sharepoint.com/sites/T', 'Lists/list-id', 't1', mockDeltaTokenService
    )

    const calls = fetchMock.mock.calls
    const deltaCall = calls.find((c: string[]) => c[0] === storedLink)
    expect(deltaCall).toBeDefined()
  })

  it('returns changed documents for items in Upload folder', async () => {
    mockToken()
    mockSite()
    mockDeltaTokenService.getToken.mockResolvedValueOnce(null)
    mockDelta([{ id: 'item-1' }])
    mockItem({
      id: 'item-1',
      driveItem: {
        id: 'drive-item-1',
        name: 'invoice.pdf',
        file: { mimeType: 'application/pdf' },
        '@microsoft.graph.downloadUrl': 'https://download.url',
        parentReference: { path: '/drive/root:/Upload' },
      },
    })

    const result = await getChangedDocuments(
      'https://tenant.sharepoint.com/sites/T', 'Lists/list-id', 't1', mockDeltaTokenService
    )
    expect(result).toHaveLength(1)
    expect(result[0].documentId).toBe('drive-item-1')
    expect(result[0].fileName).toBe('invoice.pdf')
    expect(result[0].documentUrl).toBe('https://download.url')
  })

  it('skips items without driveItem', async () => {
    mockToken()
    mockSite()
    mockDeltaTokenService.getToken.mockResolvedValueOnce(null)
    mockDelta([{ id: 'item-1' }])
    mockItem({ id: 'item-1', driveItem: null })

    const result = await getChangedDocuments(
      'https://tenant.sharepoint.com/sites/T', 'Lists/list-id', 't1', mockDeltaTokenService
    )
    expect(result).toHaveLength(0)
  })

  it('skips deleted items', async () => {
    mockToken()
    mockSite()
    mockDeltaTokenService.getToken.mockResolvedValueOnce(null)
    mockDelta([{ id: 'item-del', driveItem: { deleted: { state: 'deleted' } } }])

    const result = await getChangedDocuments(
      'https://tenant.sharepoint.com/sites/T', 'Lists/list-id', 't1', mockDeltaTokenService
    )
    expect(result).toHaveLength(0)
  })

  it('skips items not in Upload folder', async () => {
    mockToken()
    mockSite()
    mockDeltaTokenService.getToken.mockResolvedValueOnce(null)
    mockDelta([{ id: 'item-1' }])
    mockItem({
      id: 'item-1',
      driveItem: {
        id: 'drive-1',
        name: 'doc.pdf',
        file: { mimeType: 'application/pdf' },
        '@microsoft.graph.downloadUrl': 'https://dl',
        parentReference: { path: '/drive/root:/Processed' },
      },
    })

    const result = await getChangedDocuments(
      'https://tenant.sharepoint.com/sites/T', 'Lists/list-id', 't1', mockDeltaTokenService
    )
    expect(result).toHaveLength(0)
  })

  it('skips items without @microsoft.graph.downloadUrl', async () => {
    mockToken()
    mockSite()
    mockDeltaTokenService.getToken.mockResolvedValueOnce(null)
    mockDelta([{ id: 'item-1' }])
    mockItem({
      id: 'item-1',
      driveItem: {
        id: 'drive-1',
        name: 'doc.pdf',
        file: { mimeType: 'application/pdf' },
        parentReference: { path: '/drive/root:/Upload' },
      },
    })

    const result = await getChangedDocuments(
      'https://tenant.sharepoint.com/sites/T', 'Lists/list-id', 't1', mockDeltaTokenService
    )
    expect(result).toHaveLength(0)
  })

  it('continues when individual item fetch fails (non-ok)', async () => {
    mockToken()
    mockSite()
    mockDeltaTokenService.getToken.mockResolvedValueOnce(null)
    mockDelta([{ id: 'item-fail' }, { id: 'item-ok' }])
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403 })
    mockItem({
      id: 'item-ok',
      driveItem: {
        id: 'drive-ok',
        name: 'ok.pdf',
        file: { mimeType: 'application/pdf' },
        '@microsoft.graph.downloadUrl': 'https://dl',
        parentReference: { path: '/drive/root:/Upload' },
      },
    })

    const result = await getChangedDocuments(
      'https://tenant.sharepoint.com/sites/T', 'Lists/list-id', 't1', mockDeltaTokenService
    )
    expect(result).toHaveLength(1)
    expect(result[0].documentId).toBe('drive-ok')
  })

  it('extracts list ID from the last part of the resource', async () => {
    mockToken()
    mockSite()
    mockDeltaTokenService.getToken.mockResolvedValueOnce(null)
    mockDelta([])

    await getChangedDocuments(
      'https://tenant.sharepoint.com/sites/T', 'Lists/my-list-id-xyz', 't1', mockDeltaTokenService
    )

    const calls = fetchMock.mock.calls
    const deltaCall = calls.find((c: any[]) => typeof c[0] === 'string' && c[0].includes('my-list-id-xyz'))
    expect(deltaCall).toBeDefined()
  })
})
