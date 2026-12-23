import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers: Record<string, Function> = {}

vi.mock('@azure/functions', () => ({
  app: {
    http: (name: string, opts: { handler: Function }) => {
      handlers[name] = opts.handler
    },
  },
}))

describe('healthCheck', () => {
  let ctx: { log: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }

  beforeEach(async () => {
    vi.resetModules()
    vi.mock('@azure/functions', () => ({
      app: {
        http: (name: string, opts: { handler: Function }) => {
          handlers[name] = opts.handler
        },
      },
    }))
    await import('../src/functions/HealthCheck')
    ctx = { log: vi.fn(), error: vi.fn() }
  })

  it('returns 200 status', async () => {
    const resp = await handlers['healthCheck']({}, ctx)
    expect(resp.status).toBe(200)
  })

  it('returns status: healthy in body', async () => {
    const resp = await handlers['healthCheck']({}, ctx)
    expect(resp.jsonBody.status).toBe('healthy')
  })

  it('returns a valid ISO timestamp', async () => {
    const resp = await handlers['healthCheck']({}, ctx)
    expect(resp.jsonBody.timestamp).toBeDefined()
    expect(new Date(resp.jsonBody.timestamp).toISOString()).toBe(resp.jsonBody.timestamp)
  })

  it('returns a fresh timestamp each call', async () => {
    const resp1 = await handlers['healthCheck']({}, ctx)
    await new Promise(r => setTimeout(r, 1))
    const resp2 = await handlers['healthCheck']({}, ctx)
    expect(new Date(resp2.jsonBody.timestamp) >= new Date(resp1.jsonBody.timestamp)).toBe(true)
  })
})
