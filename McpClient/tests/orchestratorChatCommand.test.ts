import { describe, it, expect } from 'vitest'
import { OrchestratorChatCommand } from '../Application/cqrs/commands/OrchestratorChatCommand'

describe('OrchestratorChatCommand', () => {
  it('stores message, sessionId, history, and metadata', () => {
    const history = [{ role: 'user' as const, content: 'prev' }]
    const metadata = { tenantId: 't1', fileName: 'f.pdf' }
    const cmd = new OrchestratorChatCommand('hello', 'sess-1', history, metadata)

    expect(cmd.message).toBe('hello')
    expect(cmd.sessionId).toBe('sess-1')
    expect(cmd.history).toBe(history)
    expect(cmd.metadata).toBe(metadata)
  })

  it('defaults history to empty array when not provided', () => {
    const cmd = new OrchestratorChatCommand('msg', 'sess-2')
    expect(cmd.history).toEqual([])
  })

  it('defaults metadata to undefined when not provided', () => {
    const cmd = new OrchestratorChatCommand('msg', 'sess-3')
    expect(cmd.metadata).toBeUndefined()
  })

  it('all expected properties exist on the instance', () => {
    const cmd = new OrchestratorChatCommand('x', 'y')
    expect(Object.prototype.hasOwnProperty.call(cmd, 'message')).toBe(true)
    expect(Object.prototype.hasOwnProperty.call(cmd, 'sessionId')).toBe(true)
    expect(Object.prototype.hasOwnProperty.call(cmd, 'history')).toBe(true)
  })

  it('constructor.name matches class name for Mediator routing', () => {
    const cmd = new OrchestratorChatCommand('x', 'y')
    expect(cmd.constructor.name).toBe('OrchestratorChatCommand')
  })
})
