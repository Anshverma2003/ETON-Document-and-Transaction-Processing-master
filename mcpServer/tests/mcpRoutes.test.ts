import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import request from 'supertest'
import express from 'express'

const mockHandlePostMessage = vi.fn().mockImplementation(async function (_req: any, res: any) {
  res.json({ ok: true })
})
const mockOnClose = vi.fn()
const mockServerTool = vi.fn()

describe('createMcpRouter()', () => {
  let createMcpRouter: typeof import('../api/routes/mcpRoutes.js').createMcpRouter
  let app: express.Application
  let mockConnect: ReturnType<typeof vi.fn>
  let MockMcpServer: ReturnType<typeof vi.fn>
  let MockSSEServerTransport: ReturnType<typeof vi.fn>
  let capturedSseRes: any

  beforeEach(async () => {
    vi.resetModules()
    capturedSseRes = null
    mockHandlePostMessage.mockClear()
    mockOnClose.mockClear()

    mockConnect = vi.fn().mockImplementation(async function () {
      if (capturedSseRes) {
        if (!capturedSseRes.headersSent) {
          capturedSseRes.setHeader('Content-Length', '0')
          capturedSseRes.setHeader('Connection', 'close')
        }
        capturedSseRes.end()
        capturedSseRes = null
      }
    })

    MockMcpServer = vi.fn().mockImplementation(function () {
      return {
        tool: mockServerTool,
        connect: mockConnect,
      }
    })

    MockSSEServerTransport = vi.fn().mockImplementation(function (_path: string, res: any) {
      capturedSseRes = res
      return {
        sessionId: 'test-session-id',
        handlePostMessage: mockHandlePostMessage,
        set onclose(cb: any) { mockOnClose.mockImplementation(cb) },
      }
    })

    vi.doMock('@modelcontextprotocol/sdk/server/mcp.js', () => ({ McpServer: MockMcpServer }))
    vi.doMock('@modelcontextprotocol/sdk/server/sse.js', () => ({ SSEServerTransport: MockSSEServerTransport }))
    vi.doMock('../utilities/logger.js', () => ({
      Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    }))
    vi.doMock('../api/registrations/toolRegistration.js', () => ({ registerTools: vi.fn() }))

    const mod = await import('../api/routes/mcpRoutes.js')
    createMcpRouter = mod.createMcpRouter

    app = express()
    app.use(express.json())
    app.use(createMcpRouter([]))
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns an Express Router', () => {
    const router = createMcpRouter([])
    expect(typeof router).toBe('function')
  })

  it('GET /sse creates McpServer and SSEServerTransport', async () => {
    await request(app).get('/sse')
    expect(MockMcpServer).toHaveBeenCalledWith({ name: 'eton-mcp-server', version: '1.0.0' })
    expect(MockSSEServerTransport).toHaveBeenCalled()
  })

  it('GET /sse connects server to transport', async () => {
    await request(app).get('/sse')
    expect(mockConnect).toHaveBeenCalled()
  })

  it('POST /messages returns 404 when sessionId is not found', async () => {
    const res = await request(app)
      .post('/messages?sessionId=non-existent-session')
      .send({})
    expect(res.status).toBe(404)
    expect(res.body.error).toBe('Session not found')
  })

  it('POST /messages calls handlePostMessage for a valid session', async () => {
    await request(app).get('/sse')

    request(app)
      .post('/messages?sessionId=test-session-id')
      .send({ method: 'ping' })
      .end(() => {})

    await new Promise(resolve => setTimeout(resolve, 200))

    expect(mockHandlePostMessage).toHaveBeenCalled()
  })
})
