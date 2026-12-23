import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockTools = [{ name: 'tool-1' }, { name: 'tool-2' }]
const mockClose = vi.fn().mockResolvedValue(undefined)
const mockInitializeConnections = vi.fn().mockResolvedValue(undefined)
const mockGetTools = vi.fn().mockResolvedValue(mockTools)

const MockMultiServerMCPClient = vi.fn().mockImplementation(function() {
  return {
    initializeConnections: mockInitializeConnections,
    getTools: mockGetTools,
    close: mockClose,
  }
})

vi.mock('@langchain/mcp-adapters', () => ({
  MultiServerMCPClient: MockMultiServerMCPClient,
}))

vi.mock('../utilities/logger', () => ({
  Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

describe('McpClientService', () => {
  let McpClientService: typeof import('../infrastructure/mcpClientService.js').McpClientService

  beforeEach(async () => {
    vi.resetModules()
    MockMultiServerMCPClient.mockClear()
    mockInitializeConnections.mockClear()
    mockGetTools.mockClear()
    mockClose.mockClear()
    vi.mock('@langchain/mcp-adapters', () => ({
      MultiServerMCPClient: MockMultiServerMCPClient,
    }))
    vi.mock('../utilities/logger', () => ({
      Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    }))
    const mod = await import('../infrastructure/mcpClientService.js')
    McpClientService = mod.McpClientService
  })

  afterEach(() => {
    delete process.env.MCP_SERVER_URLS
    ;(McpClientService as any).instance = undefined
  })

  it('getInstance() always returns the same instance', () => {
    const a = McpClientService.getInstance()
    const b = McpClientService.getInstance()
    expect(a).toBe(b)
  })

  it('getTools() returns empty array before initialize()', () => {
    const service = McpClientService.getInstance()
    expect(service.getTools()).toEqual([])
  })

  it('initialize() warns and returns when no URLs configured', async () => {
    process.env.MCP_SERVER_URLS = ''
    const service = McpClientService.getInstance()
    await service.initialize()
    expect(MockMultiServerMCPClient).not.toHaveBeenCalled()
  })

  it('initialize() registers servers from comma-separated URL list', async () => {
    process.env.MCP_SERVER_URLS = 'http://server1/sse,http://server2/sse'
    const service = McpClientService.getInstance()
    await service.initialize()
    expect(MockMultiServerMCPClient).toHaveBeenCalledWith({
      'mcp-server-1': { transport: 'sse', url: 'http://server1/sse' },
      'mcp-server-2': { transport: 'sse', url: 'http://server2/sse' },
    })
  })

  it('initialize() loads tools after successful connection', async () => {
    process.env.MCP_SERVER_URLS = 'http://server1/sse'
    const service = McpClientService.getInstance()
    await service.initialize()
    expect(service.getTools()).toEqual(mockTools)
  })

  it('initialize() sets tools to empty array when connection fails', async () => {
    mockInitializeConnections.mockRejectedValueOnce(new Error('connection failed'))
    process.env.MCP_SERVER_URLS = 'http://server1/sse'
    const service = McpClientService.getInstance()
    await service.initialize()
    expect(service.getTools()).toEqual([])
  })

  it('initialize() trims whitespace from URLs', async () => {
    process.env.MCP_SERVER_URLS = ' http://server1/sse , http://server2/sse '
    const service = McpClientService.getInstance()
    await service.initialize()
    expect(MockMultiServerMCPClient).toHaveBeenCalledWith(
      expect.objectContaining({
        'mcp-server-1': { transport: 'sse', url: 'http://server1/sse' },
        'mcp-server-2': { transport: 'sse', url: 'http://server2/sse' },
      })
    )
  })

  it('close() closes the client and clears tools', async () => {
    process.env.MCP_SERVER_URLS = 'http://server1/sse'
    const service = McpClientService.getInstance()
    await service.initialize()
    await service.close()
    expect(mockClose).toHaveBeenCalled()
    expect(service.getTools()).toEqual([])
  })

  it('close() is safe to call when no client is open', async () => {
    const service = McpClientService.getInstance()
    await expect(service.close()).resolves.toBeUndefined()
  })
})
