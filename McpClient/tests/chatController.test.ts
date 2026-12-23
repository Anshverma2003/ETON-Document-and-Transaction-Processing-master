import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Request, Response } from 'express'
import { ChatController } from '../api/controllers/chatController'
import { Mediator } from '../application/mediator/mediator'

vi.mock('crypto', () => ({
  randomUUID: vi.fn().mockReturnValue('generated-uuid'),
}))

function makeMockReq(body: Record<string, unknown> = {}): Partial<Request> {
  return { body }
}

function makeMockRes(): { res: Partial<Response>; json: ReturnType<typeof vi.fn>; status: ReturnType<typeof vi.fn> } {
  const json = vi.fn()
  const status = vi.fn().mockReturnValue({ json })
  const res: Partial<Response> = { json, status } as unknown as Partial<Response>
  return { res, json, status }
}

describe('ChatController', () => {
  let mediator: Mediator
  let controller: ChatController

  beforeEach(() => {
    mediator = new Mediator()
    controller = new ChatController(mediator)
    vi.spyOn(mediator, 'send').mockResolvedValue({
      response: 'bot reply',
      sessionId: 'sess-1',
    })
  })

  describe('chat()', () => {
    it('returns 400 when message field is missing', async () => {
      const { res, status } = makeMockRes()
      await controller.chat(makeMockReq({}) as Request, res as Response)
      expect(status).toHaveBeenCalledWith(400)
    })

    it('returns 400 when message is not a string', async () => {
      const { res, status } = makeMockRes()
      await controller.chat(makeMockReq({ message: 42 }) as Request, res as Response)
      expect(status).toHaveBeenCalledWith(400)
    })

    it('returns 400 with descriptive error for missing message', async () => {
      const { res, status } = makeMockRes()
      const statusRes = { json: vi.fn() }
      ;(status as ReturnType<typeof vi.fn>).mockReturnValue(statusRes)
      await controller.chat(makeMockReq({}) as Request, res as Response)
      expect(statusRes.json).toHaveBeenCalledWith(
        expect.objectContaining({ error: expect.stringContaining('message') })
      )
    })

    it('sends command to mediator with trimmed message', async () => {
      const { res } = makeMockRes()
      await controller.chat(
        makeMockReq({ message: '  hello  ', sessionId: 'my-session' }) as Request,
        res as Response
      )
      expect(mediator.send).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'hello' })
      )
    })

    it('uses provided sessionId from request body', async () => {
      const { res } = makeMockRes()
      await controller.chat(
        makeMockReq({ message: 'hi', sessionId: 'provided-session' }) as Request,
        res as Response
      )
      expect(mediator.send).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId: 'provided-session' })
      )
    })

    it('generates a UUID when sessionId is not provided', async () => {
      const { res } = makeMockRes()
      await controller.chat(
        makeMockReq({ message: 'hi' }) as Request,
        res as Response
      )
      expect(mediator.send).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId: 'generated-uuid' })
      )
    })

    it('passes history from request body', async () => {
      const { res } = makeMockRes()
      const history = [{ role: 'user', content: 'prev message' }]
      await controller.chat(
        makeMockReq({ message: 'new msg', history }) as Request,
        res as Response
      )
      expect(mediator.send).toHaveBeenCalledWith(
        expect.objectContaining({ history })
      )
    })

    it('uses empty array for history when not provided', async () => {
      const { res } = makeMockRes()
      await controller.chat(
        makeMockReq({ message: 'msg' }) as Request,
        res as Response
      )
      expect(mediator.send).toHaveBeenCalledWith(
        expect.objectContaining({ history: [] })
      )
    })

    it('passes metadata from request body', async () => {
      const { res } = makeMockRes()
      const metadata = { tenantId: 't1', fileName: 'doc.pdf' }
      await controller.chat(
        makeMockReq({ message: 'msg', metadata }) as Request,
        res as Response
      )
      expect(mediator.send).toHaveBeenCalledWith(
        expect.objectContaining({ metadata })
      )
    })

    it('responds with mediator result on success', async () => {
      const { res, json } = makeMockRes()
      await controller.chat(
        makeMockReq({ message: 'hi', sessionId: 's1' }) as Request,
        res as Response
      )
      expect(json).toHaveBeenCalledWith({ response: 'bot reply', sessionId: 'sess-1' })
    })

    it('returns 500 when mediator throws', async () => {
      vi.spyOn(mediator, 'send').mockRejectedValue(new Error('mediator error'))
      const { res, status } = makeMockRes()
      const statusRes = { json: vi.fn() }
      ;(status as ReturnType<typeof vi.fn>).mockReturnValue(statusRes)
      await controller.chat(
        makeMockReq({ message: 'hi' }) as Request,
        res as Response
      )
      expect(status).toHaveBeenCalledWith(500)
      expect(statusRes.json).toHaveBeenCalledWith(
        expect.objectContaining({ error: 'An internal error occurred.' })
      )
    })
  })
})
