import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { checkDuplicate } from '../src/services/duplicateCheckService'

describe('checkDuplicate()', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  const baseRequest = {
    tenantId: 'tenant1',
    siteUrl: 'https://tenant.sharepoint.com/sites/Test',
    documentId: 'doc-123',
    fileName: 'invoice.pdf',
  }

  function mockToken() {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: vi.fn().mockResolvedValue({ access_token: 'bearer-token' }),
    })
  }

  function mockSite(siteId = 'site-id-1') {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: vi.fn().mockResolvedValue({ id: siteId }),
    })
  }

  function mockDrive(driveId = 'drive-id-1') {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: vi.fn().mockResolvedValue({ id: driveId }),
    })
  }

  function mockFileNotFound() {
    fetchMock.mockResolvedValueOnce({ status: 404, ok: false })
  }

  function mockFileFound(fileId = 'file-id-1') {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: vi.fn().mockResolvedValue({ id: fileId, name: 'invoice.pdf' }),
    })
  }

  function mockFolderFound(folderId = 'folder-dup-1') {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: vi.fn().mockResolvedValue({ id: folderId, name: 'Duplicate' }),
    })
  }

  function mockMoveSuccess() {
    fetchMock.mockResolvedValueOnce({ ok: true })
  }

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    process.env.SHAREPOINT_CLIENT_ID = 'client-id'
    process.env.SHAREPOINT_CLIENT_SECRET = 'client-secret'
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.SHAREPOINT_CLIENT_ID
    delete process.env.SHAREPOINT_CLIENT_SECRET
    delete process.env.PROCESSED_FOLDER_NAME
    delete process.env.ARCHIVED_FOLDER_NAME
    delete process.env.DUPLICATE_FOLDER_NAME
  })

  it('throws when SHAREPOINT_CLIENT_ID is missing', async () => {
    delete process.env.SHAREPOINT_CLIENT_ID
    await expect(checkDuplicate(baseRequest)).rejects.toThrow('Missing SharePoint credentials')
  })

  it('throws when SHAREPOINT_CLIENT_SECRET is missing', async () => {
    delete process.env.SHAREPOINT_CLIENT_SECRET
    await expect(checkDuplicate(baseRequest)).rejects.toThrow('Missing SharePoint credentials')
  })

  it('returns isDuplicate:false when file is not in Processed or Archived', async () => {
    mockToken()
    mockSite()
    mockDrive()
    mockFileNotFound() // Processed
    mockFileNotFound() // Archived

    const result = await checkDuplicate(baseRequest)
    expect(result.isDuplicate).toBe(false)
    expect(result.movedToDuplicate).toBe(false)
    expect(result.documentId).toBe('doc-123')
    expect(result.fileName).toBe('invoice.pdf')
    expect(result.checkedAt).toBeDefined()
  })

  it('returns isDuplicate:true and moves file when found in Processed folder', async () => {
    mockToken()
    mockSite()
    mockDrive()
    mockFileFound() // Processed has the file
    mockFileNotFound() // Archived does not
    mockFolderFound() // Duplicate folder
    mockMoveSuccess()

    const result = await checkDuplicate(baseRequest)
    expect(result.isDuplicate).toBe(true)
    expect(result.movedToDuplicate).toBe(true)
  })

  it('returns isDuplicate:true when file found in Archived folder', async () => {
    mockToken()
    mockSite()
    mockDrive()
    mockFileNotFound() // Processed
    mockFileFound()   // Archived has the file
    mockFolderFound()
    mockMoveSuccess()

    const result = await checkDuplicate(baseRequest)
    expect(result.isDuplicate).toBe(true)
    expect(result.movedToDuplicate).toBe(true)
  })

  it('uses custom folder names from env vars', async () => {
    process.env.PROCESSED_FOLDER_NAME = 'Done'
    process.env.ARCHIVED_FOLDER_NAME = 'Archive'
    process.env.DUPLICATE_FOLDER_NAME = 'Dupes'
    mockToken()
    mockSite()
    mockDrive()
    mockFileFound() // Found in 'Done'
    mockFileNotFound()
    mockFolderFound()
    mockMoveSuccess()

    const result = await checkDuplicate(baseRequest)
    expect(result.isDuplicate).toBe(true)

    // Verify the folder name 'Done' appears in the URL call
    const calls = fetchMock.mock.calls
    const processedCallUrl = calls[3][0] as string
    expect(processedCallUrl).toContain('Done')
  })

  it('throws when acquiring access token fails', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401, statusText: 'Unauthorized' })
    await expect(checkDuplicate(baseRequest)).rejects.toThrow('Failed to acquire Azure AD token')
  })

  it('throws when resolving site fails', async () => {
    mockToken()
    fetchMock.mockResolvedValueOnce({ ok: false, status: 404, statusText: 'Not Found' })
    await expect(checkDuplicate(baseRequest)).rejects.toThrow('Failed to resolve site')
  })

  it('throws when getting drive fails', async () => {
    mockToken()
    mockSite()
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, statusText: 'Server Error' })
    await expect(checkDuplicate(baseRequest)).rejects.toThrow('Failed to get drive')
  })

  it('returns correct document metadata in response', async () => {
    mockToken()
    mockSite()
    mockDrive()
    mockFileNotFound()
    mockFileNotFound()

    const result = await checkDuplicate({ ...baseRequest, documentId: 'my-doc', fileName: 'contract.docx' })
    expect(result.documentId).toBe('my-doc')
    expect(result.fileName).toBe('contract.docx')
  })
})
