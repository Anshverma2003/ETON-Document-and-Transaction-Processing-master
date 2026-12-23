import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createChatRouter } from '../api/routes/chatRoutes.js'
import { Mediator } from '../application/mediator/mediator.js'

vi.mock('../api/controllers/chatController.js', () => ({
  ChatController: vi.fn().mockImplementation(function() {
    return { chat: vi.fn().mockResolvedValue(undefined) }
  }),
}))

describe('createChatRouter()', () => {
  let mediator: Mediator

  beforeEach(() => {
    mediator = new Mediator()
  })

  it('returns an Express Router', () => {
    const router = createChatRouter(mediator)
    expect(router).toBeDefined()
    expect(typeof router).toBe('function')
  })

  it('registers a POST /chat route', () => {
    const router = createChatRouter(mediator)
    const stack = (router as any).stack as Array<{ route?: { path: string; methods: Record<string, boolean> } }>
    const chatRoute = stack.find(
      (layer) => layer.route?.path === '/chat' && layer.route?.methods?.post
    )
    expect(chatRoute).toBeDefined()
  })

  it('creates a new ChatController with the mediator', async () => {
    const { ChatController } = await import('../api/controllers/chatController.js')
    createChatRouter(mediator)
    expect(ChatController).toHaveBeenCalledWith(mediator)
  })
})
