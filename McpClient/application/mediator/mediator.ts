import type { ICommandHandler } from "../interface/commandHandlerTypes";

type AnyHandler = ICommandHandler<any, any>;

export class Mediator {
  private readonly handlers = new Map<string, AnyHandler>();


  register<TCommand extends object, TResult>(

    commandClass: new (...args: any[]) => TCommand,
    handler: ICommandHandler<TCommand, TResult>
  ): void {
    const key = commandClass.name;
    if (this.handlers.has(key)) {
      throw new Error(`A handler is already registered for command: ${key}`);
    }
    this.handlers.set(key, handler);
  }

  async send<TResult>(command: object): Promise<TResult> {
    const key = command.constructor.name;
    const handler = this.handlers.get(key);

    if (!handler) {
      throw new Error(
        `No handler registered for command: "${key}". `
      );
    }

    return handler.handle(command) as Promise<TResult>;
  }
}
