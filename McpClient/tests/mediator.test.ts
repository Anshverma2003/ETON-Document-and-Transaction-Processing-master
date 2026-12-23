import { describe, it, expect, vi } from 'vitest'
import { Mediator } from '../application/mediator/mediator'
import type { ICommandHandler } from '../Application/interface/ICommandHandler'

class CommandA {
  constructor(public readonly value: string) {}
}

class CommandB {
  constructor(public readonly value: number) {}
}

function makeHandler<T extends object, R>(result: R): ICommandHandler<T, R> {
  return { handle: vi.fn().mockResolvedValue(result) }
}

describe('Mediator', () => {
  describe('register()', () => {
    it('registers a handler without throwing', () => {
      const mediator = new Mediator()
      const handler = makeHandler<CommandA, string>('ok')
      expect(() => mediator.register(CommandA, handler)).not.toThrow()
    })

    it('throws when the same command class is registered twice', () => {
      const mediator = new Mediator()
      mediator.register(CommandA, makeHandler<CommandA, string>('first'))
      expect(() =>
        mediator.register(CommandA, makeHandler<CommandA, string>('second'))
      ).toThrow('A handler is already registered for command: CommandA')
    })

    it('allows different command classes to be registered independently', () => {
      const mediator = new Mediator()
      expect(() => {
        mediator.register(CommandA, makeHandler<CommandA, string>('a'))
        mediator.register(CommandB, makeHandler<CommandB, number>(1))
      }).not.toThrow()
    })
  })

  describe('send()', () => {
    it('dispatches command to the matching handler', async () => {
      const mediator = new Mediator()
      const handler = makeHandler<CommandA, string>('result-A')
      mediator.register(CommandA, handler)

      const cmd = new CommandA('hello')
      const result = await mediator.send<string>(cmd)

      expect(result).toBe('result-A')
      expect(handler.handle).toHaveBeenCalledWith(cmd)
    })

    it('throws when no handler is registered for command', async () => {
      const mediator = new Mediator()
      const cmd = new CommandA('test')
      await expect(mediator.send(cmd)).rejects.toThrow(
        'No handler registered for command: "CommandA"'
      )
    })

    it('routes different commands to their respective handlers', async () => {
      const mediator = new Mediator()
      const handlerA = makeHandler<CommandA, string>('A')
      const handlerB = makeHandler<CommandB, number>(42)
      mediator.register(CommandA, handlerA)
      mediator.register(CommandB, handlerB)

      expect(await mediator.send<string>(new CommandA('x'))).toBe('A')
      expect(await mediator.send<number>(new CommandB(1))).toBe(42)
    })

    it('uses constructor.name as the routing key', async () => {
      const mediator = new Mediator()
      const handler = makeHandler<CommandA, string>('keyed')
      mediator.register(CommandA, handler)

      const cmd = new CommandA('x')
      expect(cmd.constructor.name).toBe('CommandA')
      await mediator.send(cmd)
      expect(handler.handle).toHaveBeenCalledOnce()
    })

    it('propagates handler errors to the caller', async () => {
      const mediator = new Mediator()
      const handler: ICommandHandler<CommandA, string> = {
        handle: vi.fn().mockRejectedValue(new Error('handler boom')),
      }
      mediator.register(CommandA, handler)
      await expect(mediator.send(new CommandA('x'))).rejects.toThrow('handler boom')
    })
  })
})
