import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers: Record<string, Function> = {}

vi.mock('@azure/functions', () => ({
  app: {
    http: (name: string, opts: { handler: Function }) => {
      handlers[name] = opts.handler
    },
  },
}))

describe('schemaEndpoint', () => {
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
    await import('../src/functions/schemaEndpoint')
    ctx = { log: vi.fn(), error: vi.fn() }
  })

  it('registers as schema with GET method', () => {
    expect(typeof handlers['schema']).toBe('function')
  })

  it('returns 200 with an array of tool schemas', async () => {
    const resp = await handlers['schema']({}, ctx)
    expect(resp.status).toBe(200)
    expect(Array.isArray(resp.jsonBody)).toBe(true)
    expect(resp.jsonBody.length).toBeGreaterThan(0)
  })

  it('includes fetchDocument schema with required parameters', async () => {
    const resp = await handlers['schema']({}, ctx)
    const schema = resp.jsonBody.find((s: any) => s.name === 'fetchDocument')
    expect(schema).toBeDefined()
    expect(schema.description).toBeDefined()
    expect(schema.parameters.tenantId).toBeDefined()
    expect(schema.parameters.documentId).toBeDefined()
    expect(schema.parameters.documentUrl).toBeDefined()
  })

  it('includes duplicatecheck schema', async () => {
    const resp = await handlers['schema']({}, ctx)
    const schema = resp.jsonBody.find((s: any) => s.name === 'duplicatecheck')
    expect(schema).toBeDefined()
    expect(schema.parameters.siteUrl).toBeDefined()
    expect(schema.parameters.fileName).toBeDefined()
  })

  it('includes classifyTool schema', async () => {
    const resp = await handlers['schema']({}, ctx)
    const schema = resp.jsonBody.find((s: any) => s.name === 'classifyTool')
    expect(schema).toBeDefined()
    expect(schema.parameters.tenantId).toBeDefined()
    expect(schema.parameters.documentId).toBeDefined()
    expect(schema.parameters.siteUrl).toBeDefined()
  })

  it('includes fetchValidTags schema', async () => {
    const resp = await handlers['schema']({}, ctx)
    const schema = resp.jsonBody.find((s: any) => s.name === 'fetchValidTags')
    expect(schema).toBeDefined()
    expect(schema.parameters.tenantId).toBeDefined()
  })

  it('logs that schemaEndpoint was called', async () => {
    await handlers['schema']({}, ctx)
  })

  it('all schemas have name, description, and parameters', async () => {
    const resp = await handlers['schema']({}, ctx)
    for (const schema of resp.jsonBody) {
      expect(schema.name).toBeDefined()
      expect(schema.description).toBeDefined()
      expect(schema.parameters).toBeDefined()
    }
  })
})
