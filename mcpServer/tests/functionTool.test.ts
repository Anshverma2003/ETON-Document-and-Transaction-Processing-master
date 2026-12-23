import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { AzureFunctionTool } from '../infrastructure/functionTool'
import { loadToolsFromFunctionApp } from '../infrastructure/toolLoader'
import type { ToolSchema } from '../application/interface/toolTypes'

vi.mock('../utilities/logger.js', () => ({
  Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

const schema: ToolSchema = {
  name: 'extractContent',
  description: 'Extracts text from a document',
  parameters: {
    documentId: { type: 'string', description: 'The document ID' },
    pageCount: { type: 'integer', description: 'Number of pages', optional: true },
  },
}

describe('AzureFunctionTool', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('getName()', () => {
    it('returns the schema name', () => {
      const tool = new AzureFunctionTool('http://base', undefined, schema)
      expect(tool.getName()).toBe('extractContent')
    })
  })

  describe('getDescription()', () => {
    it('returns the schema description', () => {
      const tool = new AzureFunctionTool('http://base', undefined, schema)
      expect(tool.getDescription()).toBe('Extracts text from a document')
    })
  })

  describe('getParameters()', () => {
    it('returns the full parameters record', () => {
      const tool = new AzureFunctionTool('http://base', undefined, schema)
      expect(tool.getParameters()).toEqual(schema.parameters)
    })
  })

  describe('execute()', () => {
    it('sends POST to baseUrl/toolName with JSON body', async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ success: true }),
      })
      const tool = new AzureFunctionTool('http://func.example.com/', undefined, schema)
      await tool.execute({ documentId: 'doc-1' })

      expect(fetchMock).toHaveBeenCalledWith(
        'http://func.example.com/extractContent',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ documentId: 'doc-1' }),
        })
      )
    })

    it('strips trailing slash from baseUrl', async () => {
      fetchMock.mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({}) })
      const tool = new AzureFunctionTool('http://func.example.com/', undefined, schema)
      await tool.execute({})
      const calledUrl = fetchMock.mock.calls[0][0]
      expect(calledUrl.replace(/^https?:\/\//, '')).not.toContain('//')
      expect(calledUrl).toBe('http://func.example.com/extractContent')
    })

    it('includes x-functions-key header when functionKey is provided', async () => {
      fetchMock.mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({}) })
      const tool = new AzureFunctionTool('http://func.example.com', 'secret-key', schema)
      await tool.execute({})
      expect(fetchMock.mock.calls[0][1].headers['x-functions-key']).toBe('secret-key')
    })

    it('omits x-functions-key header when functionKey is undefined', async () => {
      fetchMock.mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue({}) })
      const tool = new AzureFunctionTool('http://func.example.com', undefined, schema)
      await tool.execute({})
      expect(fetchMock.mock.calls[0][1].headers['x-functions-key']).toBeUndefined()
    })

    it('returns parsed JSON response on success', async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ result: 'done' }),
      })
      const tool = new AzureFunctionTool('http://func', undefined, schema)
      const result = await tool.execute({})
      expect(result).toEqual({ result: 'done' })
    })

    it('throws an error with status and body when response is not ok', async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: vi.fn().mockResolvedValue('Internal Server Error'),
      })
      const tool = new AzureFunctionTool('http://func', undefined, schema)
      await expect(tool.execute({})).rejects.toThrow(
        "Azure Function 'extractContent' returned 500: Internal Server Error"
      )
    })
  })
})

describe('loadToolsFromFunctionApp()', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('fetches schemas from baseUrl/schema and returns AzureFunctionTool instances', async () => {
    const schemas: ToolSchema[] = [
      { name: 'toolA', description: 'desc A', parameters: {} },
      { name: 'toolB', description: 'desc B', parameters: {} },
    ]
    fetchMock.mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue(schemas) })

    const tools = await loadToolsFromFunctionApp('http://base/', 'key')
    expect(tools).toHaveLength(2)
    expect(tools[0]).toBeInstanceOf(AzureFunctionTool)
    expect(tools[0].getName()).toBe('toolA')
    expect(tools[1].getName()).toBe('toolB')
  })

  it('calls schema endpoint with function key header when provided', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue([]) })
    await loadToolsFromFunctionApp('http://base', 'my-key')
    expect(fetchMock).toHaveBeenCalledWith('http://base/schema', {
      headers: { 'x-functions-key': 'my-key' },
    })
  })

  it('calls schema endpoint without key header when functionKey is undefined', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue([]) })
    await loadToolsFromFunctionApp('http://base', undefined)
    expect(fetchMock).toHaveBeenCalledWith('http://base/schema', { headers: {} })
  })

  it('strips trailing slash from baseUrl in schema URL', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue([]) })
    await loadToolsFromFunctionApp('http://base/', undefined)
    const calledUrl = fetchMock.mock.calls[0][0]
    expect(calledUrl).toBe('http://base/schema')
  })

  it('throws when schema endpoint returns non-ok status', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 403,
      text: vi.fn().mockResolvedValue('Forbidden'),
    })
    await expect(loadToolsFromFunctionApp('http://base', 'key')).rejects.toThrow(
      'Schema endpoint returned 403: Forbidden'
    )
  })

  it('returns empty array when schema returns no tools', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: vi.fn().mockResolvedValue([]) })
    const tools = await loadToolsFromFunctionApp('http://base', undefined)
    expect(tools).toEqual([])
  })
})
