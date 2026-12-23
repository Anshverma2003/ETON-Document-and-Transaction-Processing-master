import { describe, it, expect, vi, beforeEach } from 'vitest'
import { registerTools } from '../api/registrations/toolRegistration'
import { AzureFunctionTool } from '../infrastructure/functionTool'
import type { ToolSchema } from '../application/interface/toolTypes'

vi.mock('../utilities/logger.js', () => ({
  Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

function makeSchema(params: Record<string, any> = {}): ToolSchema {
  return {
    name: 'testTool',
    description: 'A test tool',
    parameters: params,
  }
}

function makeTool(schema: ToolSchema, executeResult: unknown = { ok: true }): AzureFunctionTool {
  const tool = new AzureFunctionTool('http://base', undefined, schema)
  vi.spyOn(tool, 'execute').mockResolvedValue(executeResult)
  return tool
}

describe('registerTools()', () => {
  let mockServer: { tool: ReturnType<typeof vi.fn> }

  beforeEach(() => {
    mockServer = { tool: vi.fn() }
  })

  it('calls server.tool for each tool in the array', () => {
    const tools = [
      makeTool(makeSchema()),
      makeTool({ ...makeSchema(), name: 'anotherTool', description: 'another', parameters: {} }),
    ]
    registerTools(mockServer as any, tools)
    expect(mockServer.tool).toHaveBeenCalledTimes(2)
  })

  it('registers tool with correct name, description, and shape', () => {
    const schema = makeSchema({ myParam: { type: 'string', description: 'A param' } })
    const tool = makeTool(schema)
    registerTools(mockServer as any, [tool])

    expect(mockServer.tool).toHaveBeenCalledWith(
      'testTool',
      'A test tool',
      expect.any(Object),
      expect.any(Function)
    )
  })

  it('maps "string" parameter type to zod string shape', () => {
    const schema = makeSchema({ name: { type: 'string' } })
    const tool = makeTool(schema)
    registerTools(mockServer as any, [tool])
    const shape = mockServer.tool.mock.calls[0][2]
    expect(shape.name).toBeDefined()
  })

  it('maps "integer" parameter type to zod number shape', () => {
    const schema = makeSchema({ count: { type: 'integer' } })
    const tool = makeTool(schema)
    registerTools(mockServer as any, [tool])
    const shape = mockServer.tool.mock.calls[0][2]
    expect(shape.count).toBeDefined()
  })

  it('maps "number" parameter type to zod number shape', () => {
    const schema = makeSchema({ amount: { type: 'number' } })
    const tool = makeTool(schema)
    registerTools(mockServer as any, [tool])
    const shape = mockServer.tool.mock.calls[0][2]
    expect(shape.amount).toBeDefined()
  })

  it('maps "boolean" parameter type to zod boolean shape', () => {
    const schema = makeSchema({ flag: { type: 'boolean' } })
    const tool = makeTool(schema)
    registerTools(mockServer as any, [tool])
    const shape = mockServer.tool.mock.calls[0][2]
    expect(shape.flag).toBeDefined()
  })

  it('falls back to z.string() for unknown type', () => {
    const schema = makeSchema({ weird: { type: 'object' as any } })
    const tool = makeTool(schema)
    expect(() => registerTools(mockServer as any, [tool])).not.toThrow()
    const shape = mockServer.tool.mock.calls[0][2]
    expect(shape.weird).toBeDefined()
  })

  it('registers no tools when array is empty', () => {
    registerTools(mockServer as any, [])
    expect(mockServer.tool).not.toHaveBeenCalled()
  })

  describe('registered tool callback', () => {
    it('returns content with JSON result on success', async () => {
      const tool = makeTool(makeSchema())
      ;(tool.execute as ReturnType<typeof vi.spyOn>).mockResolvedValueOnce({ answer: 42 })
      registerTools(mockServer as any, [tool])

      const callback = mockServer.tool.mock.calls[0][3]
      const result = await callback({})

      expect(result.content[0].type).toBe('text')
      expect(JSON.parse(result.content[0].text)).toEqual({ answer: 42 })
    })

    it('returns error content when tool.execute throws', async () => {
      const tool = makeTool(makeSchema())
      ;(tool.execute as ReturnType<typeof vi.spyOn>).mockRejectedValueOnce(new Error('exec failed'))
      registerTools(mockServer as any, [tool])

      const callback = mockServer.tool.mock.calls[0][3]
      const result = await callback({})

      expect(result.isError).toBe(true)
      expect(result.content[0].type).toBe('text')
      expect(result.content[0].text).toContain('exec failed')
    })

    it('error content includes tool name', async () => {
      const tool = makeTool(makeSchema())
      ;(tool.execute as ReturnType<typeof vi.spyOn>).mockRejectedValueOnce(new Error('boom'))
      registerTools(mockServer as any, [tool])

      const callback = mockServer.tool.mock.calls[0][3]
      const result = await callback({})
      expect(result.content[0].text).toContain('testTool')
    })
  })
})
