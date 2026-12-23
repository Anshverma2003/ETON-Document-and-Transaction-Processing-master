import { describe, it, expect, vi, beforeAll } from 'vitest'
import request from 'supertest'
import { createApp } from '../app'
import { Mediator } from '../application/mediator/mediator'

vi.mock('../api/routes/chatRoutes', () => ({
  createChatRouter: vi.fn(() => {
    const { Router } = require('express')
    const router = Router()
    router.post('/chat', (_req: any, res: any) => res.json({ mocked: true }))
    return router
  }),
}))

describe('createApp()', () => {
  let app: ReturnType<typeof createApp>
  let mediator: Mediator

  beforeAll(() => {
    mediator = new Mediator()
    app = createApp(mediator)
  })

  it('returns an Express application', () => {
    expect(app).toBeDefined()
    expect(typeof app).toBe('function')
  })

  it('GET /health responds 200 with status "healthy"', async () => {
    const res = await request(app).get('/health')
    expect(res.status).toBe(200)
    expect(res.body.status).toBe('healthy')
  })

  it('GET /health includes a timestamp', async () => {
    const res = await request(app).get('/health')
    expect(res.body.timestamp).toBeDefined()
    expect(new Date(res.body.timestamp).toISOString()).toBe(res.body.timestamp)
  })

  it('POST /api/chat routes to the chat router', async () => {
    const res = await request(app).post('/api/chat').send({ message: 'hi' })
    expect(res.status).toBe(200)
    expect(res.body.mocked).toBe(true)
  })

  it('unknown routes return 404', async () => {
    const res = await request(app).get('/unknown-path')
    expect(res.status).toBe(404)
  })
})
